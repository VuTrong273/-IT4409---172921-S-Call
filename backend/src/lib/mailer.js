import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { query } from '../db.js';

// Mọi email đều được ghi vào bảng `email_outbox`:
//   MAIL_MODE=dev  : không gửi SMTP, đánh dấu `sent` (xem qua GET /api/v1/dev/emails khi APP_ENV=development)
//   MAIL_MODE=smtp : gửi qua SMTP (Resend), cập nhật `sent` / `failed` (+ last_error)

const { mail } = config;
let transporter;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: mail.smtpHost,
      port: mail.smtpPort,
      secure: mail.smtpSecure,
      auth: mail.smtpUser ? { user: mail.smtpUser, pass: mail.smtpPass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  return transporter;
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Gửi lại một bản ghi outbox (dùng cho lần gửi đầu và job gửi lại). */
export async function deliverOutbox(row) {
  if (mail.mode !== 'smtp') {
    await query(`UPDATE email_outbox SET status = 'sent', attempts = attempts + 1, sent_at = now() WHERE id = $1`, [row.id]);
    return true;
  }
  try {
    await getTransporter().sendMail({
      from: mail.from,
      to: row.to_email,
      subject: row.subject,
      text: row.body,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;white-space:pre-line">${escapeHtml(row.body)}</div>`,
    });
    await query(
      `UPDATE email_outbox SET status = 'sent', attempts = attempts + 1, sent_at = now(), last_error = NULL WHERE id = $1`,
      [row.id]
    );
    return true;
  } catch (err) {
    console.error(`[mail] gửi email #${row.id} thất bại:`, err.message);
    await query(
      `UPDATE email_outbox SET status = 'failed', attempts = attempts + 1, last_error = $2 WHERE id = $1`,
      [row.id, String(err.message).slice(0, 1000)]
    );
    return false;
  }
}

/**
 * Ghi email vào outbox rồi gửi NỀN (không chờ SMTP) để thời gian phản hồi API không tiết lộ
 * tài khoản có tồn tại hay không và không phụ thuộc tốc độ của nhà cung cấp SMTP.
 */
export async function queueEmail({ to, template, subject, body, payload = {} }) {
  const { rows } = await query(
    `INSERT INTO email_outbox (to_email, template, subject, body, payload)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, to_email, subject, body`,
    [to, template, subject, body, JSON.stringify(payload)]
  );
  deliverOutbox(rows[0]).catch((err) => console.error('[mail] lỗi outbox:', err.message));
  return rows[0].id;
}

export const formatVnTime = (date = new Date()) =>
  date.toLocaleString('vi-VN', { timeZone: process.env.TZ || 'Asia/Ho_Chi_Minh', hour12: false });
