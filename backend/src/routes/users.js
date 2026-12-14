import { Router } from 'express';
import { config } from '../config.js';
import { errors } from '../lib/errors.js';
import { asyncHandler } from '../lib/http.js';
import { assertAvatarImage, singleFile } from '../lib/upload.js';
import { createValidator, isUuid, requireObjectBody } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as users from '../services/users.js';

export const usersRouter = Router();
usersRouter.use(requireAuth);

// GET /users/me
usersRouter.get(
  '/me',
  asyncHandler(async (req, res) => res.json(await users.getMe(req.auth.userId)))
);

const PROFILE_FIELDS = ['displayName', 'bio', 'gender', 'dateOfBirth', 'phoneNumber'];

// PATCH /users/me  { displayName?, bio?, gender?, dateOfBirth?, phoneNumber? }  (null hoặc '' = xóa trường tùy chọn)
usersRouter.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    if (PROFILE_FIELDS.every((field) => body[field] === undefined)) {
      v.fail('displayName', `Cần ít nhất một trường: ${PROFILE_FIELDS.join(', ')}`);
    }
    const changes = {
      displayName: body.displayName === undefined ? undefined : v.displayName(body.displayName),
      bio: v.optional(body.bio, (bio) => v.string(bio, 'bio', { required: false, max: 255, label: 'giới thiệu' }) || null),
      gender: v.gender(body.gender),
      dateOfBirth: v.dateOfBirth(body.dateOfBirth),
      phoneNumber: v.phoneNumber(body.phoneNumber),
    };
    v.done();
    res.json(await users.updateMe(req.auth.userId, changes));
  })
);

// PUT /users/me/avatar  (multipart: file; jpeg/png/webp ≤ AVATAR_MAX_MB)
usersRouter.put(
  '/me/avatar',
  singleFile(config.upload.maxAvatarMb),
  asyncHandler(async (req, res) => {
    const type = await assertAvatarImage(req.file);
    res.json(await users.setMyAvatar(req.auth.userId, req.file, type));
  })
);

// DELETE /users/me/avatar
usersRouter.delete(
  '/me/avatar',
  asyncHandler(async (req, res) => {
    await users.deleteMyAvatar(req.auth.userId);
    res.status(204).end();
  })
);

// PATCH /users/me/password
usersRouter.patch(
  '/me/password',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const currentPassword = v.password(body.currentPassword, 'currentPassword');
    const newPassword = v.newPassword(body.newPassword);
    if (newPassword && body.confirmPassword !== newPassword) v.fail('confirmPassword', 'Mật khẩu nhập lại chưa khớp');
    v.done();
    await users.changePassword(req.auth, { currentPassword, newPassword });
    res.status(204).end();
  })
);

// POST /users/me/deactivate  { password }
usersRouter.post(
  '/me/deactivate',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const password = v.password(body.password);
    v.done();
    await users.deactivate(req.auth, password);
    res.status(204).end();
  })
);

// GET /users/me/nicknames  (biệt danh mình đã đặt cho người khác)
usersRouter.get(
  '/me/nicknames',
  requireRole('user'),
  asyncHandler(async (req, res) => res.json({ items: await users.listNicknames(req.auth.userId) }))
);

// PUT /users/{userId}/nickname  { nickname }  |  DELETE /users/{userId}/nickname
usersRouter.put(
  '/:userId/nickname',
  requireRole('user'),
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw errors.notFound('Không tìm thấy người dùng');
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const nickname = v.string(body.nickname, 'nickname', { min: 1, max: 100, label: 'biệt danh' });
    v.done();
    res.json(await users.setNickname(req.auth.userId, req.params.userId.toLowerCase(), nickname));
  })
);

usersRouter.delete(
  '/:userId/nickname',
  requireRole('user'),
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw errors.notFound('Không tìm thấy người dùng');
    await users.setNickname(req.auth.userId, req.params.userId.toLowerCase(), null);
    res.status(204).end();
  })
);

// GET /users/search?q=  (chức năng mạng xã hội: chỉ role user)
usersRouter.get(
  '/search',
  requireRole('user'),
  asyncHandler(async (req, res) => {
    const v = createValidator();
    const q = v.string(req.query.q, 'q', { min: 3, max: 100, label: 'từ khóa' });
    v.done();
    res.json({ items: await users.searchUsers(req.auth.userId, q) });
  })
);

// GET /users/{userId}
usersRouter.get(
  '/:userId',
  requireRole('user'),
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw errors.notFound('Không tìm thấy người dùng');
    res.json(await users.getPublicUser(req.auth.userId, req.params.userId));
  })
);
