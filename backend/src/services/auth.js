import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { AppError, errors, isUniqueViolation } from '../lib/errors.js';
import { formatVnTime, queueEmail } from '../lib/mailer.js';
import { PROFILE_COLUMNS, userProfile } from '../lib/serializers.js';
import { sha256 } from '../lib/tokens.js';
import { hub } from '../realtime/hub.js';
import { assertNotDemoAccount, hashPassword, verifyPassword } from './accounts.js';
import { buildTokens, createSession, revokeSessions } from './sessions.js';

const OTP_RESEND_COOLDOWN_SECONDS = 30;
const REFRESH_REUSE_GRACE_SECONDS = 10;

// ---------------------------------------------------------------------------
// Đăng ký
// ---------------------------------------------------------------------------
export async function register({ email, username, displayName, password, dateOfBirth = null, phoneNumber = null }, meta) {
  const passwordHash = await hashPassword(password);
  try {
    return await withTransaction(async (db) => {
      const { rows } = await db.query(
        `INSERT INTO users (email, username, display_name, password_hash, date_of_birth, phone_number)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${PROFILE_COLUMNS}`,
        [email, username, displayName, passwordHash, dateOfBirth, phoneNumber]
      );
      const user = rows[0];
      const { sessionId, refreshToken } = await createSession(db, { userId: user.id, ...meta });
      return { tokens: buildTokens({ userId: user.id, role: user.role, sessionId, refreshToken }), user: userProfile(user) };
    });
  } catch (err) {
    if (isUniqueViolation(err, 'uq_users_email')) throw errors.conflict('EMAIL_TAKEN', 'Email đã được sử dụng');
    if (isUniqueViolation(err, 'uq_users_username')) {
      throw errors.conflict('USERNAME_TAKEN', 'Tên đăng nhập đã được sử dụng');
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Đăng nhập
// ---------------------------------------------------------------------------
export async function login({ identifier, password }, meta) {
  const byEmail = identifier.includes('@');
  const { rows } = await query(
    `SELECT ${PROFILE_COLUMNS}, password_hash FROM users WHERE ${byEmail ? 'email' : 'username'} = $1`,
    [identifier]
  );
  const user = rows[0];
  const ok = await verifyPassword(password, user?.password_hash);
  // Tài khoản không tồn tại / đã xóa / sai mật khẩu: cùng một thông báo
  if (!user || !ok || user.status === 'deleted') throw errors.invalidCredentials();
  if (user.status === 'banned') throw errors.banned();

  return withTransaction(async (db) => {
    let current = user;
    if (user.status === 'deactivated') {
      // Đăng nhập lại => kích hoạt lại tài khoản
      const res = await db.query(
        `UPDATE users SET status = 'active', deactivated_at = NULL WHERE id = $1 RETURNING ${PROFILE_COLUMNS}`,
        [user.id]
      );
      current = res.rows[0];
    }
    const { sessionId, refreshToken } = await createSession(db, { userId: user.id, ...meta });

    if (user.role === 'super_admin') {
      await db.query(
        `INSERT INTO admin_audit_logs (actor_id, action, metadata, ip_address)
         VALUES ($1, 'auth.super_admin_login', $2, $3)`,
        [user.id, JSON.stringify({ userAgent: meta.userAgent ?? null }), meta.ip]
      );
      queueEmail({
        to: user.email,
        template: 'super_admin_login_alert',
        subject: '[S-Call] Cảnh báo: Super Admin vừa đăng nhập',
        body:
          `Tài khoản Super Admin "${user.username}" vừa đăng nhập vào S-Call.\n` +
          `Thời gian: ${formatVnTime()}\nĐịa chỉ IP: ${meta.ip ?? 'không xác định'}\n` +
          `Trình duyệt: ${meta.userAgent ?? 'không xác định'}\n` +
          'Nếu không phải bạn, hãy đổi mật khẩu và kiểm tra hệ thống ngay.',
        payload: { ip: meta.ip, userAgent: meta.userAgent },
      }).catch((err) => console.error('[auth] không ghi được email cảnh báo:', err.message));
    }

    return {
      tokens: buildTokens({ userId: user.id, role: current.role, sessionId, refreshToken }),
      user: userProfile(current),
    };
  });
}

// ---------------------------------------------------------------------------
// Làm mới token (xoay vòng + phát hiện dùng lại refresh token)
// ---------------------------------------------------------------------------
export async function refresh(refreshToken, meta) {
  const outcome = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT s.id, s.user_id, s.revoked_at, s.replaced_by, s.expires_at <= now() AS expired,
              (s.revoked_at > now() - make_interval(secs => $2) AND s.replaced_by IS NOT NULL) AS in_grace,
              u.role, u.status
         FROM user_sessions s JOIN users u ON u.id = s.user_id
        WHERE s.refresh_token_hash = $1
        FOR UPDATE OF s`,
      [sha256(refreshToken), REFRESH_REUSE_GRACE_SECONDS]
    );
    const s = rows[0];
    if (!s) return { error: errors.unauthorized('Phiên đăng nhập không hợp lệ') };

    if (s.revoked_at && !s.in_grace) {
      // Refresh token đã bị thu hồi lại được gửi lên => nghi bị đánh cắp: thu hồi MỌI session của user
      if (s.replaced_by) await revokeSessions(s.user_id, { db });
      return { error: errors.unauthorized('Phiên đăng nhập đã hết hiệu lực'), revokeUser: s.replaced_by ? s.user_id : null };
    }
    if (s.expired) return { error: errors.unauthorized('Phiên đăng nhập đã hết hạn') };
    if (s.status === 'banned') return { error: errors.banned() };
    if (s.status !== 'active') return { error: errors.unauthorized() };

    const next = await createSession(db, { userId: s.user_id, ...meta });
    await db.query(
      `UPDATE user_sessions SET revoked_at = coalesce(revoked_at, now()), replaced_by = $2, last_used_at = now()
        WHERE id = $1`,
      [s.id, next.sessionId]
    );
    return {
      oldSessionId: s.id,
      newSessionId: next.sessionId,
      tokens: buildTokens({ userId: s.user_id, role: s.role, sessionId: next.sessionId, refreshToken: next.refreshToken }),
    };
  });

  if (outcome.revokeUser) hub.terminateUser(outcome.revokeUser, 'session_revoked');
  if (outcome.error) throw outcome.error;
  hub.rebindSession(outcome.oldSessionId, outcome.newSessionId);
  return outcome.tokens;
}

// ---------------------------------------------------------------------------
// Đăng xuất
// ---------------------------------------------------------------------------
/**
 * `auth` có thể null (access token đã hết hạn): khi đó vẫn đăng xuất được nếu gửi refresh token hợp lệ,
 * để refresh token không còn sống sau khi người dùng bấm Đăng xuất.
 */
export async function logout(auth, { refreshToken, allDevices }) {
  let userId = auth?.userId ?? null;
  let sessionId = auth?.sessionId ?? null;

  if (typeof refreshToken === 'string' && refreshToken) {
    const { rows } = await query('SELECT id, user_id FROM user_sessions WHERE refresh_token_hash = $1', [
      sha256(refreshToken),
    ]);
    const s = rows[0];
    if (s && (!auth || s.user_id === auth.userId)) {
      userId = s.user_id;
      sessionId = s.id;
    }
  }
  if (!userId) throw errors.unauthorized();

  if (allDevices === true) await revokeSessions(userId, { reason: 'logout' });
  else if (sessionId) await revokeSessions(userId, { sessionId, reason: 'logout' });
}

// ---------------------------------------------------------------------------
// Quên mật khẩu (OTP 6 chữ số qua email)
// ---------------------------------------------------------------------------
const GENERIC_FORGOT_MESSAGE = 'Nếu tài khoản tồn tại, mã OTP đã được gửi đến email.';

export async function forgotPassword(identifier, meta) {
  const normalized = identifier.replace(/^@(?=[^@]+$)/, '');
  const byEmail = normalized.includes('@');
  const { rows } = await query(
    `SELECT id, email, display_name, role, status FROM users WHERE ${byEmail ? 'email' : 'username'} = $1`,
    [normalized]
  );
  const user = rows[0];
  const eligible = user && ['active', 'deactivated'].includes(user.status) && user.role !== 'super_admin';
  if (!eligible) return { message: GENERIC_FORGOT_MESSAGE };

  // Tài khoản mẫu dùng chung khi demo: không cho khôi phục mật khẩu
  assertNotDemoAccount(user.email, 'khôi phục mật khẩu');

  // Chống spam email: trong 30 giây chỉ gửi một mã
  const recent = await query(
    `SELECT 1 FROM password_reset_otps
      WHERE user_id = $1 AND created_at > now() - make_interval(secs => $2) AND consumed_at IS NULL`,
    [user.id, OTP_RESEND_COOLDOWN_SECONDS]
  );
  if (recent.rowCount) return { message: GENERIC_FORGOT_MESSAGE };

  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const otpHash = await bcrypt.hash(otp, 8);
  await withTransaction(async (db) => {
    // Mã mới thay thế mọi mã cũ còn hiệu lực
    await db.query(
      `UPDATE password_reset_otps SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL`,
      [user.id]
    );
    await db.query(
      `INSERT INTO password_reset_otps (user_id, otp_hash, max_attempts, request_ip, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
      [user.id, otpHash, config.auth.otpMaxAttempts, meta.ip, config.auth.otpTtlMinutes]
    );
  });

  await queueEmail({
    to: user.email,
    template: 'password_reset_otp',
    subject: '[S-Call] Mã OTP đặt lại mật khẩu',
    body:
      `Xin chào ${user.display_name},\n` +
      `Mã OTP khôi phục mật khẩu của bạn là ${otp}. Mã có hiệu lực trong ${config.auth.otpTtlMinutes} phút.\n` +
      'Không chia sẻ mã này cho bất kỳ ai. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.',
    payload: config.isDev ? { otp } : {},
  });

  return { message: GENERIC_FORGOT_MESSAGE, ...(config.isDev ? { debugOtp: otp } : {}) };
}

export async function resetPassword({ email, otp, newPassword }) {
  const invalid = (attemptsRemaining) =>
    new AppError(400, 'INVALID_OTP', 'Mã OTP không đúng hoặc đã hết hạn', {
      details:
        attemptsRemaining === undefined ? undefined : [{ field: 'attemptsRemaining', message: String(attemptsRemaining) }],
    });

  const { rows: users } = await query(`SELECT id, email, role, status FROM users WHERE email = $1`, [email]);
  const user = users[0];
  if (!user || !['active', 'deactivated'].includes(user.status) || user.role === 'super_admin') throw invalid();
  assertNotDemoAccount(user.email, 'đặt lại mật khẩu');

  const result = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT id, otp_hash, attempts, max_attempts FROM password_reset_otps
        WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > now() AND attempts < max_attempts
        ORDER BY created_at DESC LIMIT 1
        FOR UPDATE`,
      [user.id]
    );
    const record = rows[0];
    if (!record) return { error: invalid() };

    if (!(await bcrypt.compare(otp, record.otp_hash))) {
      const attempts = record.attempts + 1;
      await db.query(`UPDATE password_reset_otps SET attempts = $2 WHERE id = $1`, [record.id, attempts]);
      return { error: invalid(record.max_attempts - attempts) };
    }

    await db.query(`UPDATE password_reset_otps SET consumed_at = now() WHERE id = $1`, [record.id]);
    await db.query(`UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1`, [
      user.id,
      await hashPassword(newPassword),
    ]);
    await revokeSessions(user.id, { db });
    return {};
  });
  if (result.error) throw result.error;
  hub.terminateUser(user.id, 'password_changed');
}
