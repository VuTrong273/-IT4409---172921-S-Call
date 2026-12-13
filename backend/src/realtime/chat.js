import { query } from '../db.js';
import { AppError, errors } from '../lib/errors.js';
import { verifyUnlockToken } from '../lib/tokens.js';
import { createValidator, isUuid } from '../lib/validation.js';
import { loadMembership } from '../services/conversations.js';
import { markRead, parseSendInput, recallMessage, sendMessage } from '../services/messages.js';
import { on } from './router.js';
import { updateTyping } from './typing.js';
import { connectionUnlocked, forgetUnlock, rememberUnlock } from './unlocks.js';

// Sự kiện chat client -> server (asyncapi): message.send, message.recall, message.read, typing.update,
// conversation.unlock, conversation.lock. Chỉ role `user` (quản trị viên không nhắn tin).

const SEND_WINDOW_MS = 10_000;
const SEND_MAX = 20;

function requireUser(ctx) {
  if (ctx.role !== 'user') throw errors.forbidden('Tài khoản quản trị không dùng chức năng nhắn tin');
}

function conversationIdOf(data) {
  if (!isUuid(data.conversationId)) {
    throw errors.validation([{ field: 'conversationId', message: 'conversationId phải là UUID hợp lệ' }]);
  }
  return data.conversationId.toLowerCase();
}

function messageIdOf(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw errors.validation([{ field, message: `${field} phải là số nguyên dương` }]);
  return id;
}

/** Mở khóa theo kết nối (asyncapi §6). */
const canReadOn = (ws, conversationId) => (member) =>
  connectionUnlocked(ws, conversationId ?? member.conversation_id, {
    hasPin: Boolean(member.pin_hash),
    pinSetAt: member.pin_set_at,
  });

/** message.send ≤ 20 tin / 10 giây cho mỗi kết nối. */
function checkSendRate(ws) {
  const now = Date.now();
  ws.sendTimes = (ws.sendTimes ?? []).filter((t) => now - t < SEND_WINDOW_MS);
  if (ws.sendTimes.length >= SEND_MAX) {
    const retry = Math.ceil((SEND_WINDOW_MS - (now - ws.sendTimes[0])) / 1000);
    throw new AppError(429, 'RATE_LIMITED', 'Bạn gửi tin nhắn quá nhanh, vui lòng chậm lại', {
      headers: { 'Retry-After': String(Math.max(retry, 1)) },
    });
  }
  ws.sendTimes.push(now);
}

on('message.send', async (ctx, data) => {
  requireUser(ctx);
  const conversationId = conversationIdOf(data);
  checkSendRate(ctx.ws);
  const input = parseSendInput(createValidator(), data, isUuid);
  const { message } = await sendMessage(ctx.userId, conversationId, input, {
    canRead: canReadOn(ctx.ws, conversationId),
    except: ctx.ws,
  });
  return { message };
});

on('message.recall', async (ctx, data) => {
  requireUser(ctx);
  const messageId = messageIdOf(data.messageId, 'messageId');
  const message = await recallMessage(ctx.userId, messageId, { canRead: canReadOn(ctx.ws) });
  return { message };
});

on('message.read', async (ctx, data) => {
  requireUser(ctx);
  const conversationId = conversationIdOf(data);
  const lastReadMessageId = messageIdOf(data.lastReadMessageId, 'lastReadMessageId');
  await markRead(ctx.userId, conversationId, lastReadMessageId, { canRead: canReadOn(ctx.ws, conversationId) });
  return {};
});

on('typing.update', async (ctx, data) => {
  requireUser(ctx);
  const conversationId = conversationIdOf(data);
  if (typeof data.isTyping !== 'boolean') {
    throw errors.validation([{ field: 'isTyping', message: 'isTyping phải là true hoặc false' }]);
  }
  await loadMembership(conversationId, ctx.userId);
  // Thành viên khác, bỏ qua người có quan hệ chặn với mình
  const { rows } = await query(
    `SELECT m.user_id FROM conversation_members m
      WHERE m.conversation_id = $1 AND m.left_at IS NULL AND m.user_id <> $2
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
                         WHERE (b.blocker_id = $2 AND b.blocked_id = m.user_id) OR (b.blocker_id = m.user_id AND b.blocked_id = $2))`,
    [conversationId, ctx.userId]
  );
  updateTyping(
    ctx.ws,
    conversationId,
    rows.map((r) => r.user_id),
    data.isTyping
  );
}, { ack: false }); // asyncapi: typing.update không có ack (lỗi vẫn trả `error`)

// Khóa lại phải hủy yêu cầu mở khóa còn đang chờ truy vấn thành viên.
const pendingUnlocks = new WeakMap();

on('conversation.unlock', async (ctx, data) => {
  requireUser(ctx);
  const conversationId = conversationIdOf(data);
  const pending = pendingUnlocks.get(ctx.ws) ?? new Map();
  pendingUnlocks.set(ctx.ws, pending);
  const attempt = Symbol();
  pending.set(conversationId, attempt);
  try {
    const member = await loadMembership(conversationId, ctx.userId);
    if (pending.get(conversationId) !== attempt || !member.pin_hash) return {};
    const payload = verifyUnlockToken(data.unlockToken, {
      userId: ctx.userId,
      conversationId,
      pinSetAt: member.pin_set_at,
    });
    if (!payload) throw new AppError(423, 'CONVERSATION_LOCKED', 'Mã mở khóa không hợp lệ hoặc đã hết hạn, vui lòng nhập lại PIN');
    rememberUnlock(ctx.ws, conversationId, payload);
    return {};
  } finally {
    if (pending.get(conversationId) === attempt) pending.delete(conversationId);
  }
});

on('conversation.lock', async (ctx, data) => {
  const conversationId = conversationIdOf(data);
  pendingUnlocks.get(ctx.ws)?.delete(conversationId);
  forgetUnlock(ctx.ws, conversationId);
  return {};
});
