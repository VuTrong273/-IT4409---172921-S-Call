import { Router } from 'express';
import { errors } from '../lib/errors.js';
import { asyncHandler, parsePagination } from '../lib/http.js';
import { isUuid } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as blocks from '../services/blocks.js';

export const blocksRouter = Router();
blocksRouter.use(requireAuth, requireRole('user'));

// GET /blocks
blocksRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await blocks.listBlocks(req.auth.userId, parsePagination(req.query)));
  })
);

// PUT /blocks/{userId}  (idempotent)
blocksRouter.put(
  '/:userId',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw errors.notFound('Không tìm thấy người dùng');
    await blocks.blockUser(req.auth.userId, req.params.userId.toLowerCase());
    res.status(204).end();
  })
);

// DELETE /blocks/{userId}  (idempotent, không khôi phục bạn bè)
blocksRouter.delete(
  '/:userId',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw errors.validation([{ field: 'userId', message: 'userId phải là UUID hợp lệ' }]);
    await blocks.unblockUser(req.auth.userId, req.params.userId.toLowerCase());
    res.status(204).end();
  })
);
