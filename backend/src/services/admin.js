import crypto from 'node:crypto';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { AppError, errors, isUniqueViolation } from '../lib/errors.js';
import { escapeLike, pageResult } from '../lib/http.js';
import { iso, userColumns, userProfile, userSummary } from '../lib/serializers.js';
import { hub } from '../realtime/hub.js';
import { hashPassword } from './accounts.js';
import { endCallsOfUser } from './calls.js';
import { removeMember } from './conversations.js';
import { notifyFriendRemoved } from './friends.js';
import { forceOffline, isOnline } from './presence.js';
import { revokeSessions } from './sessions.js';
import { removeObjectQuietly } from './users.js';

// Quản trị (openapi: /admin/*).
//   Admin + Super Admin: thống kê, tìm / xem người dùng, khóa, mở khóa, xóa (chỉ role `user`).
//   Chỉ Super Admin: tạo / xóa Admin, đổi mật khẩu Admin, xem nhật ký thao tác.
// Mọi thao tác thay đổi đều ghi `admin_audit_logs` trong cùng transaction.

export const USER_ROLES = ['user', 'admin', 'super_admin'];
export const USER_STATUSES = ['active', 'banned', 'deactivated', 'deleted'];
export const AUDIT_ACTIONS = [
  'user.ban',
  'user.unban',
  'user.delete',
  'admin.create',
  'admin.delete',
  'admin.password_reset',
  'auth.super_admin_login',
];
// Tên gọi = từ cuối của họ tên ("Nguyễn Minh Anh" -> "Anh"), so sánh theo thứ tự chữ cái tiếng Việt.
const GIVEN_NAME = `regexp_replace(btrim(u.display_name), '^.*\\s', '') COLLATE "vi-x-icu"`;
const FULL_NAME = `u.display_name COLLATE "vi-x-icu"`;
const SORTS = {
  createdAt: 'u.created_at ASC',
  '-createdAt': 'u.created_at DESC',
  username: 'u.username ASC',
  '-username': 'u.username DESC',
  lastSeenAt: 'u.last_seen_at ASC NULLS LAST',
  '-lastSeenAt': 'u.last_seen_at DESC NULLS LAST',
  givenName: `${GIVEN_NAME} ASC, ${FULL_NAME} ASC, u.username ASC`,
  '-givenName': `${GIVEN_NAME} DESC, ${FULL_NAME} DESC, u.username DESC`,
};
export const SORT_KEYS = Object.keys(SORTS);
const AVATAR_BUCKET = config.minio.bucketAvatars;
const DELETED_NAME = 'Người dùng đã xóa';

const userNotFound = () => errors.notFound('Không tìm thấy người dùng');
const invalidState = (message) => new AppError(409, 'INVALID_STATE', message);

// ---------------------------------------------------------------------------
// Serializer (openapi: AdminUser, AuditLog)
// ---------------------------------------------------------------------------
const ADMIN_USER_COLUMNS = `u.id, u.email, u.username, u.display_name, u.bio, u.gender, u.date_of_birth, u.phone_number,
  u.avatar_object_key, u.role, u.status,
  u.created_at, u.last_seen_at, u.banned_at, u.ban_reason, u.deleted_at`;

function adminUser(row) {
  const online = row.status === 'active' && isOnline(row.id);
  return {
    ...userProfile(row),
    isOnline: online,
    lastSeenAt: online ? null : iso(row.last_seen_at),
    bannedAt: iso(row.banned_at),
    banReason: row.ban_reason ?? null,
    deletedAt: iso(row.deleted_at),
  };
}

async function loadAdminUser(userId, db = { query }) {
  const { rows } = await db.query(`SELECT ${ADMIN_USER_COLUMNS} FROM users u WHERE u.id = $1`, [userId]);
  if (!rows[0]) throw userNotFound();
  return adminUser(rows[0]);
}

/** Dòng tài khoản đích, khóa FOR UPDATE; không có hoặc đã xóa -> 404. */
async function lockTarget(db, userId) {
  const { rows } = await db.query(`SELECT id, email, username, role, status, avatar_object_key FROM users WHERE id = $1 FOR UPDATE`, [userId]);
  if (!rows[0] || rows[0].status === 'deleted') throw userNotFound();
  return rows[0];
}

function audit(db, { actorId, action, targetId = null, metadata = {}, ip = null }) {
  return db.query(
    `INSERT INTO admin_audit_logs (actor_id, action, target_user_id, metadata, ip_address) VALUES ($1, $2, $3, $4, $5)`,
    [actorId, action, targetId, JSON.stringify(metadata), ip]
  );
}

// ---------------------------------------------------------------------------
// Thống kê, tìm kiếm
// ---------------------------------------------------------------------------

export async function getStats() {
  const [stats, online] = await Promise.all([
    query(`SELECT * FROM v_admin_system_stats`),
    query(`SELECT count(*) AS n FROM users WHERE id = ANY($1::uuid[]) AND role = 'user' AND status = 'active'`, [
      hub.onlineUserIds(),
    ]),
  ]);
  const s = stats.rows[0];
  return {
    totalUsers: Number(s.total_users),
    onlineUsers: Number(online.rows[0].n),
    totalGroups: Number(s.total_groups),
    totalMessages: Number(s.total_messages),
    totalFiles: Number(s.total_files),
    storageBytes: Number(s.storage_bytes),
  };
}

/**
 * Mốc `to` tính cả hai đầu: API trả thời điểm tới mili giây, còn cột lưu tới micro giây, nên so sánh
 * `< to + 1 ms` để bản ghi có đúng `createdAt = to` vẫn khớp.
 */
const throughMs = (param) => `(${param}::timestamptz + interval '1 millisecond')`;

/** `from` / `to`: khoảng thời điểm tạo tài khoản (ISO 8601, tính cả hai đầu). */
export async function listUsers({ q, role, status, from, to, sort = '-createdAt' }, pagination) {
  const where = [];
  const params = [];
  if (from) {
    params.push(from);
    where.push(`u.created_at >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    where.push(`u.created_at < ${throughMs(`$${params.length}`)}`);
  }
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    const p = `$${params.length}`;
    where.push(`(u.username::text ILIKE ${p} ESCAPE '\\' OR u.email::text ILIKE ${p} ESCAPE '\\' OR u.display_name ILIKE ${p} ESCAPE '\\')`);
  }
  if (role) {
    params.push(role);
    where.push(`u.role = $${params.length}::user_role`);
  }
  if (status) {
    params.push(status);
    where.push(`u.status = $${params.length}::user_status`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [list, count] = await Promise.all([
    query(
      `SELECT ${ADMIN_USER_COLUMNS} FROM users u ${whereSql}
        ORDER BY ${SORTS[sort]}, u.id LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    ),
    query(`SELECT count(*) AS total FROM users u ${whereSql}`, params),
  ]);
  return pageResult(list.rows.map(adminUser), pagination, Number(count.rows[0].total));
}

export const getUser = (userId) => loadAdminUser(userId);

// ---------------------------------------------------------------------------
// Khóa / mở khóa / xóa người dùng (chỉ role `user`)
// ---------------------------------------------------------------------------

export async function banUser(actorId, userId, reason, ip) {
  await withTransaction(async (db) => {
    const target = await lockTarget(db, userId);
    if (target.role !== 'user') throw errors.forbidden('Chỉ khóa được tài khoản người dùng, không khóa được Admin / Super Admin');
    if (target.status === 'banned') throw invalidState('Tài khoản này đang bị khóa');
    await db.query(
      `UPDATE users SET status = 'banned', banned_at = now(), banned_by = $2, ban_reason = $3 WHERE id = $1`,
      [userId, actorId, reason ?? null]
    );
    await revokeSessions(userId, { db });
    await audit(db, { actorId, action: 'user.ban', targetId: userId, metadata: reason ? { reason } : {}, ip });
  });
  // Sau COMMIT: kết thúc cuộc gọi (call.ended tới cả hai bên) rồi mới ngắt WebSocket (session.terminated + 4002)
  await endCallsOfUser(userId);
  hub.terminateUser(userId, 'banned');
  forceOffline(userId);
  return loadAdminUser(userId);
}

export async function unbanUser(actorId, userId, ip) {
  await withTransaction(async (db) => {
    const target = await lockTarget(db, userId);
    if (target.role !== 'user') throw errors.forbidden('Chỉ áp dụng cho tài khoản người dùng');
    if (target.status !== 'banned') throw invalidState('Tài khoản này không bị khóa');
    await db.query(
      `UPDATE users SET status = 'active', banned_at = NULL, banned_by = NULL, ban_reason = NULL WHERE id = $1`,
      [userId]
    );
    await audit(db, { actorId, action: 'user.unban', targetId: userId, ip });
  });
  return loadAdminUser(userId);
}

/**
 * Xóa mềm + ẩn danh hóa theo đúng mẫu Seed Data (trong transaction `db`, tài khoản đã khóa FOR UPDATE):
 * email/username `deleted_<id>`, họ tên "Người dùng đã xóa", xóa giới thiệu + ảnh, mật khẩu ngẫu nhiên,
 * thu hồi session, hủy kết bạn / lời mời / quan hệ chặn. Tin nhắn cũ giữ nguyên.
 * Trả về những việc cần làm sau COMMIT.
 */
async function anonymize(db, target) {
  const passwordHash = await hashPassword(crypto.randomUUID());
  await db.query(
    `UPDATE users
        SET email = 'deleted_' || replace(id::text, '-', '') || '@deleted.invalid',
            username = 'deleted_' || replace(id::text, '-', ''),
            display_name = $2, bio = NULL, gender = NULL, date_of_birth = NULL, phone_number = NULL,
            avatar_object_key = NULL, password_hash = $3,
            status = 'deleted', deleted_at = now(), banned_at = NULL, banned_by = NULL, ban_reason = NULL
      WHERE id = $1`,
    [target.id, DELETED_NAME, passwordHash]
  );
  await revokeSessions(target.id, { db });
  const { rows: friends } = await db.query(
    `DELETE FROM friendships WHERE user_low_id = $1 OR user_high_id = $1
     RETURNING CASE WHEN user_low_id = $1 THEN user_high_id ELSE user_low_id END AS friend_id`,
    [target.id]
  );
  await db.query(
    `UPDATE friend_requests SET status = 'canceled', responded_at = now()
      WHERE status = 'pending' AND (sender_id = $1 OR receiver_id = $1)`,
    [target.id]
  );
  await db.query(`DELETE FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $1`, [target.id]);
  const { rows: groups } = await db.query(
    `SELECT m.conversation_id FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.user_id = $1 AND m.left_at IS NULL AND c.type = 'group'`,
    [target.id]
  );
  return {
    friendIds: friends.map((r) => r.friend_id),
    groupIds: groups.map((r) => r.conversation_id),
    avatar: target.avatar_object_key,
  };
}

async function afterAnonymize(userId, { friendIds, groupIds, avatar }) {
  await endCallsOfUser(userId);
  hub.terminateUser(userId, 'deleted');
  forceOffline(userId);
  for (const friendId of friendIds) notifyFriendRemoved(userId, friendId);
  // Rời các nhóm như tự rời nhóm: chuyển quyền Trưởng nhóm, xóa nhóm trống, phát conversation.member.removed
  for (const conversationId of groupIds) {
    await removeMember(userId, conversationId, userId).catch((err) =>
      console.error(`[admin] lỗi rời nhóm ${conversationId} khi xóa tài khoản:`, err.message)
    );
  }
  await removeObjectQuietly(AVATAR_BUCKET, avatar);
}

export async function deleteUser(actorId, userId, ip) {
  const pending = await withTransaction(async (db) => {
    const target = await lockTarget(db, userId);
    if (target.role !== 'user') throw errors.forbidden('Chỉ xóa được tài khoản người dùng (xóa Admin dùng chức năng của Super Admin)');
    const work = await anonymize(db, target);
    await audit(db, { actorId, action: 'user.delete', targetId: userId, ip });
    return work;
  });
  await afterAnonymize(userId, pending);
}

// ---------------------------------------------------------------------------
// Super Admin: quản lý Admin, nhật ký
// ---------------------------------------------------------------------------

export async function createAdmin(actorId, { email, username, displayName, password }, ip) {
  const passwordHash = await hashPassword(password);
  try {
    const id = await withTransaction(async (db) => {
      const { rows } = await db.query(
        `INSERT INTO users (email, username, display_name, password_hash, role, created_by)
         VALUES ($1, $2, $3, $4, 'admin', $5) RETURNING id`,
        [email, username, displayName, passwordHash, actorId]
      );
      await audit(db, { actorId, action: 'admin.create', targetId: rows[0].id, metadata: { username }, ip });
      return rows[0].id;
    });
    return loadAdminUser(id);
  } catch (err) {
    if (isUniqueViolation(err, 'uq_users_email')) throw errors.conflict('EMAIL_TAKEN', 'Email đã được sử dụng');
    if (isUniqueViolation(err, 'uq_users_username')) throw errors.conflict('USERNAME_TAKEN', 'Tên đăng nhập đã được sử dụng');
    throw err;
  }
}

/** Tài khoản Admin đích (không phải chính mình, đúng role `admin`). */
async function lockAdminTarget(db, actorId, userId, action) {
  const target = await lockTarget(db, userId);
  if (target.id === actorId) throw errors.forbidden(`Không thể ${action} chính tài khoản của bạn`);
  if (target.role !== 'admin') throw errors.forbidden('Chỉ áp dụng cho tài khoản Admin');
  return target;
}

export async function deleteAdmin(actorId, userId, ip) {
  const pending = await withTransaction(async (db) => {
    const target = await lockAdminTarget(db, actorId, userId, 'xóa');
    const work = await anonymize(db, target);
    await audit(db, { actorId, action: 'admin.delete', targetId: userId, metadata: { username: target.username }, ip });
    return work;
  });
  await afterAnonymize(userId, pending);
}

export async function resetAdminPassword(actorId, userId, newPassword, ip) {
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(async (db) => {
    await lockAdminTarget(db, actorId, userId, 'đổi mật khẩu');
    await db.query(`UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1`, [userId, passwordHash]);
    await revokeSessions(userId, { db });
    await audit(db, { actorId, action: 'admin.password_reset', targetId: userId, ip });
  });
  hub.terminateUser(userId, 'password_changed');
}

export async function listAuditLogs({ action, actorId, from, to }, pagination) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (action) add('l.action = ?', action);
  if (actorId) add('l.actor_id = ?', actorId);
  if (from) add('l.created_at >= ?', from);
  if (to) add(`l.created_at < ${throughMs('?')}`, to);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [list, count] = await Promise.all([
    query(
      `SELECT l.id, l.action, l.metadata, host(l.ip_address) AS ip, l.created_at,
              ${userColumns('a', 'actor_')}, ${userColumns('t', 'target_')}
         FROM admin_audit_logs l
         LEFT JOIN users a ON a.id = l.actor_id
         LEFT JOIN users t ON t.id = l.target_user_id
         ${whereSql}
        ORDER BY l.created_at DESC, l.id DESC LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    ),
    query(`SELECT count(*) AS total FROM admin_audit_logs l ${whereSql}`, params),
  ]);
  const items = list.rows.map((r) => ({
    id: Number(r.id),
    actor: userSummary(r, 'actor_'),
    action: r.action,
    target: userSummary(r, 'target_'),
    metadata: r.metadata ?? {},
    ipAddress: r.ip ?? null,
    createdAt: iso(r.created_at),
  }));
  return pageResult(items, pagination, Number(count.rows[0].total));
}
