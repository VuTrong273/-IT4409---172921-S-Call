import { Router } from 'express';
import { errors } from '../lib/errors.js';
import { asyncHandler, parsePagination } from '../lib/http.js';
import { createValidator, isUuid, requireObjectBody } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as friends from '../services/friends.js';

// Chức năng mạng xã hội: chỉ role `user` (quản trị viên không có bạn bè).

const requireUuidParam = (name, message) => (req, res, next) =>
  isUuid(req.params[name]) ? next() : next(errors.notFound(message));

// ----- /friends -----
export const friendsRouter = Router();
friendsRouter.use(requireAuth, requireRole('user'));

// GET /friends?q=&page=&pageSize=
friendsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination(req.query);
    const v = createValidator();
    const q = req.query.q === undefined ? '' : v.string(req.query.q, 'q', { required: false, max: 100, label: 'từ khóa' });
    v.done();
    res.json(await friends.listFriends(req.auth.userId, q, pagination));
  })
);

// DELETE /friends/{userId}
friendsRouter.delete(
  '/:userId',
  requireUuidParam('userId', 'Hai bạn chưa là bạn bè'),
  asyncHandler(async (req, res) => {
    await friends.removeFriend(req.auth.userId, req.params.userId.toLowerCase());
    res.status(204).end();
  })
);

// ----- /friend-requests -----
export const friendRequestsRouter = Router();
friendRequestsRouter.use(requireAuth, requireRole('user'));

// GET /friend-requests?direction=incoming|outgoing
friendRequestsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination(req.query);
    const direction = req.query.direction ?? 'incoming';
    if (direction !== 'incoming' && direction !== 'outgoing') {
      throw errors.validation([{ field: 'direction', message: 'direction phải là incoming hoặc outgoing' }]);
    }
    res.json(await friends.listRequests(req.auth.userId, direction, pagination));
  })
);

// POST /friend-requests  { receiverId }
friendRequestsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    if (!isUuid(body.receiverId)) {
      throw errors.validation([{ field: 'receiverId', message: 'receiverId phải là UUID hợp lệ' }]);
    }
    res.status(201).json(await friends.sendRequest(req.auth.userId, body.receiverId.toLowerCase()));
  })
);

const requestNotFound = requireUuidParam('requestId', 'Không tìm thấy lời mời kết bạn');

// DELETE /friend-requests/{requestId}  (người gửi hủy)
friendRequestsRouter.delete(
  '/:requestId',
  requestNotFound,
  asyncHandler(async (req, res) => {
    await friends.cancelRequest(req.params.requestId, req.auth.userId);
    res.status(204).end();
  })
);

// POST /friend-requests/{requestId}/accept
friendRequestsRouter.post(
  '/:requestId/accept',
  requestNotFound,
  asyncHandler(async (req, res) => {
    res.json(await friends.acceptRequest(req.params.requestId, req.auth.userId));
  })
);

// POST /friend-requests/{requestId}/reject
friendRequestsRouter.post(
  '/:requestId/reject',
  requestNotFound,
  asyncHandler(async (req, res) => {
    await friends.rejectRequest(req.params.requestId, req.auth.userId);
    res.status(204).end();
  })
);
