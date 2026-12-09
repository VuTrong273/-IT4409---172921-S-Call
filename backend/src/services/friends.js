import { query, withTransaction } from '../db.js';
import { AppError, errors, isUniqueViolation } from '../lib/errors.js';
import { escapeLike, pageResult } from '../lib/http.js';
import { iso, presenceColumns, userColumns, userPresence, userSummary } from '../lib/serializers.js';
import { hub } from '../realtime/hub.js';
import { conversationBrief, DIRECT_KEY_SQL, ensureDirectConversation } from './conversations.js';

// Kết bạn: danh sách bạn, lời mời (gửi / hủy / chấp nhận / từ chối), hủy kết bạn.
// Sự kiện realtime (asyncapi): friend.request.received, friend.request.accepted, friend.removed, conversation.created.

const blockedError = () => errors.forbidden('Không thể kết bạn vì một trong hai người đã chặn người kia', 'USER_BLOCKED');
const invalidState = (message) => new AppError(409, 'INVALID_STATE', message);

// ---------------------------------------------------------------------------
// Bạn bè
// ---------------------------------------------------------------------------
const FRIEND_SELECT = `
  SELECT ${presenceColumns('u')}, vf.created_at AS friends_since, c.id AS conversation_id
    FROM v_user_friends vf
    JOIN users u ON u.id = vf.friend_id
    LEFT JOIN conversations c ON c.direct_key = ${DIRECT_KEY_SQL('vf.user_id', 'vf.friend_id')}
   WHERE vf.user_id = $1 AND u.status <> 'deleted'`;

export function friendItem(row) {
  return {
    ...userPresence(row),
    friendsSince: iso(row.friends_since),
    conversationId: row.conversation_id ?? null,
  };
}

export async function listFriends(userId, q, pagination) {
  const params = [userId];
  let filter = '';
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    filter = ` AND (u.display_name ILIKE $2 ESCAPE '\\' OR u.username::text ILIKE $2 ESCAPE '\\')`;
  }
  const [list, count] = await Promise.all([
    query(
      `${FRIEND_SELECT}${filter} ORDER BY lower(u.display_name), u.username
       LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    ),
    query(
      `SELECT count(*) AS total FROM v_user_friends vf JOIN users u ON u.id = vf.friend_id
        WHERE vf.user_id = $1 AND u.status <> 'deleted'${filter}`,
      params
    ),
  ]);
  return pageResult(list.rows.map(friendItem), pagination, count.rows[0].total);
}

export async function getFriend(userId, friendId, db = { query }) {
  const { rows } = await db.query(`${FRIEND_SELECT} AND u.id = $2`, [userId, friendId]);
  return rows[0] ? friendItem(rows[0]) : null;
}

/** Xóa quan hệ bạn bè (trong transaction `db`). Trả về true nếu có xóa. */
export async function deleteFriendship(db, a, b) {
  const { rowCount } = await db.query(
    `DELETE FROM friendships WHERE user_low_id = LEAST($1::uuid, $2::uuid) AND user_high_id = GREATEST($1::uuid, $2::uuid)`,
    [a, b]
  );
  return rowCount > 0;
}

/** Báo cho cả hai phía (mọi tab) rằng quan hệ bạn bè đã bị hủy. */
export function notifyFriendRemoved(a, b) {
  hub.sendToUser(a, 'friend.removed', { userId: b });
  hub.sendToUser(b, 'friend.removed', { userId: a });
}

export async function removeFriend(userId, friendId) {
  const removed = await deleteFriendship({ query }, userId, friendId);
  if (!removed) throw errors.notFound('Hai bạn chưa là bạn bè');
  notifyFriendRemoved(userId, friendId);
}

// ---------------------------------------------------------------------------
// Lời mời kết bạn
// ---------------------------------------------------------------------------
const REQUEST_SELECT = `
  SELECT fr.id, fr.sender_id, fr.receiver_id, fr.status, fr.created_at, fr.responded_at,
         ${userColumns('s', 'sender_')}, ${userColumns('r', 'receiver_')}
    FROM friend_requests fr
    JOIN users s ON s.id = fr.sender_id
    JOIN users r ON r.id = fr.receiver_id`;

export function friendRequest(row) {
  return {
    id: row.id,
    sender: userSummary(row, 'sender_'),
    receiver: userSummary(row, 'receiver_'),
    status: row.status,
    createdAt: iso(row.created_at),
    respondedAt: iso(row.responded_at),
  };
}

export async function listRequests(userId, direction, pagination) {
  // incoming: người gửi phải còn active; outgoing: người nhận phải còn active
  const where =
    direction === 'outgoing'
      ? `fr.sender_id = $1 AND fr.status = 'pending' AND r.status = 'active'`
      : `fr.receiver_id = $1 AND fr.status = 'pending' AND s.status = 'active'`;
  const [list, count] = await Promise.all([
    query(
      `${REQUEST_SELECT} WHERE ${where} ORDER BY fr.created_at DESC
       LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      [userId]
    ),
    query(
      `SELECT count(*) AS total FROM friend_requests fr
         JOIN users s ON s.id = fr.sender_id JOIN users r ON r.id = fr.receiver_id WHERE ${where}`,
      [userId]
    ),
  ]);
  return pageResult(list.rows.map(friendRequest), pagination, count.rows[0].total);
}

async function loadRequest(db, requestId, { lock = false } = {}) {
  const { rows } = await db.query(`${REQUEST_SELECT} WHERE fr.id = $1${lock ? ' FOR UPDATE OF fr' : ''}`, [requestId]);
  return rows[0] ?? null;
}

async function isBlockedEitherWay(db, a, b) {
  const { rows } = await db.query(
    `SELECT 1 FROM user_blocks
      WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1`,
    [a, b]
  );
  return rows.length > 0;
}

export async function sendRequest(userId, receiverId) {
  if (receiverId === userId) throw errors.validation([{ field: 'receiverId', message: 'Không thể tự kết bạn với chính mình' }]);

  const row = await withTransaction(async (db) => {
    const { rows: target } = await db.query(`SELECT id FROM users WHERE id = $1 AND role = 'user' AND status = 'active'`, [
      receiverId,
    ]);
    if (!target[0]) throw errors.notFound('Không tìm thấy người dùng');
    if (await isBlockedEitherWay(db, userId, receiverId)) throw blockedError();

    const { rows: friendship } = await db.query(
      `SELECT 1 FROM friendships WHERE user_low_id = LEAST($1::uuid, $2::uuid) AND user_high_id = GREATEST($1::uuid, $2::uuid)`,
      [userId, receiverId]
    );
    if (friendship[0]) throw errors.conflict('ALREADY_FRIENDS', 'Hai bạn đã là bạn bè');

    let inserted;
    try {
      inserted = await db.query(`INSERT INTO friend_requests (sender_id, receiver_id) VALUES ($1, $2) RETURNING id`, [
        userId,
        receiverId,
      ]);
    } catch (err) {
      if (isUniqueViolation(err)) throw errors.conflict('REQUEST_ALREADY_EXISTS', 'Đã có lời mời kết bạn đang chờ giữa hai người');
      throw err;
    }
    return loadRequest(db, inserted.rows[0].id);
  });

  const request = friendRequest(row);
  hub.sendToUser(receiverId, 'friend.request.received', { request });
  return request;
}

/** Lời mời phải liên quan tới người dùng (nếu không: 404) và người dùng phải đúng vai trò `as` (nếu không: 403). */
function assertParty(row, userId, as) {
  if (!row || (row.sender_id !== userId && row.receiver_id !== userId)) throw errors.notFound('Không tìm thấy lời mời kết bạn');
  const expected = as === 'sender' ? row.sender_id : row.receiver_id;
  if (expected !== userId) {
    throw errors.forbidden(as === 'sender' ? 'Chỉ người gửi mới hủy được lời mời' : 'Chỉ người nhận mới trả lời được lời mời');
  }
  if (row.status !== 'pending') throw invalidState('Lời mời kết bạn không còn ở trạng thái chờ');
}

async function respond(requestId, userId, as, status) {
  await withTransaction(async (db) => {
    const row = await loadRequest(db, requestId, { lock: true });
    assertParty(row, userId, as);
    await db.query(`UPDATE friend_requests SET status = $2, responded_at = now() WHERE id = $1`, [requestId, status]);
  });
}

/** Người gửi hủy lời mời. Người nhận không được thông báo (asyncapi không có sự kiện này). */
export const cancelRequest = (requestId, userId) => respond(requestId, userId, 'sender', 'canceled');

/** Người nhận từ chối. Người gửi KHÔNG được thông báo (openapi). */
export const rejectRequest = (requestId, userId) => respond(requestId, userId, 'receiver', 'rejected');

export async function acceptRequest(requestId, userId) {
  const { senderId, conversation } = await withTransaction(async (db) => {
    const row = await loadRequest(db, requestId, { lock: true });
    assertParty(row, userId, 'receiver');
    const senderId = row.sender_id;

    const { rows: sender } = await db.query(`SELECT 1 FROM users WHERE id = $1 AND status = 'active'`, [senderId]);
    if (!sender[0]) throw errors.notFound('Người gửi lời mời không còn hoạt động');
    if (await isBlockedEitherWay(db, userId, senderId)) throw blockedError();

    await db.query(`UPDATE friend_requests SET status = 'accepted', responded_at = now() WHERE id = $1`, [requestId]);
    await db.query(
      `INSERT INTO friendships (user_low_id, user_high_id)
       VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
       ON CONFLICT DO NOTHING`,
      [userId, senderId]
    );
    const conversation = await ensureDirectConversation(db, senderId, userId, userId);
    return { senderId, conversation };
  });

  const [friend, meAsFriend] = await Promise.all([getFriend(userId, senderId), getFriend(senderId, userId)]);

  // Người gửi: lời mời được chấp nhận (friend = UserPresence của người chấp nhận)
  const { friendsSince, conversationId, ...mePresence } = meAsFriend;
  hub.sendToUser(senderId, 'friend.request.accepted', { requestId, friend: mePresence, conversationId: conversation.id });

  if (conversation.created) {
    const [forSender, forMe] = await Promise.all([
      conversationBrief(conversation.id, senderId),
      conversationBrief(conversation.id, userId),
    ]);
    hub.sendToUser(senderId, 'conversation.created', { conversation: forSender });
    hub.sendToUser(userId, 'conversation.created', { conversation: forMe });
  }

  return { friend, conversationId: conversation.id };
}
