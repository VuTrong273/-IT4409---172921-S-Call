import crypto from 'node:crypto';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { errors } from '../lib/errors.js';
import { escapeLike } from '../lib/http.js';
import { PROFILE_COLUMNS, userProfile, userSummary } from '../lib/serializers.js';
import { hub } from '../realtime/hub.js';
import { minio } from '../storage.js';
import { assertNotDemoAccount, hashPassword, verifyPassword } from './accounts.js';
import { forceOffline } from './presence.js';
import { revokeSessions } from './sessions.js';

const AVATAR_BUCKET = config.minio.bucketAvatars;

async function loadProfileRow(userId, db = { query }) {
  const { rows } = await db.query(`SELECT ${PROFILE_COLUMNS} FROM users WHERE id = $1`, [userId]);
  if (!rows[0]) throw errors.notFound();
  return rows[0];
}

export async function getMe(userId) {
  return userProfile(await loadProfileRow(userId));
}

export async function updateMe(userId, { displayName, bio }) {
  const sets = [];
  const params = [userId];
  if (displayName !== undefined) {
    params.push(displayName);
    sets.push(`display_name = $${params.length}`);
  }
  if (bio !== undefined) {
    params.push(bio);
    sets.push(`bio = $${params.length}`);
  }
  const { rows } = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING ${PROFILE_COLUMNS}`, params);
  return userProfile(rows[0]);
}

/** Xóa object trên MinIO, bỏ qua lỗi (object có thể không còn). */
export async function removeObjectQuietly(bucket, key) {
  if (!key) return;
  try {
    await minio.removeObject(bucket, key);
  } catch (err) {
    console.warn(`[storage] không xóa được ${bucket}/${key}:`, err.message);
  }
}

/** Lưu ảnh vào bucket avatars, trả về object key. `prefix` = 'users' | 'conversations'. */
export async function putAvatarObject(prefix, ownerId, file, type) {
  const key = `${prefix}/${ownerId}/${crypto.randomUUID()}.${type.ext}`;
  await minio.putObject(AVATAR_BUCKET, key, file.buffer, file.size, {
    'Content-Type': type.mime,
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  return key;
}

export async function setMyAvatar(userId, file, type) {
  const key = await putAvatarObject('users', userId, file, type);
  let old;
  try {
    old = await withTransaction(async (db) => {
      const { rows } = await db.query(`SELECT avatar_object_key FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      await db.query(`UPDATE users SET avatar_object_key = $2 WHERE id = $1`, [userId, key]);
      return rows[0]?.avatar_object_key;
    });
  } catch (err) {
    await removeObjectQuietly(AVATAR_BUCKET, key);
    throw err;
  }
  if (old && old !== key) await removeObjectQuietly(AVATAR_BUCKET, old);
  return getMe(userId);
}

export async function deleteMyAvatar(userId) {
  const old = await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT avatar_object_key FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    await db.query(`UPDATE users SET avatar_object_key = NULL WHERE id = $1`, [userId]);
    return rows[0]?.avatar_object_key;
  });
  await removeObjectQuietly(AVATAR_BUCKET, old);
}

export async function changePassword(auth, { currentPassword, newPassword }) {
  if (auth.role === 'super_admin') throw errors.forbidden('Tài khoản Super Admin không được phép đổi mật khẩu');
  const { rows } = await query(`SELECT email, password_hash FROM users WHERE id = $1`, [auth.userId]);
  const user = rows[0];
  assertNotDemoAccount(user.email, 'đổi mật khẩu');
  if (!(await verifyPassword(currentPassword, user.password_hash))) {
    throw errors.invalidCredentials(400, 'Mật khẩu hiện tại không đúng');
  }
  await query(`UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1`, [
    auth.userId,
    await hashPassword(newPassword),
  ]);
  // Giữ phiên hiện tại, thu hồi mọi phiên khác và ngắt WebSocket của chúng
  await revokeSessions(auth.userId, { exceptSessionId: auth.sessionId, reason: 'password_changed' });
}

export async function deactivate(auth, password) {
  if (auth.role !== 'user') throw errors.forbidden('Tài khoản quản trị không thể tự vô hiệu hóa');
  const { rows } = await query(`SELECT email, password_hash FROM users WHERE id = $1`, [auth.userId]);
  const user = rows[0];
  assertNotDemoAccount(user.email, 'vô hiệu hóa tài khoản');
  if (!(await verifyPassword(password, user.password_hash))) {
    throw errors.invalidCredentials(400, 'Mật khẩu xác nhận không đúng');
  }
  await withTransaction(async (db) => {
    await db.query(`UPDATE users SET status = 'deactivated', deactivated_at = now() WHERE id = $1`, [auth.userId]);
    await revokeSessions(auth.userId, { db });
  });
  hub.terminateUser(auth.userId, 'deactivated');
  forceOffline(auth.userId);
}

// ---------------------------------------------------------------------------
// Hồ sơ công khai + quan hệ (PublicUser)
// ---------------------------------------------------------------------------
// $1 = người đang xem. Loại trừ người đã chặn người xem.
const PUBLIC_USER_SELECT = `
  SELECT u.id, u.username, u.display_name, u.avatar_object_key, u.bio,
         CASE WHEN b.blocker_id IS NOT NULL THEN 'blocked'
              WHEN f.user_low_id IS NOT NULL THEN 'friend'
              WHEN fr.sender_id = $1 THEN 'request_sent'
              WHEN fr.receiver_id = $1 THEN 'request_received'
              ELSE 'none' END AS relationship,
         fr.id AS friend_request_id
    FROM users u
    LEFT JOIN user_blocks b ON b.blocker_id = $1 AND b.blocked_id = u.id
    LEFT JOIN friendships f ON f.user_low_id = LEAST($1::uuid, u.id) AND f.user_high_id = GREATEST($1::uuid, u.id)
    LEFT JOIN friend_requests fr ON fr.status = 'pending'
          AND ((fr.sender_id = $1 AND fr.receiver_id = u.id) OR (fr.sender_id = u.id AND fr.receiver_id = $1))
   WHERE u.id <> $1 AND u.role = 'user' AND u.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM user_blocks x WHERE x.blocker_id = u.id AND x.blocked_id = $1)`;

export function publicUser(row) {
  const pending = row.relationship === 'request_sent' || row.relationship === 'request_received';
  return {
    ...userSummary(row),
    bio: row.bio ?? null,
    relationship: row.relationship,
    friendRequestId: pending ? row.friend_request_id : null,
  };
}

/**
 * q chứa `@` -> khớp chính xác email; ngược lại khớp username chính xác hoặc theo tiền tố.
 * Tối đa 20 kết quả, khớp chính xác đứng đầu.
 */
export async function searchUsers(viewerId, q) {
  const term = q.replace(/^@(?=[^@]+$)/, '');
  let rows;
  if (term.includes('@')) {
    ({ rows } = await query(`${PUBLIC_USER_SELECT} AND u.email = $2 LIMIT 20`, [viewerId, term]));
  } else {
    ({ rows } = await query(
      `${PUBLIC_USER_SELECT} AND u.username::text ILIKE $2 ESCAPE '\\'
        ORDER BY (lower(u.username::text) = lower($3)) DESC, u.username
        LIMIT 20`,
      [viewerId, `${escapeLike(term)}%`, term]
    ));
  }
  return rows.map(publicUser);
}

export async function getPublicUser(viewerId, userId) {
  const { rows } = await query(`${PUBLIC_USER_SELECT} AND u.id = $2`, [viewerId, userId]);
  if (!rows[0]) throw errors.notFound('Không tìm thấy người dùng');
  return publicUser(rows[0]);
}
