import { config } from '../config.js';
import { query } from '../db.js';
import { newOpaqueToken, sha256, signAccessToken } from '../lib/tokens.js';
import { hub } from '../realtime/hub.js';

// Quy ước trạng thái của một dòng user_sessions:
//   revoked_at IS NULL                       -> đang hoạt động
//   revoked_at NOT NULL, replaced_by NOT NULL -> đã XOAY VÒNG (refresh): access token cũ vẫn dùng được tới khi hết hạn
//   revoked_at NOT NULL, replaced_by NULL     -> đã THU HỒI (đăng xuất, đổi mật khẩu, bị khóa…): mọi token bị từ chối

export async function createSession(db, { userId, userAgent, ip }) {
  const refreshToken = newOpaqueToken();
  const { rows } = await db.query(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, user_agent, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))
     RETURNING id`,
    [userId, sha256(refreshToken), userAgent, ip, config.auth.refreshTtlDays]
  );
  return { sessionId: rows[0].id, refreshToken };
}

/** AuthTokens theo openapi. */
export function buildTokens({ userId, role, sessionId, refreshToken }) {
  return {
    accessToken: signAccessToken({ userId, role, sessionId }),
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: config.auth.accessTtlSeconds,
  };
}

/** Trạng thái user + session cho mỗi request / kết nối WS. null nếu session không tồn tại. */
export async function loadAuthState(userId, sessionId) {
  const { rows } = await query(
    `SELECT u.role, u.status, s.revoked_at, s.replaced_by
       FROM user_sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.user_id = $2`,
    [sessionId, userId]
  );
  const row = rows[0];
  if (!row) return null;
  return { role: row.role, status: row.status, sessionValid: !(row.revoked_at && !row.replaced_by) };
}

/**
 * Thu hồi session và ngắt WebSocket tương ứng.
 *  - `sessionId`: chỉ một session
 *  - không có `sessionId`: mọi session của user (trừ `exceptSessionId`), kể cả các session đã xoay vòng
 */
export async function revokeSessions(userId, { sessionId, exceptSessionId, reason, db = { query } } = {}) {
  let rows;
  if (sessionId) {
    ({ rows } = await db.query(
      `UPDATE user_sessions SET revoked_at = coalesce(revoked_at, now()), replaced_by = NULL
        WHERE id = $1 AND user_id = $2 RETURNING id`,
      [sessionId, userId]
    ));
  } else {
    ({ rows } = await db.query(
      `UPDATE user_sessions SET revoked_at = coalesce(revoked_at, now()), replaced_by = NULL
        WHERE user_id = $1 AND ($2::uuid IS NULL OR id <> $2)
          AND (revoked_at IS NULL OR replaced_by IS NOT NULL)
        RETURNING id`,
      [userId, exceptSessionId ?? null]
    ));
  }
  const ids = rows.map((r) => r.id);
  if (reason) {
    if (!sessionId && !exceptSessionId) hub.terminateUser(userId, reason);
    else hub.terminateSessions(ids, reason);
  }
  return ids;
}
