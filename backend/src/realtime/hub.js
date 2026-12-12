import { EventEmitter } from 'node:events';

// Sổ đăng ký kết nối WebSocket trong RAM (backend chạy MỘT instance).
//   user    -> các kết nối (nhiều tab/thiết bị)
//   session -> các kết nối (để đăng xuất / thu hồi đúng phiên)
// Sự kiện: 'user:online' (kết nối đầu tiên), 'user:offline' (kết nối cuối cùng đóng).

export const CLOSE = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  UNAUTHENTICATED: 4001,
  SESSION_TERMINATED: 4002,
  HEARTBEAT_TIMEOUT: 4003,
  FLOOD: 4004,
  BAD_FRAME: 4009,
};

const TERMINATE_MESSAGES = {
  banned: 'Tài khoản của bạn đã bị khóa bởi quản trị viên',
  deleted: 'Tài khoản của bạn đã bị xóa',
  deactivated: 'Tài khoản đã được vô hiệu hóa',
  logout: 'Bạn đã đăng xuất',
  password_changed: 'Mật khẩu đã thay đổi, vui lòng đăng nhập lại',
  session_revoked: 'Phiên đăng nhập đã bị thu hồi',
};

const byUser = new Map();
const bySession = new Map();
export const hubEvents = new EventEmitter();

const addTo = (map, key, ws) => {
  let set = map.get(key);
  if (!set) map.set(key, (set = new Set()));
  set.add(ws);
  return set;
};
const removeFrom = (map, key, ws) => {
  const set = map.get(key);
  if (!set) return 0;
  set.delete(ws);
  if (set.size === 0) map.delete(key);
  return set.size;
};

export function frame(type, data, requestId) {
  return JSON.stringify({ type, ...(requestId ? { requestId } : {}), ...(data !== undefined ? { data } : {}) });
}

export function sendRaw(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(payload);
}

export function send(ws, type, data, requestId) {
  sendRaw(ws, frame(type, data, requestId));
}

export const hub = {
  add(ws) {
    if (ws.registered) return;
    ws.registered = true;
    const isFirst = !byUser.has(ws.userId);
    addTo(byUser, ws.userId, ws);
    addTo(bySession, ws.sessionId, ws);
    if (isFirst) hubEvents.emit('user:online', ws.userId);
  },

  /** Idempotent: gọi nhiều lần (terminate rồi sự kiện close) chỉ gỡ một lần. */
  remove(ws) {
    if (!ws.registered) return;
    ws.registered = false;
    removeFrom(bySession, ws.sessionId, ws);
    const left = removeFrom(byUser, ws.userId, ws);
    if (left === 0) hubEvents.emit('user:offline', ws.userId);
  },

  connectionsOf: (userId) => byUser.get(userId) ?? new Set(),
  isOnline: (userId) => byUser.has(userId),
  onlineUserIds: () => [...byUser.keys()],
  allConnections: () => [...byUser.values()].flatMap((set) => [...set]),

  /** Gửi cho mọi kết nối của một người dùng (trừ `except`). */
  sendToUser(userId, type, data, { except } = {}) {
    const set = byUser.get(userId);
    if (!set) return;
    const payload = frame(type, data);
    for (const ws of set) if (ws !== except) sendRaw(ws, payload);
  },

  sendToUsers(userIds, type, data, opts) {
    for (const id of new Set(userIds)) hub.sendToUser(id, type, data, opts);
  },

  /** Refresh token xoay vòng tạo session mới: chuyển các kết nối sang session id mới. */
  rebindSession(oldSessionId, newSessionId) {
    const set = bySession.get(oldSessionId);
    if (!set) return;
    bySession.delete(oldSessionId);
    for (const ws of set) {
      ws.sessionId = newSessionId;
      addTo(bySession, newSessionId, ws);
    }
  },

  /** Gửi `session.terminated` rồi đóng kết nối với mã 4002. */
  terminateSessions(sessionIds, reason) {
    for (const sid of sessionIds) {
      for (const ws of [...(bySession.get(sid) ?? [])]) terminate(ws, reason);
    }
  },

  terminateUser(userId, reason) {
    for (const ws of [...(byUser.get(userId) ?? [])]) terminate(ws, reason);
  },
};

function terminate(ws, reason) {
  send(ws, 'session.terminated', { reason, message: TERMINATE_MESSAGES[reason] ?? TERMINATE_MESSAGES.session_revoked });
  ws.terminated = true;
  try {
    ws.close(CLOSE.SESSION_TERMINATED, reason);
  } catch {
    ws.terminate();
  }
  // Gỡ khỏi sổ ngay (không chờ sự kiện close) để sự kiện sau đó không còn gửi tới kết nối này.
  hub.remove(ws);
}
