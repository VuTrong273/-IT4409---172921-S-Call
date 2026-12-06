import { errors } from '../lib/errors.js';
import { asyncHandler } from '../lib/http.js';
import { verifyAccessToken } from '../lib/tokens.js';
import { loadAuthState } from '../services/sessions.js';

/**
 * Xác thực `Authorization: Bearer <accessToken>`:
 *  - JWT hết hạn -> 401 TOKEN_EXPIRED (frontend sẽ tự gọi /auth/refresh)
 *  - JWT sai / session đã thu hồi / tài khoản đã xóa hoặc vô hiệu hóa -> 401 UNAUTHORIZED
 *  - Tài khoản bị khóa -> 403 ACCOUNT_BANNED
 * Role lấy từ CSDL (không tin claim trong token) để thay đổi quyền có hiệu lực ngay.
 */
export async function authenticate(req) {
  const header = req.headers.authorization;
  const match = typeof header === 'string' && header.match(/^Bearer\s+(\S+)$/i);
  if (!match) throw errors.unauthorized();
  const payload = verifyAccessToken(match[1]);
  const state = await loadAuthState(payload.sub, payload.sid);
  if (!state || !state.sessionValid) throw errors.unauthorized();
  if (state.status === 'banned') throw errors.banned();
  if (state.status !== 'active') throw errors.unauthorized();
  req.auth = { userId: payload.sub, sessionId: payload.sid, role: state.role };
  return req.auth;
}

export const requireAuth = asyncHandler(async (req, _res, next) => {
  await authenticate(req);
  next();
});

/** Chỉ cho phép các role liệt kê (dùng SAU requireAuth). */
export const requireRole =
  (...roles) =>
  (req, _res, next) =>
    roles.includes(req.auth?.role) ? next() : next(errors.forbidden());
