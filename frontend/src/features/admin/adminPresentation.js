import { getLanguage } from '../../app/useLanguage.js';

export const tr = (vi, en) => getLanguage() === 'en' ? en : vi;
export const adminLocale = () => tr('vi-VN', 'en-US');
export const roleName = (role) => ({ user: tr('Người dùng', 'User'), admin: 'Admin', super_admin: 'Super Admin' })[role] ?? role;
export const statusName = (status, short = false) => ({
  active: short ? tr('Hoạt động', 'Active') : tr('Tài khoản hoạt động', 'Active account'),
  deactivated: tr('Vô hiệu hóa', 'Deactivated'),
  banned: tr('Đã khóa', 'Banned'),
  deleted: tr('Đã xóa', 'Deleted'),
})[status] ?? status;

export function auditActions() {
  return {
    'user.ban': tr('Khóa người dùng', 'Ban user'),
    'user.unban': tr('Mở khóa người dùng', 'Unban user'),
    'user.delete': tr('Xóa người dùng', 'Delete user'),
    'admin.create': tr('Tạo Admin', 'Create admin'),
    'admin.delete': tr('Xóa Admin', 'Delete admin'),
    'admin.password_reset': tr('Đổi mật khẩu Admin', 'Reset admin password'),
    'auth.super_admin_login': tr('Super Admin đăng nhập', 'Super Admin sign-in'),
  };
}

export function formatDate(value, withTime = false) {
  if (!value) return '—';
  const options = withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' };
  return new Date(value).toLocaleString(adminLocale(), options);
}

export function formatStorageSize(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.max(0, units.findLastIndex((_, power) => bytes >= 1024 ** power));
  const amount = bytes / 1024 ** index;
  const value = new Intl.NumberFormat(adminLocale(), { maximumFractionDigits: index > 0 && amount < 10 ? 1 : 0 }).format(amount);
  return `${value} ${units[index]}`;
}

export function requestError(error) {
  if (error?.status === 404 || error instanceof TypeError) return tr('Chưa thể kết nối API quản trị. Vui lòng thử lại.', 'The admin API is unavailable. Try again.');
  if (error?.status === 403) return tr('Bạn không có quyền thực hiện thao tác này.', 'You do not have permission for this action.');
  return error?.message || tr('Có lỗi xảy ra. Vui lòng thử lại.', 'Something went wrong. Try again.');
}
