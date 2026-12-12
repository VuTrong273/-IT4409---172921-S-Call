import { query, withTransaction } from '../db.js';
import { errors } from '../lib/errors.js';
import { pageResult } from '../lib/http.js';
import { iso, userColumns, userSummary } from '../lib/serializers.js';
import { endCallsBetween } from './calls.js';
import { deleteFriendship, notifyFriendRemoved } from './friends.js';

// Chặn người dùng (openapi: PUT/DELETE /blocks/{userId}, GET /blocks).
//   Khi chặn (cùng một transaction): hủy kết bạn, hủy mọi lời mời đang chờ giữa hai người.
//   Bỏ chặn KHÔNG khôi phục quan hệ bạn bè.

export async function listBlocks(userId, pagination) {
  const [list, count] = await Promise.all([
    query(
      `SELECT ${userColumns('u')}, b.created_at AS blocked_at
         FROM user_blocks b JOIN users u ON u.id = b.blocked_id
        WHERE b.blocker_id = $1 AND u.status <> 'deleted'
        ORDER BY b.created_at DESC
        LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      [userId]
    ),
    query(
      `SELECT count(*) AS total FROM user_blocks b JOIN users u ON u.id = b.blocked_id
        WHERE b.blocker_id = $1 AND u.status <> 'deleted'`,
      [userId]
    ),
  ]);
  const items = list.rows.map((row) => ({ user: userSummary(row), blockedAt: iso(row.blocked_at) }));
  return pageResult(items, pagination, count.rows[0].total);
}

/** Idempotent: chặn lại người đã chặn vẫn trả 204. */
export async function blockUser(userId, targetId) {
  if (targetId === userId) throw errors.validation([{ field: 'userId', message: 'Không thể tự chặn chính mình' }]);

  const unfriended = await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT 1 FROM users WHERE id = $1 AND role = 'user' AND status <> 'deleted'`, [targetId]);
    if (!rows[0]) throw errors.notFound('Không tìm thấy người dùng');

    await db.query(`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
      userId,
      targetId,
    ]);
    const removed = await deleteFriendship(db, userId, targetId);
    await db.query(
      `UPDATE friend_requests SET status = 'canceled', responded_at = now()
        WHERE status = 'pending'
          AND ((sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1))`,
      [userId, targetId]
    );
    return removed;
  });

  if (unfriended) notifyFriendRemoved(userId, targetId);
  await endCallsBetween(userId, targetId, userId); // đang gọi nhau -> kết thúc với endReason = blocked
}

export async function unblockUser(userId, targetId) {
  await query(`DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`, [userId, targetId]);
}
