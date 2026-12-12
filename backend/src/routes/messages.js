import { Router } from 'express';
import { config } from '../config.js';
import { errors } from '../lib/errors.js';
import { asyncHandler, parsePagination } from '../lib/http.js';
import { singleFile } from '../lib/upload.js';
import { createValidator, isUuid, requireObjectBody } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { requireUnlocked, UNLOCK_HEADER } from '../middleware/unlock.js';
import { isUnlocked } from '../services/conversations.js';
import * as attachments from '../services/attachments.js';
import { listConversationCalls } from '../services/calls.js';
import * as messages from '../services/messages.js';

// Tin nhắn qua REST (WebSocket là kênh chính, REST dùng để tải lịch sử và dự phòng).

/** Số nguyên dương từ query (undefined nếu không có). */
function intParam(v, value, field, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(n) || n < min || n > max) {
    return v.fail(field, `${field} phải là số nguyên từ ${min}${max < Number.MAX_SAFE_INTEGER ? ` đến ${max}` : ''}`);
  }
  return n;
}

const canReadWith = (req) => (member) => isUnlocked(member, req.get(UNLOCK_HEADER));

// ----- /conversations/{conversationId}/... -----
export const conversationMessagesRouter = Router({ mergeParams: true });
conversationMessagesRouter.use(requireAuth, requireRole('user'));
conversationMessagesRouter.param('conversationId', (req, res, next, value) => {
  if (!isUuid(value)) return next(errors.notFound('Không tìm thấy cuộc trò chuyện'));
  req.params.conversationId = value.toLowerCase();
  next();
});

// GET /conversations/{id}/messages?before=&after=&limit=
conversationMessagesRouter.get(
  '/messages',
  requireUnlocked,
  asyncHandler(async (req, res) => {
    const v = createValidator();
    const before = intParam(v, req.query.before, 'before');
    const after = intParam(v, req.query.after, 'after', { min: 0 });
    const limit = intParam(v, req.query.limit, 'limit', { max: 50 }) ?? 20;
    if (before !== undefined && after !== undefined) v.fail('before', 'Chỉ dùng một trong hai: before hoặc after');
    v.done();
    res.json(await messages.listMessages(req.membership, { before, after, limit }));
  })
);

// POST /conversations/{id}/messages  { clientMessageId, type, content?, attachmentIds? }
conversationMessagesRouter.post(
  '/messages',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const input = messages.parseSendInput(createValidator(), body, isUuid);
    const { message, created } = await messages.sendMessage(req.auth.userId, req.params.conversationId, input, {
      canRead: canReadWith(req),
    });
    res.status(created ? 201 : 200).json(message);
  })
);

// GET /conversations/{id}/messages/search?q=&before=&limit=
conversationMessagesRouter.get(
  '/messages/search',
  requireUnlocked,
  asyncHandler(async (req, res) => {
    const v = createValidator();
    const q = v.string(req.query.q, 'q', { min: 1, max: 100, label: 'từ khóa' });
    const before = intParam(v, req.query.before, 'before');
    const limit = intParam(v, req.query.limit, 'limit', { max: 50 }) ?? 20;
    v.done();
    res.json(await messages.searchMessages(req.membership, { q, before, limit }));
  })
);

// POST /conversations/{id}/read  { lastReadMessageId }
conversationMessagesRouter.post(
  '/read',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const lastReadMessageId =
      body.lastReadMessageId === undefined
        ? v.fail('lastReadMessageId', 'Vui lòng gửi lastReadMessageId')
        : intParam(v, body.lastReadMessageId, 'lastReadMessageId');
    v.done();
    await messages.markRead(req.auth.userId, req.params.conversationId, lastReadMessageId, { canRead: canReadWith(req) });
    res.status(204).end();
  })
);

// POST /conversations/{id}/attachments  (multipart: file ≤ MAX_UPLOAD_MB)
conversationMessagesRouter.post(
  '/attachments',
  requireUnlocked,
  singleFile(config.upload.maxFileMb),
  asyncHandler(async (req, res) => {
    res.status(201).json(await attachments.uploadAttachment(req.membership, req.file));
  })
);

// GET /conversations/{id}/calls?page=&pageSize=  (lịch sử cuộc gọi, mới -> cũ)
conversationMessagesRouter.get(
  '/calls',
  requireUnlocked,
  asyncHandler(async (req, res) => {
    res.json(await listConversationCalls(req.membership, parsePagination(req.query)));
  })
);

// ----- /attachments/{attachmentId}/url -----
export const attachmentsRouter = Router();
attachmentsRouter.use(requireAuth, requireRole('user'));

attachmentsRouter.get(
  '/:attachmentId/url',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.attachmentId)) throw errors.notFound('Không tìm thấy tệp');
    const disposition = req.query.disposition ?? 'inline';
    if (disposition !== 'inline' && disposition !== 'attachment') {
      throw errors.validation([{ field: 'disposition', message: 'disposition phải là inline hoặc attachment' }]);
    }
    res.json(
      await attachments.attachmentUrl(req.auth.userId, req.params.attachmentId.toLowerCase(), {
        disposition,
        unlockToken: req.get(UNLOCK_HEADER),
      })
    );
  })
);

// ----- /messages/{messageId}/recall -----
export const messagesRouter = Router();
messagesRouter.use(requireAuth, requireRole('user'));

messagesRouter.post(
  '/:messageId/recall',
  asyncHandler(async (req, res) => {
    const v = createValidator();
    const messageId = intParam(v, req.params.messageId, 'messageId');
    if (messageId === undefined) throw errors.notFound('Không tìm thấy tin nhắn');
    v.done();
    res.json(await messages.recallMessage(req.auth.userId, messageId, { canRead: canReadWith(req) }));
  })
);
