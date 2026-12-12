import { hub } from './hub.js';

// "Đang soạn tin" (typing.update -> typing.updated).
//   - Tự tắt sau 5 giây nếu client không gửi lại isTyping = true.
//   - Phát tối đa 1 lần / giây cho mỗi (hội thoại, người dùng); các lần lặp lại chỉ gia hạn hẹn giờ.
//   - Tắt ngay khi người đó gửi tin nhắn hoặc đóng kết nối đang soạn.

const AUTO_OFF_MS = 5_000;
const MIN_INTERVAL_MS = 1_000;
const states = new Map(); // `${conversationId}:${userId}` -> { timer, recipients, lastSentAt, ws }

const keyOf = (conversationId, userId) => `${conversationId}:${userId}`;

function emit(conversationId, userId, recipients, isTyping) {
  hub.sendToUsers(recipients, 'typing.updated', { conversationId, userId, isTyping });
}

/** `recipients`: các thành viên khác (đã lọc chặn). */
export function updateTyping(ws, conversationId, recipients, isTyping) {
  const userId = ws.userId;
  const key = keyOf(conversationId, userId);
  const state = states.get(key);

  if (!isTyping) {
    clearTyping(userId, conversationId);
    return;
  }
  if (state) {
    clearTimeout(state.timer);
    state.recipients = recipients;
    state.ws = ws;
    if (Date.now() - state.lastSentAt >= MIN_INTERVAL_MS) {
      state.lastSentAt = Date.now();
      emit(conversationId, userId, recipients, true);
    }
  } else {
    emit(conversationId, userId, recipients, true);
  }
  const next = state ?? { recipients, lastSentAt: Date.now(), ws };
  next.timer = setTimeout(() => clearTyping(userId, conversationId), AUTO_OFF_MS);
  next.timer.unref?.();
  states.set(key, next);
  if (!ws.typingKeys) ws.typingKeys = new Set();
  ws.typingKeys.add(key);
}

export function clearTyping(userId, conversationId) {
  const key = keyOf(conversationId, userId);
  const state = states.get(key);
  if (!state) return;
  clearTimeout(state.timer);
  states.delete(key);
  state.ws?.typingKeys?.delete(key);
  emit(conversationId, userId, state.recipients, false);
}

/** Kết nối đóng: tắt các trạng thái soạn tin mà kết nối này đang giữ. */
export function clearTypingOf(ws) {
  for (const key of [...(ws.typingKeys ?? [])]) {
    const state = states.get(key);
    if (state?.ws === ws) {
      const [conversationId, userId] = key.split(':');
      clearTyping(userId, conversationId);
    }
  }
}
