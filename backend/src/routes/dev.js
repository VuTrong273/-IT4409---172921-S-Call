import { Router } from 'express';
import { query } from '../db.js';
import { asyncHandler } from '../lib/http.js';
import { createValidator } from '../lib/validation.js';

// GET /dev/emails: hộp thư giả lập. index.js đã chặn router này khi APP_ENV != development
// hoặc khi request đi qua Cloudflare Tunnel.
export const devRouter = Router();

devRouter.get(
  '/emails',
  asyncHandler(async (req, res) => {
    const v = createValidator();
    const to = req.query.to === undefined ? undefined : v.email(req.query.to, 'to');
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) v.fail('limit', 'limit phải từ 1 đến 100');
    v.done();
    const { rows } = await query(
      `SELECT id, to_email, template, subject, body, created_at FROM email_outbox
        WHERE ($1::citext IS NULL OR to_email = $1) ORDER BY id DESC LIMIT $2`,
      [to ?? null, limit]
    );
    res.json({
      items: rows.map((r) => ({
        id: r.id,
        to: r.to_email,
        template: r.template,
        subject: r.subject,
        body: r.body,
        createdAt: r.created_at.toISOString(),
      })),
    });
  })
);
