// Trạng thái mở khóa PIN theo TỪNG kết nối WebSocket (asyncapi §6).
//   ws.unlocks: Map<conversationId, { exp: ms, psa: ms }>
//   - `conversation.unlock` (token hợp lệ) -> ghi vào map; `conversation.lock` -> xóa.
//   - Hết hạn token, hoặc người dùng đổi/tắt PIN (pin_set_at khác `psa`) -> coi như chưa mở khóa.

const psaOf = (pinSetAt) => (pinSetAt ? new Date(pinSetAt).getTime() : 0);

export function rememberUnlock(ws, conversationId, payload) {
  if (!ws.unlocks) ws.unlocks = new Map();
  ws.unlocks.set(conversationId, { exp: payload.exp * 1000, psa: payload.psa });
}

export function forgetUnlock(ws, conversationId) {
  ws.unlocks?.delete(conversationId);
}

/** Kết nối được xem nội dung hội thoại: người dùng không đặt PIN, hoặc kết nối đã mở khóa còn hiệu lực. */
export function connectionUnlocked(ws, conversationId, { hasPin, pinSetAt }) {
  if (!hasPin) return true;
  const entry = ws.unlocks?.get(conversationId);
  if (!entry) return false;
  if (entry.exp <= Date.now() || entry.psa !== psaOf(pinSetAt)) {
    ws.unlocks.delete(conversationId);
    return false;
  }
  return true;
}
