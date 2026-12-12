import { config } from './config.js';
import { query } from './db.js';
import { deliverOutbox } from './lib/mailer.js';
import { cleanupOrphanAttachments } from './services/attachments.js';

// Job chạy nền (backend chạy MỘT instance nên không cần khóa phân tán).
//   - Mỗi job không chạy chồng: lượt sau chỉ được hẹn giờ khi lượt trước đã xong.
//   - stopJobs() khi tắt êm: hủy hẹn giờ và chờ các lượt đang chạy xong.

const MAX_EMAIL_ATTEMPTS = 3;

/** Gửi lại email lỗi (tối đa 3 lần) và email kẹt `pending` (tiến trình bị dừng trước khi gửi). */
async function retryEmails() {
  // Email OTP quá hạn thì gửi lại cũng vô ích; email khác giữ tối đa 24 giờ
  const { rows } = await query(
    `SELECT id, to_email, subject, body FROM email_outbox
      WHERE attempts < $1
        AND (status = 'failed' OR (status = 'pending' AND created_at < now() - interval '1 minute'))
        AND created_at > now() - CASE WHEN template = 'password_reset_otp'
                                      THEN make_interval(mins => $2) ELSE interval '24 hours' END
      ORDER BY created_at LIMIT 50`,
    [MAX_EMAIL_ATTEMPTS, config.auth.otpTtlMinutes]
  );
  let sent = 0;
  for (const row of rows) if (await deliverOutbox(row)) sent += 1;
  return rows.length ? `gửi lại ${sent}/${rows.length} email` : null;
}

/** Dọn session hết hạn (quá 1 ngày) và OTP hết hạn. Session bị thu hồi nhưng chưa hết hạn được giữ để phát hiện dùng lại refresh token. */
async function cleanupExpired() {
  const sessions = await query(`DELETE FROM user_sessions WHERE expires_at < now() - interval '1 day'`);
  const otps = await query(`DELETE FROM password_reset_otps WHERE expires_at < now() - interval '1 day'`);
  return sessions.rowCount || otps.rowCount ? `xóa ${sessions.rowCount} session, ${otps.rowCount} OTP hết hạn` : null;
}

async function cleanupAttachments() {
  const n = await cleanupOrphanAttachments();
  return n ? `xóa ${n} tệp đính kèm chờ quá 24 giờ` : null;
}

const JOBS = [
  { name: 'email', run: retryEmails, firstMs: 30_000, everyMs: 2 * 60_000 },
  { name: 'cleanup-auth', run: cleanupExpired, firstMs: 60_000, everyMs: 60 * 60_000 },
  { name: 'cleanup-files', run: cleanupAttachments, firstMs: 60_000, everyMs: 60 * 60_000 },
];

const state = new Map(); // name -> { timer, running: Promise | null }
let stopped = false;

function schedule(job, delay) {
  const s = state.get(job.name);
  s.timer = setTimeout(async () => {
    if (stopped) return;
    s.running = job
      .run()
      .then((summary) => summary && console.log(`[job:${job.name}] ${summary}`))
      .catch((err) => console.error(`[job:${job.name}] lỗi:`, err.message))
      .finally(() => {
        s.running = null;
        if (!stopped) schedule(job, job.everyMs);
      });
  }, delay);
  s.timer.unref();
}

export function startJobs() {
  stopped = false;
  for (const job of JOBS) {
    state.set(job.name, { timer: null, running: null });
    schedule(job, job.firstMs);
  }
}

export async function stopJobs() {
  stopped = true;
  for (const s of state.values()) clearTimeout(s.timer);
  await Promise.all([...state.values()].map((s) => s.running).filter(Boolean));
}

/** Chạy ngay một job theo tên (dùng cho kiểm thử). */
export const runJobNow = (name) => JOBS.find((j) => j.name === name)?.run();
