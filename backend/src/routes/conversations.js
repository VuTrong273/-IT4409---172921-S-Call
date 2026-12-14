import { Router } from 'express';
import { config } from '../config.js';
import { errors } from '../lib/errors.js';
import { asyncHandler, parsePagination } from '../lib/http.js';
import { assertAvatarImage, singleFile } from '../lib/upload.js';
import { createValidator, isUuid, PIN_RE, requireObjectBody } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { UNLOCK_HEADER } from '../middleware/unlock.js';
import * as conversations from '../services/conversations.js';
import * as pins from '../services/pin.js';

// Hội thoại, nhóm, thành viên, PIN. Chức năng nhắn tin: chỉ role `user`.
export const conversationsRouter = Router();
conversationsRouter.use(requireAuth, requireRole('user'));

// conversationId sai định dạng -> 404 (giống không tồn tại); chuẩn hóa chữ thường
conversationsRouter.param('conversationId', (req, res, next, value) => {
  if (!isUuid(value)) return next(errors.notFound('Không tìm thấy cuộc trò chuyện'));
  req.params.conversationId = value.toLowerCase();
  next();
});

/** Mảng UUID không trùng, độ dài trong [min, max]; trả về mảng chữ thường. */
function uuidList(v, value, field, { min, max }) {
  if (!Array.isArray(value)) return v.fail(field, `${field} phải là một mảng ID người dùng`);
  if (value.length < min || value.length > max) return v.fail(field, `${field} cần từ ${min} đến ${max} người`);
  if (!value.every(isUuid)) return v.fail(field, `${field} chứa ID không hợp lệ`);
  const ids = value.map((id) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) return v.fail(field, `${field} có ID bị trùng`);
  return ids;
}

function pinField(v, value, field, { required = true } = {}) {
  if (value === undefined && !required) return undefined;
  if (typeof value !== 'string' || !PIN_RE.test(value)) return v.fail(field, 'Mã PIN gồm đúng 4 chữ số');
  return value;
}

// GET /conversations?type=&q=&page=&pageSize=
conversationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination(req.query);
    const v = createValidator();
    const { type } = req.query;
    if (type !== undefined && type !== 'direct' && type !== 'group') v.fail('type', 'type phải là direct hoặc group');
    const q = req.query.q === undefined ? '' : v.string(req.query.q, 'q', { required: false, max: 100, label: 'từ khóa' });
    v.done();
    res.json(await conversations.listConversations(req.auth.userId, { type, q }, pagination));
  })
);

// POST /conversations  { type: 'direct', userId } | { type: 'group', name, memberIds }
conversationsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    if (body.type === 'direct') {
      if (!isUuid(body.userId)) v.fail('userId', 'userId phải là UUID hợp lệ');
      v.done();
      const { status, conversation } = await conversations.openDirect(req.auth.userId, body.userId.toLowerCase());
      return res.status(status).json(conversation);
    }
    if (body.type === 'group') {
      const name = v.string(body.name, 'name', { min: 1, max: 100, label: 'tên nhóm' });
      const memberIds = uuidList(v, body.memberIds, 'memberIds', { min: 2, max: conversations.MAX_GROUP_MEMBERS - 1 });
      v.done();
      return res.status(201).json(await conversations.createGroup(req.auth.userId, { name, memberIds }));
    }
    throw errors.validation([{ field: 'type', message: 'type phải là direct hoặc group' }]);
  })
);

// GET /conversations/{id}  (gửi kèm unlock token để nhận lastMessage của hội thoại có PIN)
conversationsRouter.get(
  '/:conversationId',
  asyncHandler(async (req, res) => {
    res.json(
      await conversations.getConversation(req.auth.userId, req.params.conversationId, {
        unlockToken: req.get(UNLOCK_HEADER),
      })
    );
  })
);

// PATCH /conversations/{id}  { name?, memberPermissions?: { editProfile?, pinMessages?, sendMessages? } }
conversationsRouter.patch(
  '/:conversationId',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    if (body.name === undefined && body.memberPermissions === undefined) {
      v.fail('name', 'Cần ít nhất một trường name hoặc memberPermissions');
    }
    const name = body.name === undefined ? undefined : v.string(body.name, 'name', { min: 1, max: 100, label: 'tên nhóm' });
    let memberPermissions;
    if (body.memberPermissions !== undefined) {
      const value = body.memberPermissions;
      const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : null;
      if (!keys?.length || keys.some((key) => !conversations.PERMISSION_KEYS.includes(key) || typeof value[key] !== 'boolean')) {
        v.fail('memberPermissions', `memberPermissions gồm các trường boolean: ${conversations.PERMISSION_KEYS.join(', ')}`);
      } else memberPermissions = value;
    }
    v.done();
    res.json(await conversations.updateGroup(req.auth.userId, req.params.conversationId, { name, memberPermissions }));
  })
);

// PATCH /conversations/{id}/preferences  { pinned?, archived?, muted?, mutedUntil? }  (cài đặt riêng của người dùng)
conversationsRouter.patch(
  '/:conversationId/preferences',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const fields = ['pinned', 'archived', 'muted'];
    if (fields.every((field) => body[field] === undefined)) v.fail('pinned', `Cần ít nhất một trường: ${fields.join(', ')}`);
    for (const field of fields) {
      if (body[field] !== undefined && typeof body[field] !== 'boolean') v.fail(field, `${field} phải là true hoặc false`);
    }
    let mutedUntil;
    if (body.mutedUntil !== undefined && body.mutedUntil !== null) {
      const time = typeof body.mutedUntil === 'string' ? Date.parse(body.mutedUntil) : NaN;
      if (body.muted !== true) v.fail('mutedUntil', 'mutedUntil chỉ dùng cùng muted = true');
      else if (!Number.isFinite(time) || time <= Date.now()) v.fail('mutedUntil', 'mutedUntil phải là thời điểm trong tương lai (ISO 8601)');
      else mutedUntil = new Date(time).toISOString();
    }
    v.done();
    const { pinned, archived, muted } = body;
    res.json(await conversations.updatePreferences(req.auth.userId, req.params.conversationId, { pinned, archived, muted, mutedUntil }));
  })
);

// PUT /conversations/{id}/avatar  (multipart: file; jpeg/png/webp ≤ AVATAR_MAX_MB)
conversationsRouter.put(
  '/:conversationId/avatar',
  singleFile(config.upload.maxAvatarMb),
  asyncHandler(async (req, res) => {
    const type = await assertAvatarImage(req.file);
    res.json(await conversations.setGroupAvatar(req.auth.userId, req.params.conversationId, req.file, type));
  })
);

// GET /conversations/{id}/members
conversationsRouter.get(
  '/:conversationId/members',
  asyncHandler(async (req, res) => {
    res.json({ items: await conversations.listMembers(req.auth.userId, req.params.conversationId) });
  })
);

// POST /conversations/{id}/members  { userIds }
conversationsRouter.post(
  '/:conversationId/members',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const userIds = uuidList(v, body.userIds, 'userIds', { min: 1, max: 50 });
    v.done();
    res.json({ items: await conversations.addMembers(req.auth.userId, req.params.conversationId, userIds) });
  })
);

// DELETE /conversations/{id}/members/{userId}  (Trưởng nhóm xóa người khác, hoặc tự rời nhóm)
conversationsRouter.delete(
  '/:conversationId/members/:userId',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw errors.notFound('Người này không còn trong nhóm');
    await conversations.removeMember(req.auth.userId, req.params.conversationId, req.params.userId.toLowerCase());
    res.status(204).end();
  })
);

// PUT /conversations/{id}/pin  { pin, currentPin? }
conversationsRouter.put(
  '/:conversationId/pin',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const pin = pinField(v, body.pin, 'pin');
    const currentPin = pinField(v, body.currentPin, 'currentPin', { required: false });
    v.done();
    await pins.setPin(req.auth.userId, req.params.conversationId, { pin, currentPin });
    res.status(204).end();
  })
);

// POST /conversations/{id}/pin/verify  { pin }
conversationsRouter.post(
  '/:conversationId/pin/verify',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const pin = pinField(v, body.pin, 'pin');
    v.done();
    res.json(await pins.verifyPin(req.auth.userId, req.params.conversationId, pin));
  })
);

// POST /conversations/{id}/pin/disable  { pin } | { password }
conversationsRouter.post(
  '/:conversationId/pin/disable',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    let pin;
    let password;
    if (body.pin !== undefined) pin = pinField(v, body.pin, 'pin');
    else if (body.password !== undefined) password = v.password(body.password);
    else v.fail('pin', 'Vui lòng nhập mã PIN hiện tại hoặc mật khẩu tài khoản');
    v.done();
    await pins.disablePin(req.auth.userId, req.params.conversationId, { pin, password });
    res.status(204).end();
  })
);
