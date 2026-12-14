import { isOnline } from '../services/presence.js';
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

/** Cột cho UserPresence (thêm status, last_seen_at). */
export function presenceColumns(alias = 'u', prefix = '') {
  return `${userColumns(alias, prefix)}, ${alias}.status AS ${prefix}status, ${alias}.last_seen_at AS ${prefix}last_seen_at`;
}

/** UserPresence: isOnline lấy từ sổ kết nối WebSocket; lastSeenAt chỉ có khi offline. */
export function userPresence(row, prefix = '') {
  const summary = userSummary(row, prefix);
  if (!summary) return null;
  const online = row[`${prefix}status`] === 'active' && isOnline(summary.id);
  return { ...summary, isOnline: online, lastSeenAt: online ? null : iso(row[`${prefix}last_seen_at`]) };
}

/** Cột `date` của PostgreSQL được đọc thành chuỗi YYYY-MM-DD (xem db.js), giữ nguyên để không lệch múi giờ. */
export function personalFields(row) {
  return { gender: row.gender ?? null, dateOfBirth: row.date_of_birth ?? null };
}

export function userProfile(row) {
  return {
    ...userSummary(row),
    email: row.email,
    bio: row.bio ?? null,
    ...personalFields(row),
    phoneNumber: row.phone_number ?? null,
    role: row.role,
    status: row.status,
    createdAt: iso(row.created_at),
  };
}

/** Cột đầy đủ của bảng users dùng cho hồ sơ cá nhân. */
export const PROFILE_COLUMNS =
  'id, email, username, display_name, bio, gender, date_of_birth, phone_number, avatar_object_key, role, status, created_at';
