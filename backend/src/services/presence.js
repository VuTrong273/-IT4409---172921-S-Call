import { query } from '../db.js';
import { hub, hubEvents } from '../realtime/hub.js';

// Trạng thái hoạt động (chấm xanh) của người dùng.
//   - Online : có ít nhất một kết nối WebSocket.
//   - Offline: kết nối cuối cùng đóng VÀ không kết nối lại trong OFFLINE_GRACE_MS (F5, đổi mạng ngắn...).
//     Khi đó ghi users.last_seen_at rồi báo `presence.updated` cho bạn bè đang online.
// Backend chạy một instance nên trạng thái giữ trong RAM.

const OFFLINE_GRACE_MS = 5_000;
const offlineTimers = new Map(); // userId -> timeout

/** Đang online (kể cả đang trong thời gian chờ kết nối lại). */
export const isOnline = (userId) => hub.isOnline(userId) || offlineTimers.has(userId);

export async function friendIdsOf(userId) {
  const { rows } = await query(`SELECT friend_id FROM v_user_friends WHERE user_id = $1`, [userId]);
  return rows.map((r) => r.friend_id);
}

/** Danh sách bạn bè đang online (gửi kèm `connection.ready`). */
export async function onlineFriendIds(userId) {
  return (await friendIdsOf(userId)).filter(isOnline);
}

async function broadcast(userId, data) {
  const friends = (await friendIdsOf(userId)).filter((id) => hub.isOnline(id));
  hub.sendToUsers(friends, 'presence.updated', { userId, ...data });
}

hubEvents.on('user:online', (userId) => {
  const timer = offlineTimers.get(userId);
  if (timer) {
    // Kết nối lại trong thời gian chờ: với bạn bè người này chưa từng offline.
    clearTimeout(timer);
    offlineTimers.delete(userId);
    return;
  }
  broadcast(userId, { isOnline: true }).catch((err) => console.error('[presence] lỗi báo online:', err.message));
});

hubEvents.on('user:offline', (userId) => {
  clearTimeout(offlineTimers.get(userId));
  const timer = setTimeout(() => {
    offlineTimers.delete(userId);
    if (hub.isOnline(userId)) return;
    markOffline(userId).catch((err) => console.error('[presence] lỗi báo offline:', err.message));
  }, OFFLINE_GRACE_MS);
  timer.unref?.();
  offlineTimers.set(userId, timer);
});

async function markOffline(userId) {
  const { rows } = await query(`UPDATE users SET last_seen_at = now() WHERE id = $1 RETURNING last_seen_at`, [userId]);
  const lastSeenAt = rows[0]?.last_seen_at ? new Date(rows[0].last_seen_at).toISOString() : null;
  await broadcast(userId, { isOnline: false, lastSeenAt });
}

/**
 * Báo offline ngay (bỏ thời gian chờ) - dùng khi tài khoản bị vô hiệu hóa / khóa / xóa,
 * vì người dùng này sẽ không kết nối lại.
 */
export function forceOffline(userId) {
  if (hub.isOnline(userId)) return;
  const timer = offlineTimers.get(userId);
  if (!timer) return;
  clearTimeout(timer);
  offlineTimers.delete(userId);
  markOffline(userId).catch((err) => console.error('[presence] lỗi báo offline:', err.message));
}

/** Tắt máy chủ: ghi last_seen_at cho mọi người đang online để không mất thời điểm truy cập cuối. */
export async function flushPresence() {
  const ids = [...new Set([...hub.onlineUserIds(), ...offlineTimers.keys()])];
  for (const timer of offlineTimers.values()) clearTimeout(timer);
  offlineTimers.clear();
  if (ids.length) await query(`UPDATE users SET last_seen_at = now() WHERE id = ANY($1::uuid[])`, [ids]);
}
