import crypto from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';
import { AppError, errors } from '../lib/errors.js';
import { classifyChatFile, displayFileName, imageDimensions, safeObjectName } from '../lib/upload.js';
import { minio, presignGet } from '../storage.js';
import { isUnlocked, loadMembership } from './conversations.js';
import { attachmentView } from './messages.js';
import { removeObjectQuietly } from './users.js';

// Tệp đính kèm trong chat (bucket riêng tư `chat-files`, tải xuống bằng presigned URL).
//   Luồng: tải lên (message_id = NULL, "chờ") -> gửi tin kèm attachmentIds -> gắn message_id.
//   Tệp chờ quá 24 giờ bị job dọn dẹp xóa (cả object MinIO lẫn dòng CSDL).

const CHAT_BUCKET = config.minio.bucketChat;
const ORPHAN_TTL_HOURS = 24;
// Chống lạm dụng dung lượng: tối đa 50 tệp đang chờ (chưa gửi) cho mỗi người trong 24 giờ
const MAX_PENDING_PER_USER = 50;

/**
 * POST /conversations/{id}/attachments — `member` đã qua requireUnlocked. Trả về Attachment.
 * Quan hệ chặn KHÔNG kiểm tra ở đây: chặn chỉ ngăn gửi tin (message.send -> USER_BLOCKED);
 * tệp đã tải lên mà không gửi được sẽ bị job dọn dẹp xóa sau 24 giờ.
 */
export async function uploadAttachment(member, file) {
  const { conversation_id: conversationId, user_id: userId } = member;

  const { rows: pending } = await query(
    `SELECT count(*) AS n FROM attachments
      WHERE uploader_id = $1 AND message_id IS NULL AND deleted_at IS NULL
        AND created_at > now() - make_interval(hours => $2)`,
    [userId, ORPHAN_TTL_HOURS]
  );
  if (pending[0].n >= MAX_PENDING_PER_USER) {
    throw new AppError(429, 'RATE_LIMITED', 'Bạn có quá nhiều tệp tải lên nhưng chưa gửi, vui lòng gửi hoặc chờ dọn dẹp', {
      headers: { 'Retry-After': '3600' },
    });
  }

  const { kind, mime } = await classifyChatFile(file);
  const { width, height } = kind === 'image' ? imageDimensions(file.buffer) : { width: null, height: null };
  const id = crypto.randomUUID();
  const fileName = displayFileName(file.originalname);
  const objectKey = `${conversationId}/${id}/${safeObjectName(fileName)}`;

  await minio.putObject(CHAT_BUCKET, objectKey, file.buffer, file.size, {
    'Content-Type': mime,
    // Bucket riêng tư, URL có chữ ký đổi mỗi lần ký: cho phép trình duyệt giữ cache trong thời hạn URL
    'Cache-Control': 'private, max-age=3600',
  });
  try {
    const { rows } = await query(
      `INSERT INTO attachments (id, conversation_id, uploader_id, kind, bucket, object_key, original_name, mime_type, size_bytes, width, height)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, kind, bucket, object_key, original_name, mime_type, size_bytes, width, height`,
      [id, conversationId, userId, kind, CHAT_BUCKET, objectKey, fileName, mime, file.size, width, height]
    );
    return attachmentView(rows[0]);
  } catch (err) {
    await removeObjectQuietly(CHAT_BUCKET, objectKey);
    throw err;
  }
}

/**
 * GET /attachments/{id}/url?disposition= — chỉ thành viên hiện tại thấy được tệp:
 *   tệp đã gửi trong tin nhắn có created_at >= joined_at, hoặc tệp đang chờ do chính mình tải lên.
 */
export async function attachmentUrl(userId, attachmentId, { disposition, unlockToken }) {
  const { rows } = await query(
    `SELECT a.*, m.created_at AS message_created_at
       FROM attachments a LEFT JOIN messages m ON m.id = a.message_id
      WHERE a.id = $1 AND a.deleted_at IS NULL`,
    [attachmentId]
  );
  const att = rows[0];
  const notFound = () => errors.notFound('Không tìm thấy tệp');
  if (!att) throw notFound();
  let member;
  try {
    member = await loadMembership(att.conversation_id, userId);
  } catch {
    throw notFound();
  }
  if (att.message_id ? att.message_created_at < member.joined_at : att.uploader_id !== userId) throw notFound();
  if (!isUnlocked(member, unlockToken)) throw errors.conversationLocked();

  const ttl = config.minio.presignTtlSeconds;
  const url = await presignGet(att.bucket, att.object_key, {
    ttl,
    filename: att.original_name,
    inline: disposition !== 'attachment',
  });
  return { url, urlExpiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
}

/** Xóa tệp chờ quá 24 giờ (object MinIO + dòng CSDL). Trả về số tệp đã xóa. */
export async function cleanupOrphanAttachments({ batch = 500 } = {}) {
  // Xóa dòng trước (nguyên tử, bỏ qua dòng đang bị khóa bởi giao dịch gửi tin), rồi mới xóa object
  const { rows } = await query(
    `DELETE FROM attachments
      WHERE id IN (SELECT id FROM attachments
                    WHERE message_id IS NULL AND created_at < now() - make_interval(hours => $1)
                    ORDER BY created_at LIMIT $2
                    FOR UPDATE SKIP LOCKED)
        AND message_id IS NULL
      RETURNING bucket, object_key`,
    [ORPHAN_TTL_HOURS, batch]
  );
  await Promise.all(rows.map((r) => removeObjectQuietly(r.bucket, r.object_key)));
  return rows.length;
}

/** Chạy dọn dẹp mỗi giờ (lần đầu sau 1 phút). */
export function startAttachmentCleanup() {
  const run = () =>
    cleanupOrphanAttachments()
      .then((n) => n && console.log(`[cleanup] đã xóa ${n} tệp đính kèm chờ quá ${ORPHAN_TTL_HOURS} giờ`))
      .catch((err) => console.error('[cleanup] lỗi dọn tệp:', err.message));
  setTimeout(run, 60_000).unref();
  setInterval(run, 60 * 60 * 1000).unref();
}
