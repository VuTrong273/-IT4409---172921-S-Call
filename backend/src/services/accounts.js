import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { errors } from '../lib/errors.js';

// Tiện ích chung về tài khoản (mật khẩu, tài khoản mẫu).

export const hashPassword = (plain) => bcrypt.hash(plain, config.auth.bcryptCost);

// Hash giả để so sánh khi không tìm thấy tài khoản: thời gian phản hồi giống nhau, không lộ tài khoản tồn tại.
const DUMMY_HASH = bcrypt.hashSync('scall-dummy-password-0', config.auth.bcryptCost);

export async function verifyPassword(plain, hash) {
  if (typeof plain !== 'string' || plain.length === 0 || plain.length > 256) {
    await bcrypt.compare('x', DUMMY_HASH);
    return false;
  }
  return bcrypt.compare(plain, hash ?? DUMMY_HASH);
}

/** Tài khoản mẫu của Seed Data (email thuộc DEMO_ACCOUNT_EMAIL_DOMAIN, mặc định scall.local). */
export function isDemoAccount(email) {
  const domain = config.demoEmailDomain;
  return Boolean(domain && typeof email === 'string' && email.toLowerCase().endsWith(`@${domain}`));
}

export function assertNotDemoAccount(email, action = 'thao tác này') {
  if (isDemoAccount(email)) {
    throw errors.forbidden(
      `Tài khoản mẫu dùng chung khi demo không hỗ trợ ${action}. Vui lòng tự đăng ký tài khoản riêng để thử tính năng.`
    );
  }
}
