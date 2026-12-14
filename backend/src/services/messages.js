import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { AppError, errors } from '../lib/errors.js';
import { escapeLike } from '../lib/http.js';
import { iso, userColumns, userSummary } from '../lib/serializers.js';
import { hub, send } from '../realtime/hub.js';
import { clearTyping } from '../realtime/typing.js';
import { connectionUnlocked } from '../realtime/unlocks.js';
import { presignGet } from '../storage.js';
import { loadMembership } from './conversations.js';
import { removeObjectQuietly } from './users.js';

// Tin nhắn: gửi (REST + WebSocket), lịch sử, tìm kiếm, đã xem, thu hồi; serializer `Message` dùng chung.
//   - Thành viên chỉ thấy tin có created_at >= joined_at.
//   - Hội thoại người dùng đã đặt PIN: đọc / gửi / đánh dấu đã xem / thu hồi cần mở khóa
//     (REST: header X-Conversation-Unlock-Token, WS: `conversation.unlock` trên kết nối đó).
//   - `message.new` gửi tới từng KẾT NỐI: kết nối chưa mở khóa nhận bản che nội dung (`locked = true`).

export const MESSAGE_COLUMNS =
  'm.id, m.conversation_id, m.sender_id, m.type, m.content, m.call_id, m.client_message_id, m.recalled_at, m.created_at';
export const MAX_CONTENT = 5000;
export const MAX_ATTACHMENTS = 10;
const DELETED_NAME = 'Người dùng đã xóa';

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

/**
 * Nạp đầy đủ cho một loạt dòng tin nhắn (3 truy vấn cho cả loạt, không N+1).
 * Trả về mảng Message theo đúng thứ tự `rows`.
 */
export async function hydrateMessages(rows, db = { query }) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const senderIds = [...new Set(rows.map((r) => r.sender_id).filter(Boolean))];
  const callIds = [...new Set(rows.map((r) => r.call_id).filter(Boolean))];

  const [senders, files, calls] = await Promise.all([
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
      recalled,
      recalledAt: iso(r.recalled_at),
      createdAt: iso(r.created_at),
    };
  });
}

/** Nạp Message theo danh sách id (giữ thứ tự). */
export async function loadMessagesByIds(ids, db = { query }) {
  if (!ids.length) return [];
  const { rows } = await db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.id = ANY($1::bigint[])`, [ids]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return hydrateMessages(ids.map((id) => byId.get(id)).filter(Boolean), db);
}

/** Bản che nội dung cho kết nối chưa mở khóa PIN. */
export const lockedView = (message) => ({ ...message, content: null, attachments: [] });

// ---------------------------------------------------------------------------
// Phát sự kiện tới từng kết nối
// ---------------------------------------------------------------------------

async function memberStates(conversationId) {
  const { rows } = await query(
    `SELECT user_id, pin_hash IS NOT NULL AS has_pin, pin_set_at
       FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL`,
    [conversationId]
  );
  return rows;
}

/** message.new cho mọi kết nối của các thành viên (trừ `except` = kết nối vừa gửi, kết nối đó nhận ack). */
export async function deliverNewMessage(message, { except } = {}) {
  const locked = lockedView(message);
  for (const m of await memberStates(message.conversationId)) {
    for (const ws of hub.connectionsOf(m.user_id)) {
      if (ws === except) continue;
      const open = connectionUnlocked(ws, message.conversationId, { hasPin: m.has_pin, pinSetAt: m.pin_set_at });
      send(ws, 'message.new', { message: open ? message : locked, locked: !open });
    }
  }
}

async function broadcastToMembers(conversationId, type, data) {
  const ids = (await memberStates(conversationId)).map((m) => m.user_id);
  hub.sendToUsers(ids, type, data);
}

// ---------------------------------------------------------------------------
// Gửi tin nhắn
// ---------------------------------------------------------------------------

/**
 * Kiểm tra dữ liệu gửi tin (dùng chung REST và WS). Trả về { clientMessageId, type, content, attachmentIds }.
 * `v` là validator của lib/validation.js.
 */
export function parseSendInput(v, data, isUuid) {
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
    `SELECT m.*, c.type FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = $1 AND m.user_id = $2`,
    [conversationId, userId]
  );
  const member = rows[0];
  if (!member) throw errors.notFound('Không tìm thấy cuộc trò chuyện');
  if (member.left_at) throw errors.forbidden('Bạn không còn là thành viên của nhóm này');
  return member;
}

/** Hội thoại 1-1: không bên nào chặn bên kia, người kia chưa bị xóa. */
async function assertDirectOpen(db, conversationId, userId) {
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
      `INSERT INTO messages (conversation_id, sender_id, type, content, client_message_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (conversation_id, sender_id, client_message_id) WHERE client_message_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [conversationId, userId, input.type, input.content, input.clientMessageId]
    );
    if (!inserted.rows[0]) {
      // Hai yêu cầu trùng chạy đồng thời: yêu cầu kia đã lưu trước
      return { id: await findByClientId(db, conversationId, userId, input.clientMessageId), created: false };
    }
    const id = inserted.rows[0].id;
    if (input.attachmentIds.length) {
      await db.query(`UPDATE attachments SET message_id = $1 WHERE id = ANY($2::uuid[])`, [id, input.attachmentIds]);
    }
    return { id, created: true };
  });

  const [message] = await loadMessagesByIds([result.id]);
  if (result.created) {
    clearTyping(userId, conversationId);
    await deliverNewMessage(message, { except });
  }
  return { message, created: result.created };
}

// ---------------------------------------------------------------------------
// Đọc lịch sử / tìm kiếm
// ---------------------------------------------------------------------------

/** `member`: dòng thành viên (đã kiểm tra mở khóa). Kết quả mới -> cũ. */
export async function listMessages(member, { before, after, limit }) {
  const params = [member.conversation_id, member.joined_at];
  let where = 'm.conversation_id = $1 AND m.created_at >= $2';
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
  const items = await hydrateMessages(page);
  const oldest = items.at(-1)?.id ?? null;
  return { items, hasMore, nextBefore: order === 'DESC' && hasMore ? oldest : null,
    lastReadMessageId: member.last_read_message_id ?? null };
}

export async function searchMessages(member, { q, before, limit }) {
  const params = [member.conversation_id, member.joined_at, `%${escapeLike(q)}%`];
  let where = `m.conversation_id = $1 AND m.created_at >= $2 AND m.recalled_at IS NULL
               AND m.content IS NOT NULL AND m.content ILIKE $3 ESCAPE '\\'`;
  if (before) {
    params.push(before);
    where += ` AND m.id < $${params.length}`;
  }
  const { rows } = await query(
    `SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE ${where} ORDER BY m.id DESC LIMIT ${limit + 1}`,
    params
  );
  const hasMore = rows.length > limit;
  const items = await hydrateMessages(rows.slice(0, limit));
  return { items, hasMore, nextBefore: hasMore ? items.at(-1).id : null };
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

/** Chỉ người gửi; không áp dụng tin `call`. Thu hồi lại tin đã thu hồi: trả về tin hiện tại (idempotent). */
export async function recallMessage(userId, messageId, { canRead }) {
  const outcome = await withTransaction(async (db) => {
    const { rows } = await db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages m WHERE m.id = $1 FOR UPDATE`, [messageId]);
    const msg = rows[0];
    if (!msg) throw errors.notFound('Không tìm thấy tin nhắn');
    let member;
    try {
      member = await loadMembership(msg.conversation_id, userId, db);
    } catch {
      throw errors.notFound('Không tìm thấy tin nhắn');
    }
    if (msg.created_at < member.joined_at) throw errors.notFound('Không tìm thấy tin nhắn');
    if (!canRead(member)) throw errors.conversationLocked();
    if (msg.sender_id !== userId) throw errors.forbidden('Bạn chỉ thu hồi được tin nhắn của chính mình');
    if (msg.type === 'call') throw new AppError(409, 'INVALID_STATE', 'Không thể thu hồi tin nhắn cuộc gọi');
    if (msg.recalled_at) return { changed: false };

    await db.query(`UPDATE messages SET recalled_at = now(), content = NULL WHERE id = $1`, [messageId]);
    const { rows: files } = await db.query(
      `UPDATE attachments SET deleted_at = now() WHERE message_id = $1 AND deleted_at IS NULL RETURNING bucket, object_key`,
      [messageId]
    );
    return { changed: true, files };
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
  return message;
}
