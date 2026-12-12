import { errors } from '../lib/errors.js';
import { asyncHandler } from '../lib/http.js';
import { isUuid } from '../lib/validation.js';
import { isUnlocked, loadMembership } from '../services/conversations.js';

export const UNLOCK_HEADER = 'x-conversation-unlock-token';

/**
 * Dùng sau requireAuth cho các route đọc / ghi nội dung hội thoại (tin nhắn, tệp, tìm kiếm, đã xem).
 *   - Không phải thành viên -> 404.
 *   - Người dùng đã đặt PIN mà thiếu / sai header X-Conversation-Unlock-Token -> 423 CONVERSATION_LOCKED.
 * Gắn req.membership (dòng conversation_members + type của hội thoại).
 */
export const requireUnlocked = asyncHandler(async (req, res, next) => {
  const { conversationId } = req.params;
  if (!isUuid(conversationId)) throw errors.notFound('Không tìm thấy cuộc trò chuyện');
  const member = await loadMembership(conversationId.toLowerCase(), req.auth.userId);
  if (!isUnlocked(member, req.get(UNLOCK_HEADER))) throw errors.conversationLocked();
  req.membership = member;
  next();
});
