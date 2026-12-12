import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { withTransaction } from '../db.js';
import { errors } from '../lib/errors.js';
import { signUnlockToken } from '../lib/tokens.js';
import { verifyPassword } from './accounts.js';
import { loadMembership } from './conversations.js';

// Khóa cuộc trò chuyện bằng mã PIN 4 số (riêng cho từng thành viên).
//   - PIN lưu bcrypt. Không gian PIN chỉ 10.000 giá trị nên sai PIN_MAX_ATTEMPTS lần liên tiếp
//     sẽ khóa thử PIN_LOCK_MINUTES phút (429 PIN_TEMPORARILY_LOCKED + Retry-After).
//   - Đổi / tắt PIN đặt lại pin_set_at => mọi unlock token cũ mất hiệu lực.
//   - Lần sai được GHI vào CSDL rồi mới báo lỗi (không bị rollback cùng lỗi).

const PIN_BCRYPT_COST = 8;
const { pinMaxAttempts, pinLockMinutes } = config.auth;

function assertNotLockedOut(member) {
  const until = member.pin_locked_until ? new Date(member.pin_locked_until).getTime() : 0;
  if (until > Date.now()) throw errors.pinLocked(Math.ceil((until - Date.now()) / 1000));
}

/** Ghi nhận một lần sai; trả về lỗi cần ném (INVALID_PIN hoặc PIN_TEMPORARILY_LOCKED). */
async function registerFailure(db, member, wrongError = (remaining) => errors.invalidPin(remaining)) {
  const attempts = member.pin_failed_attempts + 1;
  if (attempts >= pinMaxAttempts) {
    await db.query(
      `UPDATE conversation_members
          SET pin_failed_attempts = 0, pin_locked_until = now() + make_interval(mins => $3)
        WHERE conversation_id = $1 AND user_id = $2`,
      [member.conversation_id, member.user_id, pinLockMinutes]
    );
    return errors.pinLocked(pinLockMinutes * 60);
  }
  await db.query(
    `UPDATE conversation_members SET pin_failed_attempts = $3 WHERE conversation_id = $1 AND user_id = $2`,
    [member.conversation_id, member.user_id, attempts]
  );
  return wrongError(pinMaxAttempts - attempts);
}

async function resetFailures(db, member) {
  if (member.pin_failed_attempts || member.pin_locked_until) {
    await db.query(
      `UPDATE conversation_members SET pin_failed_attempts = 0, pin_locked_until = NULL
        WHERE conversation_id = $1 AND user_id = $2`,
      [member.conversation_id, member.user_id]
    );
  }
}

/**
 * Chạy `fn(db, member)` trong transaction với dòng thành viên đã khóa FOR UPDATE.
 * `fn` trả về { error } để ghi nhận lần sai rồi mới ném lỗi sau khi COMMIT.
 */
async function withMember(conversationId, userId, fn) {
  const result = await withTransaction(async (db) => {
    const member = await loadMembership(conversationId, userId, db, { lock: true });
    return fn(db, member);
  });
  if (result?.error) throw result.error;
  return result;
}

/** PUT /conversations/{id}/pin { pin, currentPin? } */
export async function setPin(userId, conversationId, { pin, currentPin }) {
  const hash = await bcrypt.hash(pin, PIN_BCRYPT_COST);
  await withMember(conversationId, userId, async (db, member) => {
    if (member.pin_hash) {
      assertNotLockedOut(member);
      if (currentPin === undefined) {
        throw errors.validation([{ field: 'currentPin', message: 'Vui lòng nhập mã PIN hiện tại để đổi mã PIN' }]);
      }
      if (!(await bcrypt.compare(currentPin, member.pin_hash))) return { error: await registerFailure(db, member) };
    }
    await db.query(
      `UPDATE conversation_members
          SET pin_hash = $3, pin_set_at = now(), pin_failed_attempts = 0, pin_locked_until = NULL
        WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId, hash]
    );
    return null;
  });
}

/** POST /conversations/{id}/pin/verify { pin } -> { unlockToken, expiresAt } */
export async function verifyPin(userId, conversationId, pin) {
  return withMember(conversationId, userId, async (db, member) => {
    if (!member.pin_hash) {
      throw errors.validation([], 'Cuộc trò chuyện này chưa đặt mã PIN');
    }
    assertNotLockedOut(member);
    if (!(await bcrypt.compare(pin, member.pin_hash))) return { error: await registerFailure(db, member) };
    await resetFailures(db, member);
    const { token, expiresAt } = signUnlockToken({ userId, conversationId, pinSetAt: member.pin_set_at });
    return { unlockToken: token, expiresAt };
  });
}

/** POST /conversations/{id}/pin/disable { pin } | { password } */
export async function disablePin(userId, conversationId, { pin, password }) {
  await withMember(conversationId, userId, async (db, member) => {
    if (!member.pin_hash) {
      throw errors.validation([], 'Cuộc trò chuyện này chưa đặt mã PIN');
    }
    assertNotLockedOut(member);
    let ok;
    if (pin !== undefined) {
      ok = await bcrypt.compare(pin, member.pin_hash);
      if (!ok) return { error: await registerFailure(db, member) };
    } else {
      const { rows } = await db.query(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
      ok = await verifyPassword(password, rows[0]?.password_hash);
      if (!ok) {
        return {
          error: await registerFailure(db, member, () => errors.invalidCredentials(400, 'Mật khẩu xác nhận không đúng')),
        };
      }
    }
    await db.query(
      `UPDATE conversation_members
          SET pin_hash = NULL, pin_set_at = NULL, pin_failed_attempts = 0, pin_locked_until = NULL
        WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId]
    );
    return null;
  });
}
