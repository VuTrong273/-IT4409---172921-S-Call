import { errors } from './errors.js';

// Quy tắc khớp openapi.yaml (components/schemas) và ràng buộc CHECK trong 000_RelationshipTable.sql.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const USERNAME_RE = /^[A-Za-z0-9_.]{3,30}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const OTP_RE = /^\d{6}$/;
export const PIN_RE = /^\d{4}$/;
export const PHONE_RE = /^\+?[0-9]{8,15}$/;
export const GENDERS = ['male', 'female', 'other'];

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

    /** Trường tùy chọn: undefined = không đổi, null hoặc '' = xóa. */
    optional(value, read) {
      if (value === undefined) return undefined;
      if (value === null || value === '') return null;
      return read(value);
    },

    gender(value, field = 'gender') {
      return this.optional(value, (v) => (GENDERS.includes(v) ? v : fail(field, 'Giới tính phải là male, female hoặc other')));
    },

    /** Ngày sinh YYYY-MM-DD, từ 1900-01-01 tới hôm nay (theo múi giờ sớm nhất UTC+14). */
    dateOfBirth(value, field = 'dateOfBirth') {
      return this.optional(value, (v) => {
        const date = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
        if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== v) {
          return fail(field, 'Ngày sinh phải có dạng YYYY-MM-DD');
        }
        const latest = new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10);
        if (v < '1900-01-01' || v > latest) return fail(field, 'Ngày sinh phải từ 01/01/1900 tới hôm nay');
        return v;
      });
    },

    /** Số điện thoại 8–15 chữ số, có thể bắt đầu bằng +; bỏ qua dấu cách, chấm, gạch ngang, ngoặc. */
    phoneNumber(value, field = 'phoneNumber') {
      return this.optional(value, (v) => {
        const phone = typeof v === 'string' ? v.replace(/[\s.()-]/g, '') : '';
        if (phone === '') return null;
        return PHONE_RE.test(phone) ? phone : fail(field, 'Số điện thoại cần 8–15 chữ số, có thể bắt đầu bằng +');
      });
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
