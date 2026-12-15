import { Router } from 'express';
import { config } from '../config.js';
import { asyncHandler } from '../lib/http.js';
import { clientInet, userAgentOf } from '../lib/ip.js';
import { signWsTicket } from '../lib/tokens.js';
import { createValidator, OTP_RE, requireObjectBody } from '../lib/validation.js';
import { authenticate, requireAuth } from '../middleware/auth.js';
import { isDemoAccount } from '../services/accounts.js';
import * as authService from '../services/auth.js';

export const authRouter = Router();

const metaOf = (req) => ({ ip: clientInet(req), userAgent: userAgentOf(req) });

// POST /auth/register
authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const email = v.email(body.email);
    const username = v.username(body.username);
    const displayName = v.displayName(body.displayName);
    const password = v.newPassword(body.password, 'password');
    const dateOfBirth = v.dateOfBirth(body.dateOfBirth);
    const phoneNumber = v.phoneNumber(body.phoneNumber);
    if (email && isDemoAccount(email)) v.fail('email', 'Tên miền email này dành cho tài khoản mẫu, vui lòng dùng email khác');
    v.done();
    res.status(201).json(await authService.register({ email, username, displayName, password, dateOfBirth, phoneNumber }, metaOf(req)));
  })
);

// POST /auth/login
authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const identifier = v.string(body.identifier, 'identifier', { max: 254, label: 'email hoặc tên đăng nhập' });
    const password = v.password(body.password);
    v.done();
    res.json(await authService.login({ identifier, password }, metaOf(req)));
  })
);

// POST /auth/refresh
authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const refreshToken = v.string(body.refreshToken, 'refreshToken', { max: 200, label: 'refresh token' });
    v.done();
    res.json(await authService.refresh(refreshToken, metaOf(req)));
  })
);

// POST /auth/logout  (access token hết hạn vẫn đăng xuất được nếu gửi kèm refresh token)
authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    let auth = null;
    try {
      auth = await authenticate(req);
    } catch (err) {
      if (typeof body.refreshToken !== 'string' || !body.refreshToken) throw err;
    }
    await authService.logout(auth, { refreshToken: body.refreshToken, allDevices: body.allDevices });
    res.status(204).end();
  })
);

// POST /auth/forgot-password
authRouter.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const identifier = v.string(body.identifier, 'identifier', { max: 254, label: 'email hoặc tên đăng nhập' });
    v.done();
    res.json(await authService.forgotPassword(identifier, metaOf(req)));
  })
);

// POST /auth/reset-password
authRouter.post(
  '/reset-password',
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const email = v.email(body.email);
    if (typeof body.otp !== 'string' || !OTP_RE.test(body.otp)) v.fail('otp', 'Mã OTP gồm đúng 6 chữ số');
    const newPassword = v.newPassword(body.newPassword);
    if (newPassword && body.confirmPassword !== newPassword) v.fail('confirmPassword', 'Mật khẩu nhập lại chưa khớp');
    v.done();
    await authService.resetPassword({ email, otp: body.otp, newPassword });
    res.status(204).end();
  })
);

// POST /auth/ws-ticket
authRouter.post(
  '/ws-ticket',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { userId, role, sessionId } = req.auth;
    res.json({
      ticket: signWsTicket({ userId, role, sessionId }),
      expiresIn: config.auth.wsTicketTtlSeconds,
      url: `${config.publicUrl.replace(/^http/, 'ws')}/ws`,
    });
  })
);
