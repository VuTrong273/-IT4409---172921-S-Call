// Smoke test Chặng 7: Quản trị (Admin / Super Admin).
//   Chạy: node tests/stage7.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định)
//   SUPER=1: chạy thêm phần Super Admin (đăng nhập `superadmin` sẽ gửi email cảnh báo => CHỈ dùng khi server chạy MAIL_MODE=dev).
// Chỉ khóa / xóa tài khoản tester mới tạo. Tài khoản mẫu chỉ ĐỌC hoặc kiểm tra bị từ chối (không thay đổi gì).
import crypto from 'node:crypto';
import { call, check, login, openSocket, section, summary, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Matkhau123';
const uuid = () => crypto.randomUUID();
const DELETED_NAME = 'Người dùng đã xóa';

async function register(tag, displayName) {
  const username = `s7${tag}_${suffix}`;
  const body = { email: `${username}@example.com`, username, displayName, password: PASSWORD };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken, username, email: body.email, displayName };
}
async function befriend(x, y) {
  const r = await call('POST', '/friend-requests', { token: x.token, body: { receiverId: y.id } });
  const a = await call('POST', `/friend-requests/${r.data.id}/accept`, { token: y.token });
  return a.data.conversationId;
}
async function request(sock, type, data, timeout = 3000) {
  const requestId = uuid();
  sock.send(type, data, requestId);
  return withTimeout(sock.next((m) => m.requestId === requestId, timeout), timeout + 500);
}
const waitEvent = (sock, match, timeout = 3000) => withTimeout(sock.next(match, timeout), timeout + 500);

section('Chuẩn bị');
const T1 = await register('t1', 'S7 Một');
const T2 = await register('t2', 'S7 Hai');
const T3 = await register('t3', 'S7 Ba');
const T4 = await register('t4', 'S7 Bốn');
const c12 = await befriend(T1, T2);
const c23 = await befriend(T2, T3);
const c24 = await befriend(T2, T4);
await befriend(T3, T4);
const grp = await call('POST', '/conversations', { token: T4.token, body: { type: 'group', name: 'Nhóm S7', memberIds: [T2.id, T3.id] } });
const sent = await call('POST', `/conversations/${c24}/messages`, { token: T4.token, body: { type: 'text', content: 'Tin của T4 trước khi bị xóa', clientMessageId: uuid() } });
check('Tạo 4 tester, bạn bè, nhóm do T4 làm Trưởng nhóm, T4 đã nhắn tin', c12 && c23 && c24 && grp.status === 201 && sent.status === 201, [grp.status, sent.status]);
const adm = await login('admin');
const at = adm.tokens.accessToken;
check('Đăng nhập admin (seed)', adm.user.role === 'admin');

section('Phân quyền /admin/*');
check('Không token -> 401', (await call('GET', '/admin/stats')).status === 401);
check('User thường -> 403', (await call('GET', '/admin/stats', { token: T1.token })).status === 403);
check('User thường GET /admin/users -> 403', (await call('GET', '/admin/users', { token: T1.token })).status === 403);
check('Admin POST /admin/admins -> 403 (chỉ Super Admin)', (await call('POST', '/admin/admins', { token: at, body: { email: `x_${suffix}@example.com`, username: `x_${suffix}`, displayName: 'X', password: PASSWORD } })).status === 403);
check('User thường GET /admin/audit-logs -> 403', (await call('GET', '/admin/audit-logs', { token: T1.token })).status === 403);
check('Admin PUT /admin/admins/{id}/password -> 403', (await call('PUT', `/admin/admins/${adm.user.id}/password`, { token: at, body: { newPassword: 'Matkhau456' } })).status === 403);

section('GET /admin/stats');
{
  const s = await call('GET', '/admin/stats', { token: at });
  const keys = ['totalUsers', 'onlineUsers', 'totalGroups', 'totalMessages', 'totalFiles', 'storageBytes'];
  check('200 với đủ 6 số liệu (số nguyên ≥ 0)', s.status === 200 && keys.every((k) => Number.isInteger(s.data[k]) && s.data[k] >= 0), s.data);
  const counts = await Promise.all(
    ['active', 'banned', 'deactivated'].map((st) => call('GET', `/admin/users?role=user&status=${st}&pageSize=1`, { token: at }))
  );
  const sum = counts.reduce((n, r) => n + r.data.totalItems, 0);
  check('totalUsers = số user active + banned + deactivated (không tính đã xóa)', s.data.totalUsers === sum, [s.data.totalUsers, sum]);

  const sock = await openSocket(T1.token);
  await sock.next('connection.ready');
  const s2 = await call('GET', '/admin/stats', { token: at });
  check('T1 kết nối WebSocket -> onlineUsers tăng', s2.data.onlineUsers >= s.data.onlineUsers + 1, [s.data.onlineUsers, s2.data.onlineUsers]);
  sock.ws.close();
  await sock.closed;
  const s3 = await call('GET', '/admin/stats', { token: at });
  check('T1 đóng kết nối -> onlineUsers giảm lại', s3.data.onlineUsers === s2.data.onlineUsers - 1, [s2.data.onlineUsers, s3.data.onlineUsers]);
}

section('GET /admin/users');
{
  const r = await call('GET', '/admin/users?q=minh', { token: at });
  check('q=minh (username) -> có minhanh, PageMeta', r.status === 200 && r.data.items.some((u) => u.username === 'minhanh') && Number.isInteger(r.data.totalItems), r.data);
  const u = r.data.items.find((x) => x.username === 'minhanh');
  check('AdminUser có email, role, status, isOnline, lastSeenAt, bannedAt, banReason, deletedAt', u && 'email' in u && 'isOnline' in u && 'lastSeenAt' in u && 'bannedAt' in u && 'banReason' in u && 'deletedAt' in u, u);
  const byEmail = await call('GET', `/admin/users?q=${encodeURIComponent(T3.email.toUpperCase())}`, { token: at });
  check('Tìm theo email (không phân biệt hoa thường)', byEmail.data.items.length === 1 && byEmail.data.items[0].id === T3.id, byEmail.data);
  const byName = await call('GET', `/admin/users?q=${encodeURIComponent('S7 B')}`, { token: at });
  check('Tìm theo họ tên (chuỗi con)', byName.data.items.some((x) => x.id === T3.id) && byName.data.items.some((x) => x.id === T4.id), byName.data.items.map((x) => x.displayName));
  check('q có ký tự % được hiểu là chữ', (await call('GET', '/admin/users?q=%25%25%25', { token: at })).data.totalItems === 0);
  const admins = await call('GET', '/admin/users?role=admin', { token: at });
  check('role=admin chỉ trả Admin', admins.data.items.length >= 1 && admins.data.items.every((x) => x.role === 'admin'), admins.data.items.map((x) => x.role));
  const banned = await call('GET', '/admin/users?status=banned&role=user', { token: at });
  const qk = banned.data.items.find((x) => x.username === 'quockhanh');
  check('status=banned có quockhanh (seed) kèm bannedAt, banReason', qk && qk.status === 'banned' && qk.bannedAt && qk.banReason, qk);
  const asc = (await call('GET', `/admin/users?q=${suffix}&sort=username`, { token: at })).data.items.map((x) => x.username);
  const dsc = (await call('GET', `/admin/users?q=${suffix}&sort=-username`, { token: at })).data.items.map((x) => x.username);
  check('sort=username / -username đúng thứ tự (t1..t4)', asc.join() === [T1, T2, T3, T4].map((t) => t.username).join() && dsc.join() === [...asc].reverse().join(), [asc, dsc]);
  const desc = await call('GET', `/admin/users?q=${suffix}&sort=-createdAt&pageSize=2&page=2`, { token: at });
  check('Phân trang page=2&pageSize=2 (mới -> cũ) -> T2, T1', desc.data.items.map((x) => x.id).join() === [T2.id, T1.id].join() && desc.data.totalPages === 2, desc.data.items.map((x) => x.username));
  check('sort sai -> 400', (await call('GET', '/admin/users?sort=email', { token: at })).status === 400);
  check('role sai -> 400', (await call('GET', '/admin/users?role=root', { token: at })).status === 400);
  check('pageSize=101 -> 400', (await call('GET', '/admin/users?pageSize=101', { token: at })).status === 400);

  const one = await call('GET', `/admin/users/${T1.id}`, { token: at });
  check('GET /admin/users/{id} -> AdminUser', one.status === 200 && one.data.id === T1.id && one.data.email === T1.email && one.data.status === 'active', one.data);
  check('GET /admin/users/{id} không tồn tại -> 404', (await call('GET', `/admin/users/${uuid()}`, { token: at })).status === 404);
  check('GET /admin/users/{id} id sai -> 404', (await call('GET', '/admin/users/abc', { token: at })).status === 404);
}

section('Khóa tài khoản (T1 đang online, bạn T2 đang online)');
{
  const s1 = await openSocket(T1.token);
  const s2 = await openSocket(T2.token);
  await s1.next('connection.ready');
  await s2.next('connection.ready');
  const long = await call('POST', `/admin/users/${T1.id}/ban`, { token: at, body: { reason: 'x'.repeat(501) } });
  check('reason > 500 ký tự -> 400', long.status === 400, long.status);
  const r = await call('POST', `/admin/users/${T1.id}/ban`, { token: at, body: { reason: '  Spam tin nhắn  ' } });
  check('POST /ban -> 200 AdminUser banned, bannedAt, banReason đã trim', r.status === 200 && r.data.status === 'banned' && r.data.bannedAt && r.data.banReason === 'Spam tin nhắn' && r.data.isOnline === false, r.data);
  const term = await waitEvent(s1, 'session.terminated');
  check('T1 nhận session.terminated (banned)', term?.data.reason === 'banned', term);
  const closed = await withTimeout(s1.closed, 3000);
  check('Kết nối của T1 bị đóng mã 4002', closed?.code === 4002, closed);
  const off = await waitEvent(s2, (m) => m.type === 'presence.updated' && m.data.userId === T1.id && m.data.isOnline === false);
  check('Bạn bè (T2) thấy T1 offline ngay', off, off);
  const old = await call('GET', '/users/me', { token: T1.token });
  check('Access token cũ của T1 bị từ chối', old.status === 401 || old.status === 403, old.status);
  const lg = await call('POST', '/auth/login', { body: { identifier: T1.username, password: PASSWORD } });
  check('T1 đăng nhập -> 403 ACCOUNT_BANNED', lg.status === 403 && lg.data.code === 'ACCOUNT_BANNED', lg.data);
  const again = await call('POST', `/admin/users/${T1.id}/ban`, { token: at });
  check('Khóa lần 2 -> 409 INVALID_STATE', again.status === 409 && again.data.code === 'INVALID_STATE', again.data);
  const banAdmin = await call('POST', `/admin/users/${adm.user.id}/ban`, { token: at });
  check('Khóa Admin -> 403', banAdmin.status === 403, banAdmin.status);
  const sa = (await call('GET', '/admin/users?role=super_admin', { token: at })).data.items[0];
  const banSuper = await call('POST', `/admin/users/${sa.id}/ban`, { token: at });
  check('Khóa Super Admin -> 403, tài khoản không đổi', banSuper.status === 403 && (await call('GET', `/admin/users/${sa.id}`, { token: at })).data.status === 'active', banSuper.status);
  check('Khóa người không tồn tại -> 404', (await call('POST', `/admin/users/${uuid()}/ban`, { token: at })).status === 404);

  const un = await call('POST', `/admin/users/${T1.id}/unban`, { token: at });
  check('POST /unban -> 200 active, bannedAt/banReason = null', un.status === 200 && un.data.status === 'active' && un.data.bannedAt === null && un.data.banReason === null, un.data);
  const un2 = await call('POST', `/admin/users/${T1.id}/unban`, { token: at });
  check('Mở khóa lần 2 -> 409 INVALID_STATE', un2.status === 409 && un2.data.code === 'INVALID_STATE', un2.data);
  const lg2 = await call('POST', '/auth/login', { body: { identifier: T1.username, password: PASSWORD } });
  check('T1 đăng nhập lại được sau khi mở khóa', lg2.status === 200, lg2.status);
  s2.ws.close();
}

section('Khóa tài khoản đang trong cuộc gọi (T2 gọi T3)');
{
  const s2 = await openSocket(T2.token);
  const s3 = await openSocket(T3.token);
  await s2.next('connection.ready');
  await s3.next('connection.ready');
  const id = (await request(s2, 'call.invite', { conversationId: c23, callType: 'voice' }))?.data?.callId;
  await waitEvent(s3, (m) => m.type === 'call.incoming' && m.data.callId === id);
  await request(s3, 'call.accept', { callId: id });
  await call('POST', `/admin/users/${T3.id}/ban`, { token: at });
  const ended = await waitEvent(s2, (m) => m.type === 'call.ended' && m.data.callId === id, 2000);
  check('Cuộc gọi kết thúc ngay (không chờ 10 s): ended / disconnected', ended?.data.status === 'ended' && ended.data.endReason === 'disconnected', ended?.data);
  await call('POST', `/admin/users/${T3.id}/unban`, { token: at });
  s2.ws.close();
  s3.ws.close();
}

section('Xóa tài khoản (xóa mềm + ẩn danh)');
{
  const s2 = await openSocket(T2.token);
  await s2.next('connection.ready');
  check('Xóa Admin qua /admin/users -> 403', (await call('DELETE', `/admin/users/${adm.user.id}`, { token: at })).status === 403);

  const del = await call('DELETE', `/admin/users/${T4.id}`, { token: at });
  check('DELETE /admin/users/{T4} -> 204', del.status === 204, del.data);
  const u = (await call('GET', `/admin/users/${T4.id}`, { token: at })).data;
  const hex = T4.id.replace(/-/g, '');
  check(
    'Ẩn danh đúng mẫu seed: deleted_<id>, @deleted.invalid, "Người dùng đã xóa", không ảnh, không bio',
    u.status === 'deleted' && u.deletedAt && u.username === `deleted_${hex}` && u.email === `deleted_${hex}@deleted.invalid` &&
      u.displayName === DELETED_NAME && u.avatarUrl === null && u.bio === null,
    u
  );
  const removed = await waitEvent(s2, (m) => m.type === 'friend.removed' && m.data.userId === T4.id);
  check('Bạn bè (T2) nhận friend.removed', removed);
  const left = await waitEvent(s2, (m) => m.type === 'conversation.member.removed' && m.data.conversationId === grp.data.id);
  check('Nhóm: T4 rời nhóm, chuyển Trưởng nhóm cho người khác', left?.data.userId === T4.id && left.data.reason === 'left' && [T2.id, T3.id].includes(left.data.newAdminId), left?.data);
  const lg = await call('POST', '/auth/login', { body: { identifier: T4.username, password: PASSWORD } });
  check('Đăng nhập bằng username cũ -> 401', lg.status === 401, lg.status);
  check('Access token cũ của T4 -> 401', (await call('GET', '/users/me', { token: T4.token })).status === 401);
  const msgs = await call('GET', `/conversations/${c24}/messages`, { token: T2.token });
  const m = msgs.data.items?.find((x) => x.content === 'Tin của T4 trước khi bị xóa');
  check('Tin nhắn cũ vẫn còn, người gửi hiển thị "Người dùng đã xóa"', m && m.sender.displayName === DELETED_NAME && m.sender.avatarUrl === null, m?.sender);
  const members = await call('GET', `/conversations/${grp.data.id}/members`, { token: T2.token });
  check('T4 không còn trong danh sách thành viên nhóm', members.status === 200 && !JSON.stringify(members.data).includes(T4.id), members.data);
  check('Bạn bè của T2 không còn T4', !(await call('GET', '/friends', { token: T2.token })).data.items.some((f) => f.id === T4.id));
  check('Xóa lần 2 -> 404', (await call('DELETE', `/admin/users/${T4.id}`, { token: at })).status === 404);
  check('Khóa tài khoản đã xóa -> 404', (await call('POST', `/admin/users/${T4.id}/ban`, { token: at })).status === 404);
  const st = await call('GET', `/admin/users?status=deleted&q=deleted_${hex}`, { token: at });
  check('Lọc status=deleted tìm thấy T4', st.data.items.length === 1, st.data);
  s2.ws.close();
}

section('Nhật ký thao tác (Admin xem được)');
{
  const logs = await call('GET', `/admin/audit-logs?actorId=${adm.user.id}&pageSize=100`, { token: at });
  const items = logs.data.items ?? [];
  check('Admin GET /admin/audit-logs -> 200, mới -> cũ', logs.status === 200 && items.every((x, i) => i === 0 || x.createdAt <= items[i - 1].createdAt), logs.data);
  check('Thấy user.ban, user.unban (T1) và user.delete (T4) do chính Admin thực hiện',
    ['user.ban', 'user.unban'].every((a) => items.some((x) => x.action === a && x.target?.id === T1.id && x.actor.id === adm.user.id)) &&
      items.some((x) => x.action === 'user.delete' && x.target?.id === T4.id), items.length);
  const f = await call('GET', `/admin/audit-logs?action=user.ban&actorId=${adm.user.id}`, { token: at });
  check('Admin lọc theo action + actorId', f.status === 200 && f.data.items.length >= 1 && f.data.items.every((x) => x.action === 'user.ban' && x.actor.id === adm.user.id), f.data);
}

if (process.env.SUPER) {
  section('Super Admin (SUPER=1, server MAIL_MODE=dev)');
  const sa = await login('superadmin');
  const st = sa.tokens.accessToken;
  check('Đăng nhập superadmin', sa.user.role === 'super_admin');
  check('Super Admin kế thừa quyền Admin (GET /admin/stats)', (await call('GET', '/admin/stats', { token: st })).status === 200);

  const body = { email: `s7adm_${suffix}@example.com`, username: `s7adm_${suffix}`, displayName: 'Admin S7', password: PASSWORD };
  const miss = await call('POST', '/admin/admins', { token: st, body: { email: body.email } });
  check('Thiếu trường -> 400 kèm details', miss.status === 400 && miss.data.details?.length >= 3, miss.data);
  const created = await call('POST', '/admin/admins', { token: st, body });
  const na = created.data;
  check('POST /admin/admins -> 201 AdminUser role=admin', created.status === 201 && na.role === 'admin' && na.username === body.username && na.status === 'active', na);
  const dup = await call('POST', '/admin/admins', { token: st, body: { ...body, email: `khac_${suffix}@example.com` } });
  check('Trùng username -> 409 USERNAME_TAKEN', dup.status === 409 && dup.data.code === 'USERNAME_TAKEN', dup.data);
  const dupMail = await call('POST', '/admin/admins', { token: st, body: { ...body, username: `khac_${suffix}` } });
  check('Trùng email -> 409 EMAIL_TAKEN', dupMail.status === 409 && dupMail.data.code === 'EMAIL_TAKEN', dupMail.data);
  const naLogin = await login(body.username, PASSWORD);
  check('Admin mới đăng nhập được và có quyền quản trị', naLogin.user.role === 'admin' && (await call('GET', '/admin/stats', { token: naLogin.tokens.accessToken })).status === 200);
  check('Admin mới không tạo được Admin -> 403', (await call('POST', '/admin/admins', { token: naLogin.tokens.accessToken, body })).status === 403);

  const weak = await call('PUT', `/admin/admins/${na.id}/password`, { token: st, body: { newPassword: 'abc' } });
  check('Mật khẩu yếu -> 400', weak.status === 400, weak.data);
  const pw = await call('PUT', `/admin/admins/${na.id}/password`, { token: st, body: { newPassword: 'Matkhau456' } });
  check('PUT /admin/admins/{id}/password -> 204 (không cần OTP)', pw.status === 204, pw.data);
  check('Session cũ của Admin đó bị thu hồi -> 401', (await call('GET', '/admin/stats', { token: naLogin.tokens.accessToken })).status === 401);
  check('Mật khẩu cũ không dùng được', (await call('POST', '/auth/login', { body: { identifier: body.username, password: PASSWORD } })).status === 401);
  check('Đăng nhập bằng mật khẩu mới', (await call('POST', '/auth/login', { body: { identifier: body.username, password: 'Matkhau456' } })).status === 200);
  check('Đổi mật khẩu user qua /admin/admins -> 403', (await call('PUT', `/admin/admins/${T1.id}/password`, { token: st, body: { newPassword: 'Matkhau456' } })).status === 403);
  check('Xóa user qua /admin/admins -> 403', (await call('DELETE', `/admin/admins/${T1.id}`, { token: st })).status === 403);
  check('Tự xóa chính mình -> 403', (await call('DELETE', `/admin/admins/${sa.user.id}`, { token: st })).status === 403);

  const del = await call('DELETE', `/admin/admins/${na.id}`, { token: st });
  check('DELETE /admin/admins/{id} -> 204', del.status === 204, del.data);
  check('Admin đã xóa không đăng nhập được', (await call('POST', '/auth/login', { body: { identifier: body.username, password: 'Matkhau456' } })).status === 401);
  check('Xóa lần 2 -> 404', (await call('DELETE', `/admin/admins/${na.id}`, { token: st })).status === 404);

  const logs = await call('GET', '/admin/audit-logs?pageSize=100', { token: st });
  const items = logs.data.items ?? [];
  check('GET /admin/audit-logs -> 200, mới -> cũ', logs.status === 200 && items.every((x, i) => i === 0 || x.createdAt <= items[i - 1].createdAt), logs.status);
  const ban = items.find((x) => x.action === 'user.ban' && x.target?.id === T1.id);
  check('Có user.ban: actor = admin, target = T1, metadata.reason, createdAt', ban && ban.actor.id === adm.user.id && ban.metadata.reason === 'Spam tin nhắn' && ban.createdAt && 'ipAddress' in ban, ban);
  check('Có user.unban, user.delete', items.some((x) => x.action === 'user.unban' && x.target?.id === T1.id) && items.some((x) => x.action === 'user.delete' && x.target?.id === T4.id));
  check('user.delete: target đã ẩn danh', items.find((x) => x.action === 'user.delete' && x.target?.id === T4.id)?.target.displayName === DELETED_NAME);
  check('Có admin.create, admin.password_reset, admin.delete (actor = superadmin)', ['admin.create', 'admin.password_reset', 'admin.delete'].every((a) => items.some((x) => x.action === a && x.target?.id === na.id && x.actor.id === sa.user.id)));
  check('admin.delete giữ username cũ trong metadata', items.find((x) => x.action === 'admin.delete' && x.target?.id === na.id)?.metadata.username === body.username);
  check('Có auth.super_admin_login (không có target)', items.some((x) => x.action === 'auth.super_admin_login' && x.target === null));
  const f = await call('GET', `/admin/audit-logs?action=user.ban&actorId=${adm.user.id}`, { token: st });
  check('Lọc action + actorId', f.status === 200 && f.data.items.length >= 1 && f.data.items.every((x) => x.action === 'user.ban' && x.actor.id === adm.user.id), f.data.items?.length);
  const future = await call('GET', `/admin/audit-logs?from=${encodeURIComponent(new Date(Date.now() + 3600e3).toISOString())}`, { token: st });
  check('Lọc from (tương lai) -> rỗng', future.data.totalItems === 0, future.data);
  const p = await call('GET', '/admin/audit-logs?pageSize=2&page=2', { token: st });
  check('Phân trang nhật ký', p.data.items.length === 2 && p.data.page === 2, p.data);
  check('action sai -> 400', (await call('GET', '/admin/audit-logs?action=user.hack', { token: st })).status === 400);
  check('actorId sai -> 400', (await call('GET', '/admin/audit-logs?actorId=abc', { token: st })).status === 400);
  check('from > to -> 400', (await call('GET', '/admin/audit-logs?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z', { token: st })).status === 400);
} else {
  console.log('\n(bỏ qua phần Super Admin: đặt SUPER=1 khi server chạy MAIL_MODE=dev)');
}

summary();
