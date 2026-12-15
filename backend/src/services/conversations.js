import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { errors } from '../lib/errors.js';
import { escapeLike, pageResult } from '../lib/http.js';
import { iso, presenceColumns, userColumns, userPresence, userSummary } from '../lib/serializers.js';
import { verifyUnlockToken } from '../lib/tokens.js';
import { hub } from '../realtime/hub.js';
import { avatarUrl } from '../storage.js';
import { visibleTo } from '../lib/visibility.js';
import { deliverNewMessage, forViewer, loadMessagesByIds } from './messages.js';
import { putAvatarObject, removeObjectQuietly } from './users.js';

// Hội thoại 1-1 và nhóm.
//   - Chỉ thành viên hiện tại (left_at IS NULL) xem được hội thoại; người ngoài nhận 404 (không lộ sự tồn tại).
//   - Thành viên chỉ thấy tin nhắn có created_at >= joined_at, sau mốc xóa lịch sử và chưa xóa ở phía mình
//     (áp dụng cho lastMessage và unreadCount).
//   - Hội thoại người xem đã đặt PIN: isLocked = true, lastMessage = null (trừ khi có unlock token hợp lệ).
//   - Ghim / lưu trữ / tắt thông báo là cài đặt riêng của từng người (conversation_members).
// Sự kiện realtime (asyncapi): conversation.created, conversation.updated, conversation.member.added/removed,
// conversation.preferences.updated (chỉ gửi cho chính người dùng).

export const MAX_GROUP_MEMBERS = 100;
const AVATAR_BUCKET = config.minio.bucketAvatars;

/** SQL tạo direct_key '<uuid nhỏ>:<uuid lớn>' (giống Seed Data). */
export const DIRECT_KEY_SQL = (a, b) => `LEAST(${a}::uuid, ${b}::uuid)::text || ':' || GREATEST(${a}::uuid, ${b}::uuid)::text`;

const notFound = () => errors.notFound('Không tìm thấy cuộc trò chuyện');
const groupOnly = () => errors.validation([], 'Thao tác này chỉ áp dụng cho nhóm chat');
const adminOnly = () => errors.forbidden('Chỉ Trưởng nhóm mới thực hiện được thao tác này');

// ---------------------------------------------------------------------------
// Thành viên & quyền
// ---------------------------------------------------------------------------

/** Dòng thành viên hiện tại (kèm type và quyền gửi tin của hội thoại); không phải thành viên -> 404. */
export async function loadMembership(conversationId, userId, db = { query }, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT m.*, c.type, c.members_can_send_messages
       FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = $1 AND m.user_id = $2 AND m.left_at IS NULL${lock ? ' FOR UPDATE OF m' : ''}`,
    [conversationId, userId]
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

/** Hội thoại không có PIN của người xem, hoặc unlock token hợp lệ. */
export function isUnlocked(member, token) {
  if (!member.pin_hash) return true;
  return Boolean(
    verifyUnlockToken(token, { userId: member.user_id, conversationId: member.conversation_id, pinSetAt: member.pin_set_at })
  );
}

export async function activeMemberIds(conversationId, db = { query }) {
  const { rows } = await db.query(
    `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
    [conversationId]
  );
  return rows.map((r) => r.user_id);
}

async function areFriends(db, userId, otherIds) {
  const { rows } = await db.query(
    `SELECT vf.friend_id FROM v_user_friends vf JOIN users u ON u.id = vf.friend_id
      WHERE vf.user_id = $1 AND vf.friend_id = ANY($2::uuid[]) AND u.status = 'active' AND u.role = 'user'`,
    [userId, otherIds]
  );
  return new Set(rows.map((r) => r.friend_id));
}

// ---------------------------------------------------------------------------
// Đọc hội thoại (schema Conversation)
// ---------------------------------------------------------------------------
// Cột quyền nhóm (alias c) và cài đặt riêng của người xem (alias me).
const PERMISSION_COLUMNS = 'c.members_can_edit_info, c.members_can_pin_messages, c.members_can_send_messages';
const PREFERENCE_COLUMNS = `me.pinned_at, me.archived_at, me.cleared_message_id,
         me.muted_until > now() AS muted,
         CASE WHEN me.muted_until > now() AND me.muted_until <> 'infinity' THEN me.muted_until END AS muted_until_at`;

// $1 = người xem. Các điều kiện thêm nối vào sau WHERE.
const CONVERSATION_SELECT = `
  SELECT c.id, c.type, c.name, c.avatar_object_key AS conv_avatar, c.created_at, ${PERMISSION_COLUMNS},
         me.role AS my_role, me.joined_at, me.user_id, me.conversation_id, me.pin_hash, me.pin_set_at,
         ${PREFERENCE_COLUMNS},
         (SELECT count(*) FROM conversation_members x WHERE x.conversation_id = c.id AND x.left_at IS NULL) AS member_count,
         (SELECT count(*) FROM messages um
           WHERE um.conversation_id = c.id
             AND um.id > coalesce(me.last_read_message_id, 0)
             AND um.sender_id IS DISTINCT FROM me.user_id
             AND ${visibleTo('um', { joined: 'me.joined_at', cleared: 'me.cleared_message_id', user: 'me.user_id' })}
         ) AS unread_count,
         lm.id AS last_message_id, lm.created_at AS last_message_at,
         ${presenceColumns('p', 'peer_')}
    FROM conversation_members me
    JOIN conversations c ON c.id = me.conversation_id
    LEFT JOIN conversation_members pm ON c.type = 'direct' AND pm.conversation_id = c.id AND pm.user_id <> me.user_id
    LEFT JOIN users p ON p.id = pm.user_id
    LEFT JOIN LATERAL (
      SELECT lmm.id, lmm.created_at FROM messages lmm
       WHERE lmm.conversation_id = c.id
         AND ${visibleTo('lmm', { joined: 'me.joined_at', cleared: 'me.cleared_message_id', user: 'me.user_id' })}
       ORDER BY lmm.id DESC LIMIT 1
    ) lm ON true
   WHERE me.user_id = $1 AND me.left_at IS NULL`;

/** Quyền của thành viên thường trong nhóm (schema GroupPermissions); hội thoại 1-1: null. */
function memberPermissions(row) {
  if (row.type !== 'group') return null;
  return {
    editProfile: row.members_can_edit_info,
    pinMessages: row.members_can_pin_messages,
    sendMessages: row.members_can_send_messages,
  };
}

/** Cài đặt riêng của người xem (schema ConversationPreferences). */
function preferences(row) {
  return {
    pinned: Boolean(row.pinned_at),
    archived: Boolean(row.archived_at),
    muted: Boolean(row.muted),
    mutedUntil: iso(row.muted_until_at),
    clearedThroughMessageId: row.cleared_message_id ?? null,
  };
}

/** rows -> Conversation[]; `unlockTokens`: Map conversationId -> token (để trả lastMessage cho hội thoại có PIN). */
async function toConversations(rows, { unlockTokens } = {}) {
  const visible = rows.filter((r) => isUnlocked(r, unlockTokens?.get(r.id)));
  const messages = await loadMessagesByIds(visible.map((r) => r.last_message_id).filter(Boolean));
  const byId = new Map(messages.map((m) => [m.id, m]));
  return rows.map((r) => {
    const last = r.last_message_id && byId.get(r.last_message_id);
    return {
      id: r.id,
      type: r.type,
      name: r.name ?? null,
      // 1-1: dùng ảnh của người đối thoại để nhận diện hội thoại
      avatarUrl: r.type === 'group' ? avatarUrl(r.conv_avatar) : avatarUrl(r.peer_avatar_object_key),
      peer: r.type === 'direct' ? userPresence(r, 'peer_') : null,
      memberCount: r.member_count,
      myRole: r.my_role,
      memberPermissions: memberPermissions(r),
      isLocked: Boolean(r.pin_hash),
      unreadCount: r.unread_count,
      lastMessage: last ? forViewer(last, r.joined_at) : null,
      lastMessageAt: iso(r.last_message_at),
      ...preferences(r),
      createdAt: iso(r.created_at),
    };
  });
}

export async function listConversations(userId, { type, q }, pagination) {
  const params = [userId];
  let filter = '';
  if (type) {
    params.push(type);
    filter += ` AND c.type = $${params.length}`;
  }
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    const i = params.length;
    filter += ` AND (c.name ILIKE $${i} ESCAPE '\\' OR p.display_name ILIKE $${i} ESCAPE '\\' OR p.username::text ILIKE $${i} ESCAPE '\\')`;
  }
  const [list, count] = await Promise.all([
    query(
      `${CONVERSATION_SELECT}${filter}
       ORDER BY coalesce(lm.created_at, me.joined_at) DESC, c.id
       LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    ),
    query(
      `SELECT count(*) AS total
         FROM conversation_members me
         JOIN conversations c ON c.id = me.conversation_id
         LEFT JOIN conversation_members pm ON c.type = 'direct' AND pm.conversation_id = c.id AND pm.user_id <> me.user_id
         LEFT JOIN users p ON p.id = pm.user_id
        WHERE me.user_id = $1 AND me.left_at IS NULL${filter}`,
      params
    ),
  ]);
  return pageResult(await toConversations(list.rows), pagination, count.rows[0].total);
}

export async function getConversation(userId, conversationId, { unlockToken } = {}) {
  const { rows } = await query(`${CONVERSATION_SELECT} AND c.id = $2`, [userId, conversationId]);
  if (!rows[0]) throw notFound();
  const [conversation] = await toConversations(rows, { unlockTokens: new Map([[conversationId, unlockToken]]) });
  return conversation;
}

/** ConversationBrief (asyncapi) nhìn từ phía `viewerId`. */
export async function conversationBrief(conversationId, viewerId, db = { query }) {
  const { rows } = await db.query(
    `SELECT c.id, c.type, c.name, c.avatar_object_key AS conv_avatar, c.created_at, ${PERMISSION_COLUMNS},
            (SELECT count(*) FROM conversation_members m WHERE m.conversation_id = c.id AND m.left_at IS NULL) AS member_count,
            ${presenceColumns('p', 'peer_')}
       FROM conversations c
       LEFT JOIN conversation_members pm ON c.type = 'direct' AND pm.conversation_id = c.id AND pm.user_id <> $2
       LEFT JOIN users p ON p.id = pm.user_id
      WHERE c.id = $1`,
    [conversationId, viewerId]
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    name: row.name ?? null,
    avatarUrl: row.type === 'group' ? avatarUrl(row.conv_avatar) : avatarUrl(row.peer_avatar_object_key),
    peer: row.type === 'direct' ? userPresence(row, 'peer_') : null,
    memberCount: row.member_count,
    memberPermissions: memberPermissions(row),
    createdAt: iso(row.created_at),
  };
}

/** Gửi conversation.created cho từng người (ConversationBrief theo góc nhìn của mỗi người). */
async function notifyCreated(conversationId, userIds) {
  await Promise.all(
    [...new Set(userIds)].map(async (id) => {
      const brief = await conversationBrief(conversationId, id);
      if (brief) hub.sendToUser(id, 'conversation.created', { conversation: brief });
    })
  );
}

async function notifyUpdated(conversationId) {
  const ids = await activeMemberIds(conversationId);
  const brief = await conversationBrief(conversationId, ids[0]);
  hub.sendToUsers(ids, 'conversation.updated', { conversation: brief });
}

/** conversation.preferences.updated tới mọi kết nối của chính người dùng (đồng bộ giữa các tab / thiết bị). */
export async function notifyPreferences(userId, conversationId) {
  const { rows } = await query(
    `SELECT ${PREFERENCE_COLUMNS} FROM conversation_members me WHERE me.conversation_id = $1 AND me.user_id = $2`,
    [conversationId, userId]
  );
  if (rows[0]) hub.sendToUser(userId, 'conversation.preferences.updated', { conversationId, ...preferences(rows[0]) });
}

/**
 * PATCH /conversations/{id}/preferences: { pinned?, archived?, muted?, mutedUntil? }.
 * muted=true không kèm mutedUntil: tắt thông báo đến khi bật lại.
 */
export async function updatePreferences(userId, conversationId, { pinned, archived, muted, mutedUntil }) {
  const sets = [];
  const params = [conversationId, userId];
  if (pinned !== undefined) sets.push(`pinned_at = ${pinned ? 'coalesce(pinned_at, now())' : 'NULL'}`);
  if (archived !== undefined) sets.push(`archived_at = ${archived ? 'coalesce(archived_at, now())' : 'NULL'}`);
  if (muted !== undefined) {
    params.push(muted ? (mutedUntil ?? 'infinity') : null);
    sets.push(`muted_until = $${params.length}::timestamptz`);
  }
  const { rowCount } = await query(
    `UPDATE conversation_members SET ${sets.join(', ')} WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
    params
  );
  if (!rowCount) throw notFound();
  await notifyPreferences(userId, conversationId);
  return getConversation(userId, conversationId);
}

// ---------------------------------------------------------------------------
// Tạo hội thoại
// ---------------------------------------------------------------------------

/**
 * Lấy hoặc tạo hội thoại 1-1 giữa a và b (trong transaction `db`).
 * Trả về { id, created }. An toàn khi hai yêu cầu chạy đồng thời nhờ UNIQUE(direct_key).
 */
export async function ensureDirectConversation(db, userA, userB, createdBy = userA) {
  const inserted = await db.query(
    `INSERT INTO conversations (type, direct_key, created_by)
     VALUES ('direct', ${DIRECT_KEY_SQL('$1', '$2')}, $3)
     ON CONFLICT (direct_key) DO NOTHING
     RETURNING id`,
    [userA, userB, createdBy]
  );
  let id = inserted.rows[0]?.id;
  const created = Boolean(id);
  if (!id) {
    const { rows } = await db.query(`SELECT id FROM conversations WHERE direct_key = ${DIRECT_KEY_SQL('$1', '$2')}`, [
      userA,
      userB,
    ]);
    id = rows[0].id;
  }
  // Hội thoại 1-1 không có rời nhóm, nhưng vẫn bảo đảm đủ 2 thành viên.
  await db.query(
    `INSERT INTO conversation_members (conversation_id, user_id, role)
     VALUES ($1, $2, 'member'), ($1, $3, 'member')
     ON CONFLICT (conversation_id, user_id) DO NOTHING`,
    [id, userA, userB]
  );
  return { id, created };
}

/** POST /conversations type=direct. Trả về { status: 200|201, conversation }. */
export async function openDirect(userId, peerId) {
  if (peerId === userId) throw errors.validation([{ field: 'userId', message: 'Không thể tự trò chuyện với chính mình' }]);

  const result = await withTransaction(async (db) => {
    const { rows: peer } = await db.query(`SELECT 1 FROM users WHERE id = $1 AND role = 'user' AND status <> 'deleted'`, [
      peerId,
    ]);
    if (!peer[0]) throw errors.notFound('Không tìm thấy người dùng');

    // Đã có hội thoại (kể cả khi đã hủy kết bạn hoặc bị chặn): luôn mở lại được để xem lịch sử.
    // Chặn chỉ ngăn tương tác (gửi tin, gọi), không ngăn xem.
    const { rows: existing } = await db.query(
      `SELECT c.id FROM conversations c
         JOIN conversation_members m ON m.conversation_id = c.id AND m.user_id = $1 AND m.left_at IS NULL
        WHERE c.direct_key = ${DIRECT_KEY_SQL('$1', '$2')}`,
      [userId, peerId]
    );
    if (existing[0]) return { id: existing[0].id, created: false };

    const { rows: blocked } = await db.query(
      `SELECT 1 FROM user_blocks
        WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1`,
      [userId, peerId]
    );
    if (blocked[0]) throw errors.forbidden('Không thể trò chuyện vì một trong hai người đã chặn người kia', 'USER_BLOCKED');

    return ensureDirectConversation(db, userId, peerId, userId);
  });

  if (result.created) await notifyCreated(result.id, [userId, peerId]);
  return { status: result.created ? 201 : 200, conversation: await getConversation(userId, result.id) };
}

/** POST /conversations type=group. Người tạo là Trưởng nhóm; mọi thành viên phải là bạn của người tạo. */
export async function createGroup(userId, { name, memberIds }) {
  if (memberIds.includes(userId)) {
    throw errors.validation([{ field: 'memberIds', message: 'Không cần thêm chính bạn vào danh sách thành viên' }]);
  }
  const id = await withTransaction(async (db) => {
    const friends = await areFriends(db, userId, memberIds);
    if (friends.size !== memberIds.length) throw errors.forbidden('Chỉ thêm được bạn bè đang hoạt động vào nhóm');

    const { rows } = await db.query(
      `INSERT INTO conversations (type, name, created_by) VALUES ('group', $1, $2) RETURNING id`,
      [name, userId]
    );
    const conversationId = rows[0].id;
    await db.query(
      `INSERT INTO conversation_members (conversation_id, user_id, role, added_by)
       SELECT $1::uuid, $2::uuid, 'admin'::member_role, NULL::uuid
       UNION ALL
       SELECT $1::uuid, unnest($3::uuid[]), 'member'::member_role, $2::uuid`,
      [conversationId, userId, memberIds]
    );
    return conversationId;
  });

  await notifyCreated(id, [userId, ...memberIds]);
  return getConversation(userId, id);
}

// ---------------------------------------------------------------------------
// Sửa nhóm
// ---------------------------------------------------------------------------

async function loadGroupAsAdmin(db, conversationId, userId) {
  const member = await loadMembership(conversationId, userId, db);
  if (member.type !== 'group') throw groupOnly();
  if (member.role !== 'admin') throw adminOnly();
  return member;
}

/** Đổi tên / ảnh nhóm: Trưởng nhóm, hoặc thành viên khi nhóm bật quyền editProfile. */
async function loadGroupEditor(db, conversationId, userId) {
  const member = await loadMembership(conversationId, userId, db);
  if (member.type !== 'group') throw groupOnly();
  if (member.role === 'admin') return member;
  const { rows } = await db.query(`SELECT members_can_edit_info FROM conversations WHERE id = $1`, [conversationId]);
  if (!rows[0].members_can_edit_info) throw errors.forbidden('Chỉ Trưởng nhóm được đổi tên và ảnh nhóm');
  return member;
}

const PERMISSION_FIELDS = {
  editProfile: 'members_can_edit_info',
  pinMessages: 'members_can_pin_messages',
  sendMessages: 'members_can_send_messages',
};
export const PERMISSION_KEYS = Object.keys(PERMISSION_FIELDS);

/** PATCH /conversations/{id}: { name?, memberPermissions? }. Quyền thành viên chỉ Trưởng nhóm đổi được. */
export async function updateGroup(userId, conversationId, { name, memberPermissions: permissions }) {
  await withTransaction(async (db) => {
    const sets = [];
    const params = [conversationId];
    if (permissions) {
      await loadGroupAsAdmin(db, conversationId, userId);
      for (const [key, column] of Object.entries(PERMISSION_FIELDS)) {
        if (permissions[key] === undefined) continue;
        params.push(permissions[key]);
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (name !== undefined) {
      await loadGroupEditor(db, conversationId, userId);
      params.push(name);
      sets.push(`name = $${params.length}`);
    }
    if (sets.length) await db.query(`UPDATE conversations SET ${sets.join(', ')} WHERE id = $1`, params);
  });
  await notifyUpdated(conversationId);
  return getConversation(userId, conversationId);
}

export async function setGroupAvatar(userId, conversationId, file, type) {
  await loadGroupEditor({ query }, conversationId, userId);
  const key = await putAvatarObject('conversations', conversationId, file, type);
  let old;
  try {
    old = await withTransaction(async (db) => {
      await loadGroupEditor(db, conversationId, userId);
      const { rows } = await db.query(`SELECT avatar_object_key FROM conversations WHERE id = $1 FOR UPDATE`, [
        conversationId,
      ]);
      await db.query(`UPDATE conversations SET avatar_object_key = $2 WHERE id = $1`, [conversationId, key]);
      return rows[0]?.avatar_object_key;
    });
  } catch (err) {
    await removeObjectQuietly(AVATAR_BUCKET, key);
    throw err;
  }
  if (old && old !== key) await removeObjectQuietly(AVATAR_BUCKET, old);
  await notifyUpdated(conversationId);
  return getConversation(userId, conversationId);
}

// ---------------------------------------------------------------------------
// Thành viên nhóm
// ---------------------------------------------------------------------------

export async function listMembers(userId, conversationId) {
  await loadMembership(conversationId, userId);
  const { rows } = await query(
    `SELECT ${presenceColumns('u')}, m.role, m.joined_at, m.last_read_message_id
       FROM conversation_members m JOIN users u ON u.id = m.user_id
      WHERE m.conversation_id = $1 AND m.left_at IS NULL
      ORDER BY (m.role = 'admin') DESC, m.joined_at, u.display_name`,
    [conversationId]
  );
  return rows.map((r) => ({
    user: userPresence(r),
    role: r.role,
    joinedAt: iso(r.joined_at),
    lastReadMessageId: r.last_read_message_id ?? null,
  }));
}

/** Thêm thành viên (Trưởng nhóm). Người đã là thành viên được bỏ qua; người từng rời nhóm được thêm lại. */
export async function addMembers(userId, conversationId, userIds) {
  const added = await withTransaction(async (db) => {
    // Khóa hội thoại để đếm số thành viên chính xác khi có thao tác đồng thời
    await db.query(`SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE`, [conversationId]);
    await loadGroupAsAdmin(db, conversationId, userId);

    const current = new Set(await activeMemberIds(conversationId, db));
    const fresh = userIds.filter((id) => !current.has(id));
    if (!fresh.length) return [];

    const friends = await areFriends(db, userId, fresh);
    if (friends.size !== fresh.length) throw errors.forbidden('Chỉ thêm được bạn bè đang hoạt động vào nhóm');
    if (current.size + fresh.length > MAX_GROUP_MEMBERS) {
      throw errors.validation(
        [{ field: 'userIds', message: `Nhóm tối đa ${MAX_GROUP_MEMBERS} thành viên (hiện có ${current.size})` }],
      );
    }

    // Thêm mới hoặc thêm lại (bắt đầu lại từ đầu: chỉ thấy tin nhắn từ lúc tham gia, không giữ PIN cũ)
    await db.query(
      `INSERT INTO conversation_members (conversation_id, user_id, role, added_by)
       SELECT $1::uuid, unnest($2::uuid[]), 'member'::member_role, $3::uuid
       ON CONFLICT (conversation_id, user_id) DO UPDATE
          SET left_at = NULL, joined_at = now(), role = 'member', added_by = EXCLUDED.added_by,
              last_read_message_id = NULL, last_read_at = NULL,
              pin_hash = NULL, pin_set_at = NULL, pin_failed_attempts = 0, pin_locked_until = NULL,
              pinned_at = NULL, archived_at = NULL, muted_until = NULL, cleared_message_id = NULL`,
      [conversationId, fresh, userId]
    );
    const { rows } = await db.query(`SELECT ${userColumns('u')} FROM users u WHERE u.id = ANY($1::uuid[])`, [fresh]);
    return rows.map((r) => userSummary(r));
  });

  if (added.length) {
    const memberIds = await activeMemberIds(conversationId);
    hub.sendToUsers(memberIds, 'conversation.member.added', { conversationId, members: added, addedBy: userId });
    await notifyCreated(
      conversationId,
      added.map((u) => u.id)
    );
  }
  return listMembers(userId, conversationId);
}

/**
 * Xóa thành viên (Trưởng nhóm) hoặc tự rời nhóm (targetId = chính mình).
 * Trưởng nhóm rời đi: người tham gia sớm nhất làm Trưởng nhóm. Nhóm không còn ai: xóa nhóm (và tệp trên MinIO).
 */
export async function removeMember(userId, conversationId, targetId) {
  const leaving = targetId === userId;
  const outcome = await withTransaction(async (db) => {
    await db.query(`SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE`, [conversationId]);
    const me = await loadMembership(conversationId, userId, db);
    if (me.type !== 'group') throw groupOnly();
    if (!leaving && me.role !== 'admin') throw adminOnly();

    const { rows: target } = await db.query(
      `SELECT role FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
      [conversationId, targetId]
    );
    if (!target[0]) throw errors.notFound('Người này không còn trong nhóm');

    await db.query(
      `UPDATE conversation_members SET left_at = now(), role = 'member' WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, targetId]
    );

    const remaining = await activeMemberIds(conversationId, db);
    if (!remaining.length) {
      const { rows: files } = await db.query(`SELECT bucket, object_key FROM attachments WHERE conversation_id = $1`, [
        conversationId,
      ]);
      const { rows: conv } = await db.query(`DELETE FROM conversations WHERE id = $1 RETURNING avatar_object_key`, [
        conversationId,
      ]);
      return { deleted: true, files, avatar: conv[0]?.avatar_object_key, remaining };
    }

    let newAdminId = null;
    if (target[0].role === 'admin') {
      const { rows } = await db.query(
        `UPDATE conversation_members SET role = 'admin'
          WHERE conversation_id = $1 AND user_id = (
            SELECT user_id FROM conversation_members
             WHERE conversation_id = $1 AND left_at IS NULL
             ORDER BY joined_at, user_id LIMIT 1)
          RETURNING user_id`,
        [conversationId]
      );
      newAdminId = rows[0].user_id;
    }
    let leaveMessage;
    if (leaving) {
      const { rows } = await db.query(
        `INSERT INTO messages (conversation_id, type, content)
         SELECT $1, 'group_leave', display_name FROM users WHERE id = $2 AND status <> 'deleted'
         RETURNING id`,
        [conversationId, targetId]
      );
      if (rows.length) [leaveMessage] = await loadMessagesByIds([rows[0].id], db);
    }
    return { deleted: false, newAdminId, remaining, leaveMessage };
  });

  const event = {
    conversationId,
    userId: targetId,
    reason: leaving ? 'left' : 'removed',
    newAdminId: outcome.newAdminId ?? null,
  };
  hub.sendToUsers([...outcome.remaining, targetId], 'conversation.member.removed', event);
  if (outcome.leaveMessage) {
    await deliverNewMessage(outcome.leaveMessage).catch((err) =>
      console.error('[conversation] lỗi phát tin rời nhóm:', err.message)
    );
  }

  if (outcome.deleted) {
    await Promise.all(outcome.files.map((f) => removeObjectQuietly(f.bucket, f.object_key)));
    await removeObjectQuietly(AVATAR_BUCKET, outcome.avatar);
  }
}
