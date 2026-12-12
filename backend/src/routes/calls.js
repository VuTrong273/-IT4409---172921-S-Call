import { Router } from 'express';
import { errors } from '../lib/errors.js';
import { asyncHandler } from '../lib/http.js';
import { isUuid } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getCall } from '../services/calls.js';
import { getIceServers } from '../turn.js';

// Cuộc gọi qua REST (signaling đi qua WebSocket). Lịch sử theo hội thoại: GET /conversations/{id}/calls (routes/messages.js).

export const callsRouter = Router();
callsRouter.use(requireAuth, requireRole('user'));

// GET /calls/ice-servers — gọi trước mỗi cuộc gọi (credential TURN có hạn)
callsRouter.get(
  '/ice-servers',
  asyncHandler(async (req, res) => {
    res.json(await getIceServers(req.auth.userId));
  })
);

// GET /calls/{callId} — chỉ caller / callee
callsRouter.get(
  '/:callId',
  asyncHandler(async (req, res) => {
    if (!isUuid(req.params.callId)) throw errors.notFound('Không tìm thấy cuộc gọi');
    res.json(await getCall(req.auth.userId, req.params.callId.toLowerCase()));
  })
);
