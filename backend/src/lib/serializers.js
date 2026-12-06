import { avatarUrl } from '../storage.js';

// Chuyển dòng CSDL (snake_case) sang schema của openapi.yaml (camelCase).
// Các hàm nhận một "tiền tố" tùy chọn để đọc cột đã đổi tên trong câu JOIN, ví dụ `sender_display_name`.

const iso = (value) => (value ? new Date(value).toISOString() : null);
export { iso };

/** Cột cần SELECT cho UserSummary, kèm bí danh: userColumns('u', 'sender_') -> "u.id AS sender_id, ..." */
export function userColumns(alias = 'u', prefix = '') {
  return ['id', 'username', 'display_name', 'avatar_object_key']
    .map((c) => `${alias}.${c} AS ${prefix}${c}`)
    .join(', ');
}

export function userSummary(row, prefix = '') {
  if (!row || !row[`${prefix}id`]) return null;
  return {
    id: row[`${prefix}id`],
    username: row[`${prefix}username`],
    displayName: row[`${prefix}display_name`],
    avatarUrl: avatarUrl(row[`${prefix}avatar_object_key`]),
  };
}

export function userProfile(row) {
  return {
    ...userSummary(row),
    email: row.email,
    bio: row.bio ?? null,
    role: row.role,
    status: row.status,
    createdAt: iso(row.created_at),
  };
}

/** Cột đầy đủ của bảng users dùng cho hồ sơ cá nhân. */
export const PROFILE_COLUMNS =
  'id, email, username, display_name, bio, avatar_object_key, role, status, created_at';
