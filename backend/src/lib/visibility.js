/**
 * Điều kiện SQL "người xem thấy tin nhắn `alias`": gửi sau lúc tham gia, sau mốc xóa lịch sử,
 * và chưa bị người xem xóa ở phía mình (hidden_messages).
 * `joined`, `cleared`, `user` là biểu thức SQL (tham số `$n` hoặc cột, ví dụ `me.joined_at`).
 * Dùng chung cho lịch sử, tìm kiếm, danh sách ghim, tin cuối và số tin chưa đọc của hội thoại.
 */
export const visibleTo = (alias, { joined, cleared, user }) => `${alias}.created_at >= ${joined}
  AND ${alias}.id > coalesce(${cleared}, 0)
  AND NOT EXISTS (SELECT 1 FROM hidden_messages hm WHERE hm.user_id = ${user} AND hm.message_id = ${alias}.id)`;
