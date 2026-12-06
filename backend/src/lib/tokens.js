import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { errors } from './errors.js';

const { auth } = config;
const ALG = 'HS256';

// ---------- Access token (JWT 15 phút): sub = userId, role, sid = user_sessions.id ----------
export function signAccessToken({ userId, role, sessionId }) {
  return jwt.sign({ role, sid: sessionId, typ: 'access' }, auth.accessSecret, {
    algorithm: ALG,
    subject: userId,
    expiresIn: auth.accessTtlSeconds,
  });
}

export function verifyAccessToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, auth.accessSecret, { algorithms: [ALG] });
  } catch (err) {
    if (err?.name === 'TokenExpiredError') throw errors.tokenExpired();
    throw errors.unauthorized();
  }
  if (payload?.typ !== 'access' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
    throw errors.unauthorized();
  }
  return payload;
}

// ---------- Refresh token / OTP: chuỗi ngẫu nhiên, DB chỉ lưu SHA-256 ----------
export const newOpaqueToken = () => crypto.randomBytes(32).toString('base64url');
export const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// ---------- WebSocket ticket: JWT 60 giây, dùng MỘT lần (ghi nhớ jti đã dùng trong RAM) ----------
const usedTickets = new Map(); // jti -> thời điểm hết hạn (ms)

export function signWsTicket({ userId, role, sessionId }) {
  return jwt.sign({ role, sid: sessionId, typ: 'ws' }, auth.wsTicketSecret, {
    algorithm: ALG,
    subject: userId,
    expiresIn: auth.wsTicketTtlSeconds,
    jwtid: crypto.randomUUID(),
  });
}

/** Trả về payload nếu ticket hợp lệ và chưa dùng; ngược lại null. */
export function consumeWsTicket(ticket) {
  if (typeof ticket !== 'string' || ticket.length > 2048) return null;
  try {
    const payload = jwt.verify(ticket, auth.wsTicketSecret, { algorithms: [ALG] });
    if (payload?.typ !== 'ws' || !payload.jti || !payload.sub || !payload.sid) return null;
    if (usedTickets.has(payload.jti)) return null;
    usedTickets.set(payload.jti, payload.exp * 1000);
    return payload;
  } catch {
    return null;
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of usedTickets) if (exp < now) usedTickets.delete(jti);
}, 60_000).unref();

// ---------- Unlock token của hội thoại khóa PIN (JWT 15 phút, gắn với 1 user + 1 hội thoại) ----------
// `psa` = pin_set_at lúc cấp: đổi/tắt PIN thì token cũ mất hiệu lực.
export function signUnlockToken({ userId, conversationId, pinSetAt }) {
  const token = jwt.sign(
    { cid: conversationId, psa: pinSetAt ? new Date(pinSetAt).getTime() : 0, typ: 'unlock' },
    auth.unlockTokenSecret,
    { algorithm: ALG, subject: userId, expiresIn: auth.unlockTokenTtlSeconds }
  );
  return { token, expiresAt: new Date(Date.now() + auth.unlockTokenTtlSeconds * 1000).toISOString() };
}

export function verifyUnlockToken(token, { userId, conversationId, pinSetAt }) {
  if (typeof token !== 'string' || !token || token.length > 2048) return null;
  try {
    const p = jwt.verify(token, auth.unlockTokenSecret, { algorithms: [ALG] });
    const psa = pinSetAt ? new Date(pinSetAt).getTime() : 0;
    if (p?.typ !== 'unlock' || p.sub !== userId || p.cid !== conversationId || p.psa !== psa) return null;
    return p;
  } catch {
    return null;
  }
}
