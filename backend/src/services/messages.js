import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { AppError, errors } from '../lib/errors.js';
import { escapeLike } from '../lib/http.js';
import { iso, userColumns, userSummary } from '../lib/serializers.js';
import { visibleTo } from '../lib/visibility.js';
import { hub, send } from '../realtime/hub.js';
import { clearTyping } from '../realtime/typing.js';
import { connectionUnlocked } from '../realtime/unlocks.js';
import { presignGet } from '../storage.js';
import { loadMembership, notifyPreferences } from './conversations.js';
import { removeObjectQuietly } from './users.js';

// Tin nhắn: gửi (REST + WebSocket), lịch sử, tìm kiếm, đã xem, thu hồi, cảm xúc, ghim,
// xóa ở phía mình, xóa lịch sử; serializer `Message` dùng chung.
//   - Thành viên chỉ thấy tin có created_at >= joined_at, id > cleared_message_id và chưa ẩn (hidden_messages).
//   - Hội thoại người dùng đã đặt PIN: đọc / gửi / đánh dấu đã xem / thu hồi cần mở khóa
//     (REST: header X-Conversation-Unlock-Token, WS: `conversation.unlock` trên kết nối đó).
//   - `message.new` / `message.updated` gửi tới từng KẾT NỐI: kết nối chưa mở khóa nhận bản che nội dung (`locked = true`).

export const MESSAGE_COLUMNS =
  'm.id, m.conversation_id, m.sender_id, m.type, m.content, m.call_id, m.client_message_id, ' +
  'm.reply_to_message_id, m.forwarded, m.pinned_at, m.pinned_by, m.recalled_at, m.created_at';
export const MAX_CONTENT = 5000;
export const MAX_ATTACHMENTS = 10;
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡'];
const DELETED_NAME = 'Người dùng đã xóa';
const REPLY_EXCERPT = 200;

// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

/** Presigned URL cho tệp trong bucket riêng tư; ảnh mở trực tiếp, tệp khác tải xuống. */
export async function attachmentView(row) {
  const ttl = config.minio.presignTtlSeconds;
  const url = await presignGet(row.bucket, row.object_key, {
    ttl,
    filename: row.original_name,
    inline: row.kind === 'image',
  });
  return {
    id: row.id,
    kind: row.kind,
    fileName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    width: row.width ?? null,
    height: row.height ?? null,
    url,
    urlExpiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export function callSummary(row) {
  if (!row) return null;
  return {
    id: row.id,
    callType: row.call_type,
    status: row.status,
    callerId: row.caller_id,
    durationSeconds: row.duration_seconds ?? null,
    screenShared: row.screen_shared,
    createdAt: iso(row.created_at),
  };
}

function senderView(row) {
  const summary = userSummary(row);
  if (row.status === 'deleted') return { ...summary, displayName: DELETED_NAME, avatarUrl: null };
  return summary;
}

/** Nhóm cảm xúc theo emoji, giữ thứ tự cảm xúc xuất hiện đầu tiên. */
function groupReactions(rows) {
  const byEmoji = new Map();
  for (const r of rows) {
    if (!byEmoji.has(r.emoji)) byEmoji.set(r.emoji, []);
    byEmoji.get(r.emoji).push(r.user_id);
  }
  return [...byEmoji].map(([emoji, userIds]) => ({ emoji, userIds }));
}

/**
 * Nạp đầy đủ cho một loạt dòng tin nhắn (số truy vấn cố định cho cả loạt, không N+1).
 * Trả về mảng Message theo đúng thứ tự `rows`. `replyTo` chưa lọc theo người xem: dùng `forViewer`.
 */
export async function hydrateMessages(rows, db = { query }) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const replyIds = [...new Set(rows.map((r) => r.reply_to_message_id).filter(Boolean))];
  const { rows: replies } = replyIds.length
    ? await db.query(
        `SELECT m.id, m.sender_id, m.type, m.content, m.recalled_at, m.created_at,
                (SELECT a.original_name FROM attachments a
                  WHERE a.message_id = m.id AND a.deleted_at IS NULL ORDER BY a.created_at, a.id LIMIT 1) AS file_name
           FROM messages m WHERE m.id = ANY($1::bigint[])`,
        [replyIds]
      )
    : { rows: [] };
  const senderIds = [...new Set([...rows, ...replies].map((r) => r.sender_id).filter(Boolean))];
  const callIds = [...new Set(rows.map((r) => r.call_id).filter(Boolean))];

  const [senders, files, calls, reactions] = await Promise.all([
    senderIds.length
      ? db.query(`SELECT ${userColumns('u')}, u.status FROM users u WHERE u.id = ANY($1::uuid[])`, [senderIds])
      : { rows: [] },
    db.query(
      `SELECT id, message_id, kind, bucket, object_key, original_name, mime_type, size_bytes, width, height
         FROM attachments WHERE message_id = ANY($1::bigint[]) AND deleted_at IS NULL
        ORDER BY created_at, id`,
      [ids]
    ),
    callIds.length
      ? db.query(
          `SELECT id, call_type, status, caller_id, duration_seconds, screen_shared, created_at
             FROM calls WHERE id = ANY($1::uuid[])`,
          [callIds]
        )
      : { rows: [] },
    db.query(
      `SELECT message_id, user_id, emoji FROM message_reactions
        WHERE message_id = ANY($1::bigint[]) ORDER BY created_at, user_id`,
      [ids]
    ),
  ]);

  const senderMap = new Map(senders.rows.map((r) => [r.id, senderView(r)]));
  const callMap = new Map(calls.rows.map((r) => [r.id, callSummary(r)]));
  // Ký URL song song nhưng giữ thứ tự tệp như trong truy vấn
  const views = await Promise.all(files.rows.map(attachmentView));
  const fileMap = new Map();
  files.rows.forEach((f, i) => {
    if (!fileMap.has(f.message_id)) fileMap.set(f.message_id, []);
    fileMap.get(f.message_id).push(views[i]);
  });
  const reactionRows = Map.groupBy(reactions.rows, (r) => r.message_id);
  const replyMap = new Map(
    replies.map((r) => {
      const recalled = Boolean(r.recalled_at);
      return [r.id, {
        id: r.id,
        sender: r.sender_id ? (senderMap.get(r.sender_id) ?? null) : null,
        type: r.type,
        content: recalled || !r.content ? null : Array.from(r.content).slice(0, REPLY_EXCERPT).join(''),
        fileName: recalled ? null : (r.file_name ?? null),
        recalled,
        createdAt: iso(r.created_at),
      }];
    })
  );

  return rows.map((r) => {
    const recalled = Boolean(r.recalled_at);
    return {
      id: r.id,
      conversationId: r.conversation_id,
      clientMessageId: r.client_message_id ?? null,
      sender: r.sender_id ? (senderMap.get(r.sender_id) ?? null) : null,
      type: r.type,
      content: recalled ? null : (r.content ?? null),
      attachments: recalled ? [] : (fileMap.get(r.id) ?? []),
      call: r.call_id ? (callMap.get(r.call_id) ?? null) : null,
      replyToMessageId: r.reply_to_message_id ?? null,
      replyTo: (r.reply_to_message_id && replyMap.get(r.reply_to_message_id)) || null,
      forwarded: r.forwarded,
      reactions: groupReactions(reactionRows.get(r.id) ?? []),
      pinnedAt: iso(r.pinned_at),
      pinnedBy: r.pinned_by ?? null,
      recalled,
      recalledAt: iso(r.recalled_at),
      createdAt: iso(r.created_at),
    };
  });
}

/** Người tham gia sau tin được trả lời không thấy tin đó: chỉ giữ replyToMessageId. */
export function forViewer(message, joinedAt) {
  if (!message.replyTo || new Date(message.replyTo.createdAt) >= new Date(joinedAt)) return message;
  return { ...message, replyTo: null };
}

/** Nạp Message theo danh sách id (giữ thứ tự). */
export async function loadMessagesByIds(ids, db = { query }) {
  if (!ids.length) return [];
  const { rows } = await db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.id = ANY($1::bigint[])`, [ids]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return hydrateMessages(ids.map((id) => byId.get(id)).filter(Boolean), db);
}

/** Bản che nội dung cho kết nối chưa mở khóa PIN. */
export const lockedView = (message) => ({ ...message, content: null, attachments: [], replyTo: null });

// ---------------------------------------------------------------------------
// Phát sự kiện tới từng kết nối
// ---------------------------------------------------------------------------

async function memberStates(conversationId) {
  const { rows } = await query(
    `SELECT user_id, joined_at, pin_hash IS NOT NULL AS has_pin, pin_set_at
       FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
    [conversationId]
  );
  return rows;
}

/**
 * Gửi `type` kèm tin nhắn tới mọi kết nối của các thành viên thấy được tin đó
 * (trừ `except` = kết nối vừa thao tác, kết nối đó nhận ack).
 */
async function deliverMessage(type, message, { except } = {}) {
  const locked = lockedView(message);
  for (const m of await memberStates(message.conversationId)) {
    if (new Date(message.createdAt) < m.joined_at) continue;
    const view = forViewer(message, m.joined_at);
    for (const ws of hub.connectionsOf(m.user_id)) {
      if (ws === except) continue;
      const open = connectionUnlocked(ws, message.conversationId, { hasPin: m.has_pin, pinSetAt: m.pin_set_at });
      send(ws, type, { message: open ? view : locked, locked: !open });
    }
  }
}

export const deliverNewMessage = (message, options) => deliverMessage('message.new', message, options);

async function broadcastToMembers(conversationId, type, data) {
  const ids = (await memberStates(conversationId)).map((m) => m.user_id);
  hub.sendToUsers(ids, type, data);
}

// ---------------------------------------------------------------------------
// Gửi tin nhắn
// ---------------------------------------------------------------------------

/**
 * Kiểm tra dữ liệu gửi tin (dùng chung REST và WS).
 * Trả về { clientMessageId, type, content, attachmentIds, replyToMessageId, forwarded }.
 * `v` là validator của lib/validation.js.
 */
export function parseSendInput(v, data, isUuid) {
  let replyToMessageId = null;
  if (data.replyToMessageId !== undefined && data.replyToMessageId !== null) {
    replyToMessageId = Number.isSafeInteger(data.replyToMessageId) && data.replyToMessageId > 0
      ? data.replyToMessageId
      : v.fail('replyToMessageId', 'replyToMessageId phải là số nguyên dương');
  }
  if (data.forwarded !== undefined && typeof data.forwarded !== 'boolean') {
    v.fail('forwarded', 'forwarded phải là true hoặc false');
  }
  return { ...parseContent(v, data, isUuid), replyToMessageId, forwarded: data.forwarded === true };
}

function parseContent(v, data, isUuid) {
  const clientMessageId = isUuid(data.clientMessageId)
    ? data.clientMessageId.toLowerCase()
    : v.fail('clientMessageId', 'clientMessageId phải là UUID do client sinh');
  const type = ['text', 'image', 'file'].includes(data.type) ? data.type : v.fail('type', 'type phải là text, image hoặc file');

  let content = null;
  if (data.content !== undefined && data.content !== null) {
    if (typeof data.content !== 'string') v.fail('content', 'Nội dung phải là chuỗi ký tự');
    else if (Array.from(data.content).length > MAX_CONTENT) v.fail('content', `Tin nhắn tối đa ${MAX_CONTENT} ký tự`);
    else content = data.content.trim() ? data.content : null;
  }

  let attachmentIds = [];
  if (type === 'text') {
    if (!content) v.fail('content', 'Vui lòng nhập nội dung tin nhắn');
    if (data.attachmentIds?.length) v.fail('attachmentIds', 'Tin nhắn văn bản không kèm tệp');
  } else if (type) {
    const ids = data.attachmentIds;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_ATTACHMENTS) {
      v.fail('attachmentIds', `Cần từ 1 đến ${MAX_ATTACHMENTS} tệp đính kèm`);
    } else if (!ids.every(isUuid)) {
      v.fail('attachmentIds', 'attachmentIds chứa ID không hợp lệ');
    } else {
      attachmentIds = [...new Set(ids.map((id) => id.toLowerCase()))];
      if (attachmentIds.length !== ids.length) v.fail('attachmentIds', 'attachmentIds có ID bị trùng');
    }
  }
  v.done();
  return { clientMessageId, type, content, attachmentIds };
}

/** Thành viên (kể cả đã rời) để phân biệt: chưa từng là thành viên -> 404, đã rời nhóm -> 403. */
async function loadPostingMember(db, conversationId, userId) {
  const { rows } = await db.query(
    `SELECT m.*, c.type, c.members_can_send_messages
       FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = $1 AND m.user_id = $2`,
    [conversationId, userId]
  );
  const member = rows[0];
  if (!member) throw errors.notFound('Không tìm thấy cuộc trò chuyện');
  if (member.left_at) throw errors.forbidden('Bạn không còn là thành viên của nhóm này');
  assertCanSend(member);
  return member;
}

/** Nhóm đã tắt quyền gửi tin của thành viên: chỉ Trưởng nhóm gửi được (cả tải tệp lên). */
export function assertCanSend(member) {
  if (member.type === 'group' && member.role !== 'admin' && member.members_can_send_messages === false) {
    throw errors.forbidden('Chỉ Trưởng nhóm được gửi tin nhắn trong nhóm này');
  }
}

/** Hội thoại 1-1: không bên nào chặn bên kia, người kia chưa bị xóa. */
export async function assertDirectOpen(db, conversationId, userId) {
  const { rows } = await db.query(
    `SELECT u.status,
            EXISTS (SELECT 1 FROM user_blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $2)) AS blocked
       FROM conversation_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.conversation_id = $1 AND pm.user_id <> $2`,
    [conversationId, userId]
  );
  const peer = rows[0];
  if (peer?.blocked) throw errors.forbidden('Bạn không thể nhắn tin cho người dùng này', 'USER_BLOCKED');
  if (!peer || peer.status === 'deleted') throw errors.forbidden('Người dùng này không còn tồn tại');
}

async function findByClientId(db, conversationId, userId, clientMessageId) {
  const { rows } = await db.query(
    `SELECT id FROM messages WHERE conversation_id = $1 AND sender_id = $2 AND client_message_id = $3`,
    [conversationId, userId, clientMessageId]
  );
  return rows[0]?.id ?? null;
}

/**
 * Gửi tin nhắn. `canRead(member)` kiểm tra mở khóa PIN (REST: header, WS: kết nối).
 * Trả về { message, created }: created = false khi trùng clientMessageId (không phát lại sự kiện).
 */
export async function sendMessage(userId, conversationId, input, { canRead, except } = {}) {
  const result = await withTransaction(async (db) => {
    const member = await loadPostingMember(db, conversationId, userId);
    if (!canRead(member)) throw errors.conversationLocked();

    const existing = await findByClientId(db, conversationId, userId, input.clientMessageId);
    if (existing) return { id: existing, created: false };

    if (member.type === 'direct') await assertDirectOpen(db, conversationId, userId);

    if (input.replyToMessageId) {
      if (!(await isVisibleTo(db, member, input.replyToMessageId, { notRecalled: true }))) {
        throw errors.validation([
          { field: 'replyToMessageId', message: 'Tin nhắn được trả lời không có trong cuộc trò chuyện hoặc đã bị thu hồi' },
        ]);
      }
    }

    if (input.attachmentIds.length) {
      const { rows } = await db.query(
        `SELECT id, kind FROM attachments
          WHERE id = ANY($1::uuid[]) AND conversation_id = $2 AND uploader_id = $3
            AND message_id IS NULL AND deleted_at IS NULL
          FOR UPDATE`,
        [input.attachmentIds, conversationId, userId]
      );
      if (rows.length !== input.attachmentIds.length) {
        throw errors.validation([{ field: 'attachmentIds', message: 'Tệp đính kèm không tồn tại hoặc đã được gửi' }]);
      }
      if (input.type === 'image' && rows.some((r) => r.kind !== 'image')) {
        throw errors.validation([{ field: 'attachmentIds', message: 'Tin nhắn hình ảnh chỉ nhận tệp ảnh' }]);
      }
    }

    const inserted = await db.query(
      `INSERT INTO messages (conversation_id, sender_id, type, content, client_message_id, reply_to_message_id, forwarded)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (conversation_id, sender_id, client_message_id) WHERE client_message_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [conversationId, userId, input.type, input.content, input.clientMessageId, input.replyToMessageId, input.forwarded]
    );
    if (!inserted.rows[0]) {
      // Hai yêu cầu trùng chạy đồng thời: yêu cầu kia đã lưu trước
      return { id: await findByClientId(db, conversationId, userId, input.clientMessageId), created: false };
    }
    const id = inserted.rows[0].id;
    if (input.attachmentIds.length) {
      await db.query(`UPDATE attachments SET message_id = $1 WHERE id = ANY($2::uuid[])`, [id, input.attachmentIds]);
    }
    // Người gửi đã lưu trữ hội thoại: gửi tin thì hội thoại quay lại danh sách chính
    if (member.archived_at) {
      await db.query(`UPDATE conversation_members SET archived_at = NULL WHERE conversation_id = $1 AND user_id = $2`, [
        conversationId,
        userId,
      ]);
    }
    return { id, created: true, unarchived: Boolean(member.archived_at) };
  });

  const [message] = await loadMessagesByIds([result.id]);
  if (result.created) {
    clearTyping(userId, conversationId);
    await deliverNewMessage(message, { except });
    if (result.unarchived) await notifyPreferences(userId, conversationId);
  }
  return { message, created: result.created };
}

// ---------------------------------------------------------------------------
// Đọc lịch sử / tìm kiếm
// ---------------------------------------------------------------------------

/** Tham số $1..$4 cho các truy vấn trong một hội thoại, theo góc nhìn của `member`. */
function memberScope(member) {
  return {
    params: [member.conversation_id, member.joined_at, member.cleared_message_id, member.user_id],
    where: `m.conversation_id = $1 AND ${visibleTo('m', { joined: '$2', cleared: '$3::bigint', user: '$4::uuid' })}`,
  };
}

/** `member`: dòng thành viên (đã kiểm tra mở khóa). Kết quả mới -> cũ. */
export async function listMessages(member, { before, after, limit }) {
  const { params, where: scope } = memberScope(member);
  let where = scope;
  let order = 'DESC';
  if (before) {
    params.push(before);
    where += ` AND m.id < $${params.length}`;
  } else if (after !== undefined) {
    params.push(after);
    where += ` AND m.id > $${params.length}`;
    order = 'ASC'; // lấy các tin ngay sau `after`, rồi đảo lại thành mới -> cũ
  }
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE ${where} ORDER BY m.id ${order} LIMIT ${limit + 1}`,
    params
  );
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (order === 'ASC') page.reverse();
  const items = (await hydrateMessages(page)).map((m) => forViewer(m, member.joined_at));
  const oldest = items.at(-1)?.id ?? null;
  return { items, hasMore, nextBefore: order === 'DESC' && hasMore ? oldest : null,
    lastReadMessageId: member.last_read_message_id ?? null };
}

export async function searchMessages(member, { q, before, limit }) {
  const { params, where: scope } = memberScope(member);
  params.push(`%${escapeLike(q)}%`);
  let where = `${scope} AND m.recalled_at IS NULL AND m.type <> 'group_leave' AND m.content ILIKE $${params.length} ESCAPE '\\'`;
  if (before) {
    params.push(before);
    where += ` AND m.id < $${params.length}`;
  }
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE ${where} ORDER BY m.id DESC LIMIT ${limit + 1}`,
    params
  );
  const hasMore = rows.length > limit;
  const items = (await hydrateMessages(rows.slice(0, limit))).map((m) => forViewer(m, member.joined_at));
  return { items, hasMore, nextBefore: hasMore ? items.at(-1).id : null };
}

/**
 * Tìm trên mọi hội thoại người dùng đang tham gia (bỏ qua hội thoại đã đặt PIN).
 * kind = 'text': nội dung tin; 'file': tên tệp đính kèm; không truyền: cả hai.
 */
export async function searchAllMessages(userId, { q, kind, before, limit }) {
  const params = [userId, `%${escapeLike(q)}%`];
  const byText = `(m.type <> 'group_leave' AND m.content ILIKE $2 ESCAPE '\\')`;
  const byFile = `EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.deleted_at IS NULL
                          AND a.original_name ILIKE $2 ESCAPE '\\')`;
  const match = kind === 'text' ? byText : kind === 'file' ? byFile : `(${byText} OR ${byFile})`;
  let where = `me.user_id = $1 AND me.left_at IS NULL AND me.pin_hash IS NULL AND m.recalled_at IS NULL
    AND ${visibleTo('m', { joined: 'me.joined_at', cleared: 'me.cleared_message_id', user: 'me.user_id' })}
    AND ${match}`;
  if (before) {
    params.push(before);
    where += ` AND m.id < $${params.length}`;
  }
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS}, me.joined_at AS viewer_joined_at
       FROM messages m JOIN conversation_members me ON me.conversation_id = m.conversation_id
      WHERE ${where} ORDER BY m.id DESC LIMIT ${limit + 1}`,
    params
  );
  const page = rows.slice(0, limit);
  const items = (await hydrateMessages(page)).map((m, i) => forViewer(m, page[i].viewer_joined_at));
  const hasMore = rows.length > limit;
  return { items, hasMore, nextBefore: hasMore ? items.at(-1).id : null };
}

/** Tin đã ghim (mới ghim trước), theo góc nhìn của `member`. */
export async function listPinnedMessages(member) {
  const { params, where } = memberScope(member);
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS} FROM messages m
      WHERE ${where} AND m.pinned_at IS NOT NULL ORDER BY m.pinned_at DESC, m.id DESC LIMIT 100`,
    params
  );
  return { items: (await hydrateMessages(rows)).map((m) => forViewer(m, member.joined_at)) };
}

// ---------------------------------------------------------------------------
// Đã xem
// ---------------------------------------------------------------------------

/** Con trỏ chỉ tăng; khi tăng thì báo `conversation.read` cho mọi thành viên (kể cả các tab khác của mình). */
export async function markRead(userId, conversationId, lastReadMessageId, { canRead }) {
  const member = await loadMembership(conversationId, userId);
  if (!canRead(member)) throw errors.conversationLocked();
  const { rows: msg } = await query(
    `SELECT 1 FROM messages WHERE id = $1 AND conversation_id = $2 AND created_at >= $3`,
    [lastReadMessageId, conversationId, member.joined_at]
  );
  if (!msg[0]) throw errors.notFound('Không tìm thấy tin nhắn trong cuộc trò chuyện này');

  const { rows } = await query(
    `UPDATE conversation_members SET last_read_message_id = $3, last_read_at = now()
      WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
        AND (last_read_message_id IS NULL OR last_read_message_id < $3)
      RETURNING last_read_at`,
    [conversationId, userId, lastReadMessageId]
  );
  if (!rows[0]) return; // không tiến lên: bỏ qua
  await broadcastToMembers(conversationId, 'conversation.read', {
    conversationId,
    userId,
    lastReadMessageId,
    readAt: iso(rows[0].last_read_at),
  });
}

// ---------------------------------------------------------------------------
// Thu hồi
// ---------------------------------------------------------------------------

/**
 * Tin nhắn người dùng thấy được (thành viên hiện tại, gửi sau lúc tham gia) và đã mở khóa PIN.
 * Trả về { msg, member }; khóa dòng tin nhắn nếu `lock`.
 */
async function loadVisibleMessage(db, userId, messageId, canRead, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.id = $1${lock ? ' FOR UPDATE' : ''}`,
    [messageId]
  );
  const msg = rows[0];
  if (!msg) throw errors.notFound('Không tìm thấy tin nhắn');
  let member;
  try {
    member = await loadMembership(msg.conversation_id, userId, db);
  } catch {
    throw errors.notFound('Không tìm thấy tin nhắn');
  }
  if (!(await isVisibleTo(db, member, messageId))) throw errors.notFound('Không tìm thấy tin nhắn');
  if (!canRead(member)) throw errors.conversationLocked();
  return { msg, member };
}

/** Tin `messageId` thuộc hội thoại của `member` và người đó còn thấy (xem `visibleTo`). */
async function isVisibleTo(db, member, messageId, { notRecalled = false } = {}) {
  const { rows } = await db.query(
    `SELECT 1 FROM messages m
      WHERE m.id = $1 AND m.conversation_id = $2${notRecalled ? " AND m.recalled_at IS NULL AND m.type <> 'group_leave'" : ''}
        AND ${visibleTo('m', { joined: '$3', cleared: '$4', user: '$5' })}`,
    [messageId, member.conversation_id, member.joined_at, member.cleared_message_id, member.user_id]
  );
  return rows.length > 0;
}

const recalledError = () => new AppError(409, 'INVALID_STATE', 'Tin nhắn đã bị thu hồi');

/** Chỉ người gửi; không áp dụng tin `call`. Thu hồi lại tin đã thu hồi: trả về tin hiện tại (idempotent). */
export async function recallMessage(userId, messageId, { canRead }) {
  const outcome = await withTransaction(async (db) => {
    const { msg, member } = await loadVisibleMessage(db, userId, messageId, canRead, { lock: true });
    if (msg.sender_id !== userId) throw errors.forbidden('Bạn chỉ thu hồi được tin nhắn của chính mình');
    if (msg.type === 'call') throw new AppError(409, 'INVALID_STATE', 'Không thể thu hồi tin nhắn cuộc gọi');
    if (msg.recalled_at) return { changed: false, member };

    // Thu hồi: xóa nội dung, bỏ ghim, xóa cảm xúc
    await db.query(
      `UPDATE messages SET recalled_at = now(), content = NULL, pinned_at = NULL, pinned_by = NULL WHERE id = $1`,
      [messageId]
    );
    await db.query(`DELETE FROM message_reactions WHERE message_id = $1`, [messageId]);
    const { rows: files } = await db.query(
      `UPDATE attachments SET deleted_at = now() WHERE message_id = $1 AND deleted_at IS NULL RETURNING bucket, object_key`,
      [messageId]
    );
    return { changed: true, files, member };
  });

  const [message] = await loadMessagesByIds([messageId]);
  if (outcome.changed) {
    await Promise.all(outcome.files.map((f) => removeObjectQuietly(f.bucket, f.object_key)));
    await broadcastToMembers(message.conversationId, 'message.recalled', {
      conversationId: message.conversationId,
      messageId,
      recalledAt: message.recalledAt,
    });
  }
  return forViewer(message, outcome.member.joined_at);
}

// ---------------------------------------------------------------------------
// Cảm xúc, ghim tin nhắn
// ---------------------------------------------------------------------------

/**
 * Khung chung cho thao tác làm thay đổi tin nhắn mà mọi thành viên đều thấy (cảm xúc, ghim):
 * tin chưa thu hồi; hội thoại 1-1 thì không có quan hệ chặn. `apply(db, msg, member)` trả về true nếu có thay đổi.
 */
async function updateSharedMessage(userId, messageId, canRead, apply) {
  const outcome = await withTransaction(async (db) => {
    const { msg, member } = await loadVisibleMessage(db, userId, messageId, canRead, { lock: true });
    if (msg.recalled_at) throw recalledError();
    if (msg.type === 'group_leave') throw new AppError(409, 'INVALID_STATE', 'Không thể thay đổi tin nhắn hệ thống');
    if (member.type === 'direct') await assertDirectOpen(db, msg.conversation_id, userId);
    return { changed: await apply(db, msg, member), member };
  });
  const [message] = await loadMessagesByIds([messageId]);
  if (outcome.changed) await deliverMessage('message.updated', message);
  return forViewer(message, outcome.member.joined_at);
}

/** `emoji` = null: gỡ cảm xúc của mình. */
export function setReaction(userId, messageId, emoji, { canRead }) {
  return updateSharedMessage(userId, messageId, canRead, async (db) => {
    const { rowCount } = emoji
      ? await db.query(
          `INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)
           ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji, created_at = now()
            WHERE message_reactions.emoji <> EXCLUDED.emoji`,
          [messageId, userId, emoji]
        )
      : await db.query(`DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2`, [messageId, userId]);
    return rowCount > 0;
  });
}

/** Nhóm: Trưởng nhóm hoặc thành viên khi nhóm cho phép; 1-1: cả hai người. */
export function setPinned(userId, messageId, pinned, { canRead }) {
  return updateSharedMessage(userId, messageId, canRead, async (db, msg, member) => {
    if (member.type === 'group' && member.role !== 'admin') {
      const { rows } = await db.query(`SELECT members_can_pin_messages FROM conversations WHERE id = $1`, [
        msg.conversation_id,
      ]);
      if (!rows[0].members_can_pin_messages) throw errors.forbidden('Chỉ Trưởng nhóm được ghim tin nhắn trong nhóm này');
    }
    const { rowCount } = await db.query(
      pinned
        ? `UPDATE messages SET pinned_at = now(), pinned_by = $2 WHERE id = $1 AND pinned_at IS NULL`
        : `UPDATE messages SET pinned_at = NULL, pinned_by = NULL WHERE id = $1 AND pinned_at IS NOT NULL`,
      pinned ? [messageId, userId] : [messageId]
    );
    return rowCount > 0;
  });
}

// ---------------------------------------------------------------------------
// Xóa ở phía mình, xóa lịch sử
// ---------------------------------------------------------------------------

/** Ẩn tin với riêng người dùng (idempotent); báo các kết nối khác của chính họ. */
export async function hideMessage(userId, messageId, { canRead }) {
  const hidden = await query(`SELECT 1 FROM hidden_messages WHERE user_id = $1 AND message_id = $2`, [userId, messageId]);
  if (hidden.rows.length) return; // đã xóa rồi: idempotent
  const { msg } = await loadVisibleMessage({ query }, userId, messageId, canRead);
  const { rowCount } = await query(
    `INSERT INTO hidden_messages (user_id, message_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, messageId]
  );
  if (rowCount) hub.sendToUser(userId, 'message.hidden', { conversationId: msg.conversation_id, messageId });
}

/**
 * Ẩn mọi tin có id <= throughMessageId (mặc định: tin mới nhất) với riêng người dùng.
 * Mốc chỉ tăng. Trả về { conversationId, clearedThroughMessageId }.
 */
export async function clearHistory(member, throughMessageId) {
  const conversationId = member.conversation_id;
  const { rows } = await query(
    throughMessageId
      ? `SELECT id FROM messages WHERE conversation_id = $1 AND id = $2`
      : `SELECT max(id) AS id FROM messages WHERE conversation_id = $1`,
    throughMessageId ? [conversationId, throughMessageId] : [conversationId]
  );
  if (throughMessageId && !rows[0]) {
    throw errors.validation([{ field: 'throughMessageId', message: 'Tin nhắn không thuộc cuộc trò chuyện này' }]);
  }
  // GREATEST bỏ qua NULL: hội thoại chưa có tin nhắn thì giữ nguyên mốc cũ
  const { rows: updated } = await query(
    `UPDATE conversation_members SET cleared_message_id = GREATEST(cleared_message_id, $3::bigint)
      WHERE conversation_id = $1 AND user_id = $2
      RETURNING cleared_message_id, cleared_message_id IS DISTINCT FROM $4::bigint AS changed`,
    [conversationId, member.user_id, rows[0]?.id ?? null, member.cleared_message_id]
  );
  if (updated[0].changed) await notifyPreferences(member.user_id, conversationId);
  return { conversationId, clearedThroughMessageId: updated[0].cleared_message_id ?? null };
}
