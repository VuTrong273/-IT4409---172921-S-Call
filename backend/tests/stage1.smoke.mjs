// Smoke test Chặng 1: Auth + Users + WebSocket lõi.
//   Yêu cầu: backend chạy với APP_ENV=development, MAIL_MODE=dev (để đọc debugOtp và /dev/emails).
//   Chạy: node tests/stage1.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định)
// Test tạo tài khoản mới tester_<ngẫu nhiên>@example.com; không thay đổi dữ liệu của tài khoản mẫu.
import { API, call, check, connectWithTicket, login, openSocket, PASSWORD, section, sleep, summary, TINY_PNG, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const tester = { email: `tester_${suffix}@example.com`, username: `tester_${suffix}`, displayName: 'Tester Một', password: 'Matkhau123' };

section('Health');
{
  const r = await call('GET', '/health');
  check('GET /health = 200 ok', r.status === 200 && r.data.status === 'ok', r.data);
}

section('Đăng nhập (AUTH-05..09)');
const minhanh = await login('minhanh');
check('Đăng nhập bằng username trả tokens + user', minhanh.tokens?.accessToken && minhanh.tokens.tokenType === 'Bearer' && minhanh.user?.username === 'minhanh', minhanh);
check('user có avatarUrl tuyệt đối', minhanh.user.avatarUrl?.startsWith('http'), minhanh.user);
{
  const r = await call('POST', '/auth/login', { body: { identifier: 'MinhAnh@SCALL.local', password: PASSWORD } });
  check('Đăng nhập bằng email (không phân biệt hoa thường)', r.status === 200, r.data);
  const wrong = await call('POST', '/auth/login', { body: { identifier: 'minhanh', password: 'saimatkhau1' } });
  check('Sai mật khẩu -> 401 INVALID_CREDENTIALS', wrong.status === 401 && wrong.data.code === 'INVALID_CREDENTIALS', wrong.data);
  const none = await call('POST', '/auth/login', { body: { identifier: 'khongco', password: 'abc' } });
  check('Không tồn tại -> 401 cùng thông báo', none.status === 401 && none.data.message === wrong.data.message, none.data);
  const banned = await call('POST', '/auth/login', { body: { identifier: 'quockhanh', password: PASSWORD } });
  check('Tài khoản bị khóa -> 403 ACCOUNT_BANNED', banned.status === 403 && banned.data.code === 'ACCOUNT_BANNED', banned.data);
  const empty = await call('POST', '/auth/login', { body: {} });
  check('Thiếu trường -> 400 VALIDATION_ERROR', empty.status === 400 && empty.data.code === 'VALIDATION_ERROR', empty.data);
  const sqli = await call('POST', '/auth/login', { body: { identifier: "' OR '1'='1", password: "' OR '1'='1" } });
  check("SQL injection -> 401 (NFR-17)", sqli.status === 401, sqli.data);
}

section('Xác thực token (AUTH-23/24)');
{
  const no = await call('GET', '/users/me');
  check('Không token -> 401 UNAUTHORIZED', no.status === 401 && no.data.code === 'UNAUTHORIZED', no.data);
  const t = minhanh.tokens.accessToken;
  const tampered = t.slice(0, -2) + (t.at(-2) === 'a' ? 'b' : 'a') + t.at(-1);
  const bad = await call('GET', '/users/me', { token: tampered });
  check('Token bị sửa -> 401', bad.status === 401, bad.data);
  const me = await call('GET', '/users/me', { token: t });
  check('GET /users/me', me.status === 200 && me.data.email === 'minhanh@scall.local' && me.data.role === 'user', me.data);
}

section('Đăng ký (AUTH-01..04)');
let tk;
{
  const r = await call('POST', '/auth/register', { body: tester });
  check('Đăng ký -> 201 + đăng nhập luôn', r.status === 201 && r.data.tokens?.refreshToken && r.data.user.username === tester.username, r.data);
  tk = r.data.tokens;
  const dupU = await call('POST', '/auth/register', { body: { ...tester, email: `x_${suffix}@example.com` } });
  check('Trùng username -> 409 USERNAME_TAKEN', dupU.status === 409 && dupU.data.code === 'USERNAME_TAKEN', dupU.data);
  const dupE = await call('POST', '/auth/register', { body: { ...tester, username: `x_${suffix}`, email: tester.email.toUpperCase() } });
  check('Trùng email (hoa/thường) -> 409 EMAIL_TAKEN', dupE.status === 409 && dupE.data.code === 'EMAIL_TAKEN', dupE.data);
  const bad = await call('POST', '/auth/register', { body: { email: 'abc', username: 'a b', displayName: '', password: '123' } });
  check('Sai định dạng -> 400 kèm details cho 4 trường', bad.status === 400 && bad.data.details?.length === 4, bad.data);
  const demo = await call('POST', '/auth/register', { body: { ...tester, username: `y_${suffix}`, email: `y_${suffix}@scall.local` } });
  check('Email tên miền tài khoản mẫu -> 400', demo.status === 400, demo.data);
}

section('Hồ sơ (AUTH-12..14)');
{
  const r = await call('PATCH', '/users/me', { token: tk.accessToken, body: { displayName: '  Tester Hai  ', bio: 'Xin chào <b>bạn</b>' } });
  check('PATCH /users/me', r.status === 200 && r.data.displayName === 'Tester Hai' && r.data.bio === 'Xin chào <b>bạn</b>', r.data);
  const empty = await call('PATCH', '/users/me', { token: tk.accessToken, body: {} });
  check('PATCH rỗng -> 400', empty.status === 400, empty.data);
  const clear = await call('PATCH', '/users/me', { token: tk.accessToken, body: { bio: '' } });
  check('bio rỗng -> null', clear.status === 200 && clear.data.bio === null, clear.data);

  const form = new FormData();
  form.append('file', new Blob([TINY_PNG], { type: 'image/png' }), 'a.png');
  const up = await call('PUT', '/users/me/avatar', { token: tk.accessToken, form });
  check('PUT avatar PNG -> 200 avatarUrl mới', up.status === 200 && /\/avatars\/users\/.+\.png$/.test(up.data.avatarUrl ?? ''), up.data);
  if (up.data?.avatarUrl) {
    const key = up.data.avatarUrl.split('/avatars/')[1];
    const obj = await fetch(`${process.env.MINIO_URL ?? 'http://localhost:9000'}/avatars/${key}`);
    check('Object có trong bucket avatars (đọc công khai)', obj.status === 200 && obj.headers.get('content-type') === 'image/png', obj.status);
  }
  const fake = new FormData();
  fake.append('file', new Blob(['MZ not an image'], { type: 'image/png' }), 'virus.png');
  const bad = await call('PUT', '/users/me/avatar', { token: tk.accessToken, form: fake });
  check('Tệp giả ảnh -> 415 UNSUPPORTED_FILE_TYPE', bad.status === 415 && bad.data.code === 'UNSUPPORTED_FILE_TYPE', bad.data);
  const big = new FormData();
  big.append('file', new Blob([TINY_PNG, Buffer.alloc(6 * 1024 * 1024)], { type: 'image/png' }), 'big.png');
  const tooBig = await call('PUT', '/users/me/avatar', { token: tk.accessToken, form: big });
  check('Ảnh > 5 MB -> 413 FILE_TOO_LARGE', tooBig.status === 413 && tooBig.data.code === 'FILE_TOO_LARGE', tooBig.data);
  const noFile = await call('PUT', '/users/me/avatar', { token: tk.accessToken, body: {} });
  check('Không phải multipart -> 400', noFile.status === 400, noFile.data);
  const del = await call('DELETE', '/users/me/avatar', { token: tk.accessToken });
  const me = await call('GET', '/users/me', { token: tk.accessToken });
  check('DELETE avatar -> 204, avatarUrl null', del.status === 204 && me.data.avatarUrl === null, me.data);
}

section('Refresh token xoay vòng (AUTH-10)');
{
  const r1 = await call('POST', '/auth/refresh', { body: { refreshToken: tk.refreshToken } });
  check('Refresh -> cặp token mới', r1.status === 200 && r1.data.refreshToken && r1.data.refreshToken !== tk.refreshToken, r1.data);
  const oldAccess = await call('GET', '/users/me', { token: tk.accessToken });
  check('Access token của session đã xoay vòng vẫn dùng được tới khi hết hạn', oldAccess.status === 200, oldAccess.data);
  const bad = await call('POST', '/auth/refresh', { body: { refreshToken: 'khong-ton-tai' } });
  check('Refresh token sai -> 401', bad.status === 401, bad.data);
  tk = r1.data;
}

section('WebSocket (PRS-06/07)');
{
  const noTicket = connectWithTicket(undefined);
  const c1 = await withTimeout(noTicket.closed, 3000);
  check('Không ticket -> đóng 4001', c1?.code === 4001, c1);

  const { data: t } = await call('POST', '/auth/ws-ticket', { token: tk.accessToken });
  check('POST /auth/ws-ticket', t.ticket && t.expiresIn === 60 && t.url.endsWith('/ws'), t);
  const s = connectWithTicket(t.ticket);
  const ready = await s.next('connection.ready').catch((e) => e);
  check('connection.ready', ready.data?.userId && ready.data.heartbeatIntervalSeconds === 25 && Array.isArray(ready.data.onlineFriendIds), ready);
  s.send('ping', undefined, 'r1');
  const pong = await s.next('pong').catch((e) => e);
  check('ping -> pong mang requestId', pong.requestId === 'r1' && pong.data?.serverTime, pong);
  s.send('foo.bar', {}, 'r2');
  const unk = await s.next('error').catch((e) => e);
  check('Sự kiện lạ -> error UNKNOWN_EVENT', unk.data?.code === 'UNKNOWN_EVENT' && unk.requestId === 'r2', unk);

  const reuse = connectWithTicket(t.ticket);
  const c2 = await withTimeout(reuse.closed, 3000);
  check('Dùng lại ticket -> 4001', c2?.code === 4001, c2);

  // Đăng xuất -> WS nhận session.terminated + đóng 4002; refresh token bị thu hồi
  const out = await call('POST', '/auth/logout', { token: tk.accessToken, body: { refreshToken: tk.refreshToken } });
  check('POST /auth/logout -> 204', out.status === 204, out.data);
  const term = await s.next('session.terminated').catch((e) => e);
  const c3 = await withTimeout(s.closed, 3000);
  check('WS nhận session.terminated(logout) và đóng 4002', term.data?.reason === 'logout' && c3?.code === 4002, { term, c3 });
  const after = await call('POST', '/auth/refresh', { body: { refreshToken: tk.refreshToken } });
  check('Refresh token sau đăng xuất -> 401', after.status === 401, after.data);
  const access = await call('GET', '/users/me', { token: tk.accessToken });
  check('Access token sau đăng xuất -> 401', access.status === 401, access.data);
}

section('Đổi mật khẩu (AUTH-15/16)');
{
  const a = await login(tester.username, tester.password);
  const b = await login(tester.username, tester.password);
  const sb = await openSocket(b.tokens.accessToken);
  await sb.next('connection.ready');
  const wrong = await call('PATCH', '/users/me/password', { token: a.tokens.accessToken, body: { currentPassword: 'SaiMatKhau1', newPassword: 'Matkhau456', confirmPassword: 'Matkhau456' } });
  check('Sai mật khẩu hiện tại -> 400', wrong.status === 400, wrong.data);
  const mismatch = await call('PATCH', '/users/me/password', { token: a.tokens.accessToken, body: { currentPassword: tester.password, newPassword: 'Matkhau456', confirmPassword: 'Matkhau457' } });
  check('Xác nhận không khớp -> 400', mismatch.status === 400 && mismatch.data.details?.[0]?.field === 'confirmPassword', mismatch.data);
  const ok = await call('PATCH', '/users/me/password', { token: a.tokens.accessToken, body: { currentPassword: tester.password, newPassword: 'Matkhau456', confirmPassword: 'Matkhau456' } });
  check('Đổi mật khẩu -> 204', ok.status === 204, ok.data);
  const term = await sb.next('session.terminated').catch((e) => e);
  check('Phiên khác bị ngắt WS (password_changed)', term.data?.reason === 'password_changed', term);
  const keep = await call('GET', '/users/me', { token: a.tokens.accessToken });
  const other = await call('GET', '/users/me', { token: b.tokens.accessToken });
  check('Phiên hiện tại giữ nguyên, phiên khác -> 401', keep.status === 200 && other.status === 401, { keep: keep.status, other: other.status });
  const oldPw = await call('POST', '/auth/login', { body: { identifier: tester.username, password: tester.password } });
  check('Mật khẩu cũ không còn hiệu lực', oldPw.status === 401, oldPw.data);
  tester.password = 'Matkhau456';
}

section('Tài khoản mẫu bị chặn sửa');
{
  const t = minhanh.tokens.accessToken;
  const pw = await call('PATCH', '/users/me/password', { token: t, body: { currentPassword: PASSWORD, newPassword: 'Matkhau456', confirmPassword: 'Matkhau456' } });
  check('Tài khoản mẫu đổi mật khẩu -> 403', pw.status === 403 && pw.data.code === 'FORBIDDEN', pw.data);
  const de = await call('POST', '/users/me/deactivate', { token: t, body: { password: PASSWORD } });
  check('Tài khoản mẫu vô hiệu hóa -> 403', de.status === 403, de.data);
  const fp = await call('POST', '/auth/forgot-password', { body: { identifier: 'minhanh' } });
  check('Tài khoản mẫu quên mật khẩu -> 403', fp.status === 403, fp.data);
  const rp = await call('POST', '/auth/reset-password', { body: { email: 'minhanh@scall.local', otp: '123456', newPassword: 'Matkhau456', confirmPassword: 'Matkhau456' } });
  check('Tài khoản mẫu đặt lại mật khẩu -> 403', rp.status === 403, rp.data);
}

section('Quên mật khẩu (AUTH-17..20)');
{
  const unknown = await call('POST', '/auth/forgot-password', { body: { identifier: 'khongtontai_xyz' } });
  check('Tài khoản không tồn tại vẫn 200, không có debugOtp', unknown.status === 200 && !unknown.data.debugOtp, unknown.data);
  const sa = await call('POST', '/auth/forgot-password', { body: { identifier: 'superadmin' } });
  check('Super Admin: 200 nhưng không gửi OTP', sa.status === 200 && !sa.data.debugOtp, sa.data);
  const r = await call('POST', '/auth/forgot-password', { body: { identifier: tester.username } });
  check('Gửi OTP -> 200 + debugOtp (dev)', r.status === 200 && /^\d{6}$/.test(r.data.debugOtp ?? ''), r.data);
  const otp = r.data.debugOtp;
  const again = await call('POST', '/auth/forgot-password', { body: { identifier: tester.email } });
  check('Gửi lại trong 30 giây không tạo mã mới', again.status === 200 && !again.data.debugOtp, again.data);
  const mails = await call('GET', `/dev/emails?to=${encodeURIComponent(tester.email)}&limit=5`);
  check('GET /dev/emails có email OTP', mails.status === 200 && mails.data.items.some((m) => m.template === 'password_reset_otp' && m.body.includes(otp)), mails.data);
  const wrongOtp = otp === '000000' ? '111111' : '000000';
  const w = await call('POST', '/auth/reset-password', { body: { email: tester.email, otp: wrongOtp, newPassword: 'Matkhau789', confirmPassword: 'Matkhau789' } });
  check('OTP sai -> 400 INVALID_OTP + attemptsRemaining=4', w.status === 400 && w.data.code === 'INVALID_OTP' && w.data.details?.[0]?.message === '4', w.data);
  const mm = await call('POST', '/auth/reset-password', { body: { email: tester.email, otp, newPassword: 'Matkhau789', confirmPassword: 'Khac789xx' } });
  check('Xác nhận không khớp -> 400 VALIDATION_ERROR', mm.status === 400 && mm.data.code === 'VALIDATION_ERROR', mm.data);
  const ok = await call('POST', '/auth/reset-password', { body: { email: tester.email, otp, newPassword: 'Matkhau789', confirmPassword: 'Matkhau789' } });
  check('Đặt lại mật khẩu -> 204', ok.status === 204, ok.data);
  const reuse = await call('POST', '/auth/reset-password', { body: { email: tester.email, otp, newPassword: 'Matkhau000', confirmPassword: 'Matkhau000' } });
  check('Dùng lại OTP -> 400 INVALID_OTP', reuse.status === 400 && reuse.data.code === 'INVALID_OTP', reuse.data);
  const l = await call('POST', '/auth/login', { body: { identifier: tester.email, password: 'Matkhau789' } });
  check('Đăng nhập bằng mật khẩu mới', l.status === 200, l.data);
  tester.password = 'Matkhau789';
}

section('Super Admin (SAD-01)');
{
  const sa = await login('superadmin');
  check('Super Admin đăng nhập', sa.user.role === 'super_admin', sa.user);
  const mails = await call('GET', '/dev/emails?limit=5');
  check('Có email cảnh báo super_admin_login_alert', mails.data.items.some((m) => m.template === 'super_admin_login_alert'), mails.data);
  const pw = await call('PATCH', '/users/me/password', { token: sa.tokens.accessToken, body: { currentPassword: PASSWORD, newPassword: 'Matkhau456', confirmPassword: 'Matkhau456' } });
  check('Super Admin đổi mật khẩu -> 403', pw.status === 403, pw.data);
  const search = await call('GET', '/users/search?q=minhanh', { token: sa.tokens.accessToken });
  check('Super Admin dùng tìm kiếm người dùng -> 403', search.status === 403, search.data);
}

section('Tìm kiếm & hồ sơ công khai (FRD-01..04)');
{
  const t = minhanh.tokens.accessToken;
  const s = async (q) => (await call('GET', `/users/search?q=${encodeURIComponent(q)}`, { token: t })).data.items ?? [];
  const huy = await s('giahuy');
  check('Tìm username giahuy -> relationship none', huy[0]?.username === 'giahuy' && huy[0].relationship === 'none', huy);
  const prefix = await s('gia');
  check('Tìm theo tiền tố "gia"', prefix.some((u) => u.username === 'giahuy'), prefix);
  check('Tìm bằng "@giahuy"', (await s('@giahuy'))[0]?.username === 'giahuy');
  check('Tìm bằng email', (await s('giahuy@scall.local'))[0]?.username === 'giahuy');
  check('Email không khớp chính xác -> rỗng', (await s('giahuy@scall')).length === 0);
  check('Không thấy tài khoản deactivated/banned', (await s('dinhkhoa')).length === 0 && (await s('quockhanh')).length === 0);
  const fr = await s('quocbao');
  check('quocbao -> friend', fr[0]?.relationship === 'friend', fr);
  const sent = await s('thanhha');
  check('thanhha -> request_sent + friendRequestId', sent[0]?.relationship === 'request_sent' && sent[0].friendRequestId, sent);
  const recv = await s('phuongthao');
  check('phuongthao -> request_received', recv[0]?.relationship === 'request_received' && recv[0].friendRequestId, recv);
  const blocked = await s('vantoan99');
  check('vantoan99 (mình chặn) -> relationship blocked', blocked[0]?.relationship === 'blocked', blocked);
  const vt = await login('vantoan99');
  const vs = await call('GET', '/users/search?q=minhanh', { token: vt.tokens.accessToken });
  check('Người bị chặn không tìm thấy người chặn mình', vs.data.items.length === 0, vs.data);
  check('Không tự thấy mình', (await s('minhanh')).length === 0);
  check('Không thấy tài khoản admin', (await s('admin')).length === 0);
  check('Ký tự LIKE "%%%" xử lý an toàn', (await s('%%%')).length === 0);
  const short = await call('GET', '/users/search?q=ab', { token: t });
  check('q < 3 ký tự -> 400', short.status === 400, short.data);
  const pub = await call('GET', `/users/${huy[0].id}`, { token: t });
  check('GET /users/{id}', pub.status === 200 && pub.data.displayName === 'Đặng Gia Huy' && !('email' in pub.data), pub.data);
  const nf = await call('GET', '/users/00000000-0000-4000-8000-000000000000', { token: t });
  const badId = await call('GET', '/users/khong-phai-uuid', { token: t });
  check('Không tồn tại / id sai -> 404', nf.status === 404 && badId.status === 404, [nf.data, badId.data]);
}

section('Vô hiệu hóa & kích hoạt lại (AUTH-21/22)');
{
  const a = await login(tester.username, tester.password);
  const sock = await openSocket(a.tokens.accessToken);
  await sock.next('connection.ready');
  const wrong = await call('POST', '/users/me/deactivate', { token: a.tokens.accessToken, body: { password: 'sai' } });
  check('Sai mật khẩu xác nhận -> 400', wrong.status === 400, wrong.data);
  const ok = await call('POST', '/users/me/deactivate', { token: a.tokens.accessToken, body: { password: tester.password } });
  check('Vô hiệu hóa -> 204', ok.status === 204, ok.data);
  const term = await sock.next('session.terminated').catch((e) => e);
  check('WS bị ngắt (deactivated)', term.data?.reason === 'deactivated', term);
  const me = await call('GET', '/users/me', { token: a.tokens.accessToken });
  check('Token cũ -> 401', me.status === 401, me.data);
  const t = minhanh.tokens.accessToken;
  const hidden = await call('GET', `/users/search?q=${tester.username}`, { token: t });
  check('Người khác không tìm thấy tài khoản đã vô hiệu hóa', hidden.data.items.length === 0, hidden.data);
  const back = await call('POST', '/auth/login', { body: { identifier: tester.username, password: tester.password } });
  check('Đăng nhập lại -> active', back.status === 200 && back.data.user.status === 'active', back.data);

  const all = await call('POST', '/auth/logout', { token: back.data.tokens.accessToken, body: { allDevices: true } });
  check('Đăng xuất mọi thiết bị -> 204', all.status === 204, all.data);
}

summary();
await sleep(100);
process.exit();
