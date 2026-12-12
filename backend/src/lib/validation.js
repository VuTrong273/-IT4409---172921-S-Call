import { errors } from './errors.js';

// Quy tắc khớp openapi.yaml (components/schemas) và ràng buộc CHECK trong 000_RelationshipTable.sql.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const USERNAME_RE = /^[A-Za-z0-9_.]{3,30}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const OTP_RE = /^\d{6}$/;
export const PIN_RE = /^\d{4}$/;

export const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

/** Gom lỗi từng trường rồi ném một lần `400 VALIDATION_ERROR` kèm `details`. */
export function createValidator() {
  const details = [];
  const fail = (field, message) => {
    details.push({ field, message });
    return undefined;
  };

  return {
    fail,
    done() {
      if (details.length) throw errors.validation(details);
    },

    /** Chuỗi bắt buộc / tùy chọn; trả về giá trị đã trim (hoặc undefined nếu lỗi / không có). */
    string(value, field, { required = true, min = 0, max = Infinity, trim = true, label = field } = {}) {
      if (value === undefined || value === null) return required ? fail(field, `Vui lòng nhập ${label}`) : undefined;
      if (typeof value !== 'string') return fail(field, `${label} phải là chuỗi ký tự`);
      const result = trim ? value.trim() : value;
      if (required && result.length === 0) return fail(field, `Vui lòng nhập ${label}`);
      const length = Array.from(result).length;
      if (length < min) return fail(field, `${label} cần tối thiểu ${min} ký tự`);
      if (length > max) return fail(field, `${label} tối đa ${max} ký tự`);
      return result;
    },

    email(value, field = 'email') {
      const email = this.string(value, field, { max: 254, label: 'email' });
      if (email === undefined) return undefined;
      if (!EMAIL_RE.test(email)) return fail(field, 'Email không đúng định dạng');
      return email.toLowerCase();
    },

    username(value, field = 'username') {
      const username = this.string(value, field, { label: 'tên đăng nhập' });
      if (username === undefined) return undefined;
      if (!USERNAME_RE.test(username)) {
        return fail(field, 'Tên đăng nhập cần 3–30 ký tự: chữ cái, số, dấu chấm hoặc gạch dưới');
      }
      return username;
    },

    displayName(value, field = 'displayName', { required = true } = {}) {
      return this.string(value, field, { required, min: 1, max: 100, label: 'họ và tên' });
    },

    /** Mật khẩu mới: 8-72 ký tự, có chữ cái và chữ số, không quá 72 byte (giới hạn của bcrypt). */
    newPassword(value, field = 'newPassword') {
      if (typeof value !== 'string' || value.length === 0) return fail(field, 'Vui lòng nhập mật khẩu');
      if (value.length < 8 || value.length > 72 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
        return fail(field, 'Mật khẩu cần 8–72 ký tự, gồm ít nhất một chữ cái và một chữ số');
      }
      if (Buffer.byteLength(value, 'utf8') > 72) return fail(field, 'Mật khẩu quá dài (tối đa 72 byte)');
      return value;
    },

    /** Mật khẩu hiện tại (chỉ cần có, không kiểm tra độ mạnh). */
    password(value, field = 'password') {
      if (typeof value !== 'string' || value.length === 0) return fail(field, 'Vui lòng nhập mật khẩu');
      if (value.length > 256) return fail(field, 'Mật khẩu không hợp lệ');
      return value;
    },
  };
}

/** Body phải là object JSON (không phải mảng). */
export function requireObjectBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw errors.validation([], 'Dữ liệu gửi lên phải là một đối tượng JSON');
  }
  return body;
}
