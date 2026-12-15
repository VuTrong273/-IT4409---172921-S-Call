import { Router } from 'express';
import { errors } from '../lib/errors.js';
import { asyncHandler, parsePagination } from '../lib/http.js';
import { clientInet } from '../lib/ip.js';
import { createValidator, isUuid, requireObjectBody } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as admin from '../services/admin.js';

// /admin/* — Admin và Super Admin (Super Admin kế thừa mọi quyền Admin). Một số route chỉ Super Admin.

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('admin', 'super_admin'));
const superOnly = requireRole('super_admin');

adminRouter.param('userId', (req, res, next, value) => {
  if (!isUuid(value)) return next(errors.notFound('Không tìm thấy người dùng'));
  req.params.userId = value.toLowerCase();
  next();
});

/** Giá trị query thuộc danh sách cho phép (undefined nếu không có). */
function oneOf(v, value, field, allowed) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !allowed.includes(value)) return v.fail(field, `${field} phải là một trong: ${allowed.join(', ')}`);
  return value;
}

function dateParam(v, value, field) {
  if (value === undefined || value === '') return undefined;
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  if (Number.isNaN(ms)) return v.fail(field, `${field} phải là thời điểm ISO 8601 (ví dụ 2026-12-01T00:00:00Z)`);
  return new Date(ms).toISOString();
}

// GET /admin/stats
adminRouter.get(
  '/stats',
  asyncHandler(async (req, res) => {
    res.json(await admin.getStats());
  })
);

// GET /admin/users?q=&role=&status=&from=&to=&sort=&page=&pageSize=
adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination(req.query);
    const v = createValidator();
    const q = req.query.q === undefined ? undefined : v.string(req.query.q, 'q', { required: false, max: 100, label: 'từ khóa' });
    const role = oneOf(v, req.query.role, 'role', admin.USER_ROLES);
    const status = oneOf(v, req.query.status, 'status', admin.USER_STATUSES);
    const sort = oneOf(v, req.query.sort, 'sort', admin.SORT_KEYS);
    const from = dateParam(v, req.query.from, 'from');
    const to = dateParam(v, req.query.to, 'to');
    if (from && to && from > to) v.fail('from', 'from phải trước hoặc bằng to');
    v.done();
    res.json(await admin.listUsers({ q: q || undefined, role, status, from, to, sort }, pagination));
  })
);

// GET /admin/users/{userId}
adminRouter.get(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    res.json(await admin.getUser(req.params.userId));
  })
);

// DELETE /admin/users/{userId}
adminRouter.delete(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    await admin.deleteUser(req.auth.userId, req.params.userId, clientInet(req));
    res.status(204).end();
  })
);

// POST /admin/users/{userId}/ban  { reason? }
adminRouter.post(
  '/users/:userId/ban',
  asyncHandler(async (req, res) => {
    const body = req.body === undefined || (req.body && Object.keys(req.body).length === 0) ? {} : requireObjectBody(req.body);
    const v = createValidator();
    const reason = v.string(body.reason, 'reason', { required: false, max: 500, label: 'lý do' });
    v.done();
    res.json(await admin.banUser(req.auth.userId, req.params.userId, reason || null, clientInet(req)));
  })
);

// POST /admin/users/{userId}/unban
adminRouter.post(
  '/users/:userId/unban',
  asyncHandler(async (req, res) => {
    res.json(await admin.unbanUser(req.auth.userId, req.params.userId, clientInet(req)));
  })
);

// ----- Chỉ Super Admin -----

// POST /admin/admins  (RegisterRequest)
adminRouter.post(
  '/admins',
  superOnly,
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const email = v.email(body.email);
    const username = v.username(body.username);
    const displayName = v.displayName(body.displayName);
    const password = v.newPassword(body.password, 'password');
    v.done();
    res.status(201).json(await admin.createAdmin(req.auth.userId, { email, username, displayName, password }, clientInet(req)));
  })
);

// DELETE /admin/admins/{userId}
adminRouter.delete(
  '/admins/:userId',
  superOnly,
  asyncHandler(async (req, res) => {
    await admin.deleteAdmin(req.auth.userId, req.params.userId, clientInet(req));
    res.status(204).end();
  })
);

// PUT /admin/admins/{userId}/password  { newPassword }
adminRouter.put(
  '/admins/:userId/password',
  superOnly,
  asyncHandler(async (req, res) => {
    const body = requireObjectBody(req.body);
    const v = createValidator();
    const newPassword = v.newPassword(body.newPassword);
    v.done();
    await admin.resetAdminPassword(req.auth.userId, req.params.userId, newPassword, clientInet(req));
    res.status(204).end();
  })
);

// GET /admin/audit-logs?action=&actorId=&from=&to=&page=&pageSize=  (Admin và Super Admin)
adminRouter.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination(req.query);
    const v = createValidator();
    const action = oneOf(v, req.query.action, 'action', admin.AUDIT_ACTIONS);
    let actorId;
    if (req.query.actorId !== undefined && req.query.actorId !== '') {
      if (isUuid(req.query.actorId)) actorId = req.query.actorId.toLowerCase();
      else v.fail('actorId', 'actorId phải là UUID hợp lệ');
    }
    const from = dateParam(v, req.query.from, 'from');
    const to = dateParam(v, req.query.to, 'to');
    if (from && to && from > to) v.fail('from', 'from phải trước hoặc bằng to');
    v.done();
    res.json(await admin.listAuditLogs({ action, actorId, from, to }, pagination));
  })
);
