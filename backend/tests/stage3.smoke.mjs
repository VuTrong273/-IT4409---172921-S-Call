// Smoke test Chặng 3: Hội thoại, Nhóm, Thành viên, PIN.
//   Chạy: node tests/stage3.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định)
// Tạo 4 tài khoản tester mới. Với Seed Data chỉ ĐỌC (riêng PIN 1234 của minhanh–hoangnam được nhập ĐÚNG để lấy unlock token).
import { randomUUID } from 'node:crypto';
import { call, check, login, openSocket, section, summary, TINY_PNG, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Matkhau123';
async function register(tag, displayName) {
  const body = { email: `s3${tag}_${suffix}@example.com`, username: `s3${tag}_${suffix}`, displayName, password: PASSWORD };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken, username: body.username };
}
async function befriend(x, y) {
  const r = await call('POST', '/friend-requests', { token: x.token, body: { receiverId: y.id } });
  const a = await call('POST', `/friend-requests/${r.data.id}/accept`, { token: y.token });
  if (a.status !== 200) throw new Error(`Kết bạn lỗi: ${JSON.stringify(a.data)}`);
  return a.data.conversationId;
}

const A = await register('a', 'An Ba');
const B = await register('b', 'Bình Ba');
const C = await register('c', 'Chi Ba');
const D = await register('d', 'Dũng Ba');
const convAB = await befriend(A, B);
const convAC = await befriend(A, C);

section('Dữ liệu mẫu (chỉ đọc)');
const minhanh = await login('minhanh');
const mt = minhanh.tokens.accessToken;
let convHoangnam;
{
  const r = await call('GET', '/conversations', { token: mt });
  const items = r.data?.items ?? [];
  check('minhanh có 5 hội thoại, có PageMeta', r.status === 200 && r.data.totalItems === 5 && items.length === 5, r.data);
  const sorted = items.every((c, i) => i === 0 || (items[i - 1].lastMessageAt ?? '') >= (c.lastMessageAt ?? ''));
  check('Sắp xếp theo tin nhắn mới nhất', sorted, items.map((c) => c.lastMessageAt));
  const btl = items.find((c) => c.name === 'BTL Web 36');
  check('Nhóm BTL Web 36: myRole admin, 4 thành viên, 2 chưa đọc, có avatarUrl', btl?.myRole === 'admin' && btl.memberCount === 4 && btl.unreadCount === 2 && btl.avatarUrl?.startsWith('http'), btl);
  check('lastMessage đúng schema Message (sender, attachments, recalled)', btl?.lastMessage?.id && btl.lastMessage.sender?.username && Array.isArray(btl.lastMessage.attachments) && btl.lastMessage.recalled === false, btl?.lastMessage);
  const hn = items.find((c) => c.peer?.username === 'hoangnam');
  convHoangnam = hn?.id;
  check('Chat với hoangnam: isLocked, lastMessage null, 1 chưa đọc', hn?.isLocked === true && hn.lastMessage === null && hn.unreadCount === 1 && hn.lastMessageAt, hn);
  const tk = items.find((c) => c.peer?.username === 'tuankiet');
  check('Chat với tuankiet: 2 chưa đọc, peer có isOnline', tk?.unreadCount === 2 && typeof tk.peer.isOnline === 'boolean' && tk.type === 'direct' && tk.name === null && tk.myRole === 'member', tk);
  const qb = items.find((c) => c.peer?.username === 'quocbao');
  check('Chat với quocbao: 0 chưa đọc', qb?.unreadCount === 0, qb);
  check('Hội thoại 1-1: avatarUrl là ảnh của người đối thoại', qb?.avatarUrl && qb.avatarUrl === qb.peer.avatarUrl, qb);
  const web = items.find((c) => c.name === 'Nhóm Web');
  check('Nhóm Web: myRole member', web?.myRole === 'member', web);

  const groups = await call('GET', '/conversations?type=group', { token: mt });
  check('Lọc type=group -> 2', groups.data.totalItems === 2 && groups.data.items.every((c) => c.type === 'group'), groups.data);
  const q = await call('GET', '/conversations?q=hoang', { token: mt });
  check('Lọc q=hoang theo tên người đối thoại', q.data.totalItems === 1 && q.data.items[0].peer.username === 'hoangnam', q.data);
  const page = await call('GET', '/conversations?page=2&pageSize=2', { token: mt });
  check('Phân trang page=2&pageSize=2', page.data.items.length === 2 && page.data.totalPages === 3, page.data);
  const badType = await call('GET', '/conversations?type=abc', { token: mt });
  check('type sai -> 400', badType.status === 400, badType.data);

  const members = await call('GET', `/conversations/${btl.id}/members`, { token: mt });
  check('Thành viên BTL: 4 người, Trưởng nhóm đứng đầu, không có người đã rời', members.data.items.length === 4 && members.data.items[0].role === 'admin' && members.data.items[0].user.username === 'minhanh' && members.data.items.every((m) => m.joinedAt && 'lastReadMessageId' in m && typeof m.user.isOnline === 'boolean'), members.data);

  const notMember = await call('GET', `/conversations/${btl.id}`, { token: A.token });
  check('Người ngoài xem hội thoại -> 404', notMember.status === 404, notMember.data);
  const badId = await call('GET', '/conversations/abc', { token: mt });
  check('conversationId sai -> 404', badId.status === 404, badId.data);
  const admin = await login('admin');
  const ad = await call('GET', '/conversations', { token: admin.tokens.accessToken });
  check('Admin gọi /conversations -> 403', ad.status === 403, ad.data);
}

section('PIN trên dữ liệu mẫu');
{
  const locked = await call('GET', `/conversations/${convHoangnam}`, { token: mt });
  check('GET khi chưa mở khóa: lastMessage null', locked.status === 200 && locked.data.isLocked && locked.data.lastMessage === null, locked.data);
  const v = await call('POST', `/conversations/${convHoangnam}/pin/verify`, { token: mt, body: { pin: '1234' } });
  check('Nhập đúng PIN 1234 -> unlockToken + expiresAt (~15 phút)', v.status === 200 && v.data.unlockToken && Math.abs(new Date(v.data.expiresAt) - Date.now() - 900_000) < 60_000, v.data);
  const open = await call('GET', `/conversations/${convHoangnam}`, { token: mt, headers: { 'X-Conversation-Unlock-Token': v.data.unlockToken } });
  check('GET kèm unlock token: có lastMessage', open.data.lastMessage?.content?.length > 0, open.data);
  const other = await call('GET', `/conversations/${convAB}`, { token: A.token, headers: { 'X-Conversation-Unlock-Token': v.data.unlockToken } });
  check('Token của người khác không có tác dụng ở hội thoại khác (vẫn 200, không lỗi)', other.status === 200, other.data);
}

section('Hội thoại 1-1');
const sockB = await openSocket(B.token);
const sockC = await openSocket(C.token);
const sockD = await openSocket(D.token);
await Promise.all([sockB.next('connection.ready'), sockC.next('connection.ready'), sockD.next('connection.ready')]);
{
  const r = await call('POST', '/conversations', { token: A.token, body: { type: 'direct', userId: B.id } });
  check('Mở chat với bạn đã có hội thoại -> 200 (idempotent)', r.status === 200 && r.data.id === convAB && r.data.peer.id === B.id && r.data.memberCount === 2 && r.data.isLocked === false && r.data.unreadCount === 0 && r.data.lastMessage === null, r.data);
  const self = await call('POST', '/conversations', { token: A.token, body: { type: 'direct', userId: A.id } });
  check('Chat với chính mình -> 400', self.status === 400, self.data);
  const badType = await call('POST', '/conversations', { token: A.token, body: { type: 'x' } });
  check('type sai -> 400', badType.status === 400, badType.data);
  const patchDirect = await call('PATCH', `/conversations/${convAB}`, { token: A.token, body: { name: 'abc' } });
  check('Đổi tên hội thoại 1-1 -> 400', patchDirect.status === 400, patchDirect.data);

  // Chặn chỉ ngăn tương tác: hội thoại 1-1 đã có vẫn mở lại được; chỉ không tạo được hội thoại mới
  await call('PUT', `/blocks/${A.id}`, { token: C.token });
  const reopen = await call('POST', '/conversations', { token: A.token, body: { type: 'direct', userId: C.id } });
  check('Bị chặn: mở lại hội thoại 1-1 đã có -> 200', reopen.status === 200 && reopen.data.id === convAC, reopen.data);
  const stillListed = await call('GET', `/conversations/${convAC}`, { token: A.token });
  check('Hội thoại cũ vẫn còn để xem lại', stillListed.status === 200, stillListed.data);
  await call('DELETE', `/blocks/${A.id}`, { token: C.token });
  await call('PUT', `/blocks/${A.id}`, { token: D.token });
  const blockedNew = await call('POST', '/conversations', { token: A.token, body: { type: 'direct', userId: D.id } });
  check('Bị chặn: tạo hội thoại mới -> 403 USER_BLOCKED', blockedNew.status === 403 && blockedNew.data.code === 'USER_BLOCKED', blockedNew.data);
  await call('DELETE', `/blocks/${A.id}`, { token: D.token });

  const direct = await call('POST', '/conversations', { token: A.token, body: { type: 'direct', userId: D.id } });
  check('Tạo chat với người chưa kết bạn -> 201', direct.status === 201 && direct.data.peer?.id === D.id, direct.data);
  const created = await sockD.next((m) => m.type === 'conversation.created' && m.data.conversation.id === direct.data.id, 3000);
  check('Người chưa kết bạn nhận conversation.created', created?.data.conversation.peer?.id === A.id, created);
  const messagePath = `/conversations/${direct.data.id}/messages`;
  const body = { clientMessageId: randomUUID(), type: 'text', content: 'Xin chào!' };
  const sent = await call('POST', messagePath, { token: A.token, body });
  const received = await sockD.next((m) => m.type === 'message.new' && m.data.message.id === sent.data?.id, 3000);
  check('Nhắn tin trước khi kết bạn -> 201 và nhận message.new', sent.status === 201 && received?.data.message.content === body.content, [sent.data, received]);

  for (const callType of ['voice', 'video']) {
    const requestId = randomUUID();
    sockD.send('call.invite', { conversationId: direct.data.id, callType }, requestId);
    const denied = await sockD.next((m) => m.requestId === requestId, 3000);
    check(`Gọi ${callType} cho người chưa kết bạn -> FORBIDDEN`, denied?.type === 'error' && denied.data.code === 'FORBIDDEN', denied);
  }

  await call('PUT', `/blocks/${A.id}`, { token: D.token });
  const blockedSend = await call('POST', messagePath, { token: A.token, body: { ...body, clientMessageId: randomUUID() } });
  check('Bị chặn: gửi tin trong chat đã có -> 403 USER_BLOCKED', blockedSend.status === 403 && blockedSend.data.code === 'USER_BLOCKED', blockedSend.data);
  await call('DELETE', `/blocks/${A.id}`, { token: D.token });
  await befriend(C, A);
}

section('Tạo nhóm');
let group;
{
  const one = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'Nhóm thử', memberIds: [B.id] } });
  check('Nhóm < 2 người khác -> 400', one.status === 400, one.data);
  const dup = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'Nhóm thử', memberIds: [B.id, B.id] } });
  check('memberIds trùng -> 400', dup.status === 400, dup.data);
  const noName = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: '  ', memberIds: [B.id, C.id] } });
  check('Thiếu tên nhóm -> 400', noName.status === 400, noName.data);
  const withSelf = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'X', memberIds: [A.id, B.id] } });
  check('Có chính mình trong memberIds -> 400', withSelf.status === 400, withSelf.data);
  const stranger = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'X', memberIds: [B.id, D.id] } });
  check('Có người chưa là bạn -> 403', stranger.status === 403, stranger.data);

  const r = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'Nhóm Ba Người', memberIds: [B.id, C.id] } });
  group = r.data;
  check('Tạo nhóm -> 201, myRole admin, 3 thành viên', r.status === 201 && r.data.type === 'group' && r.data.name === 'Nhóm Ba Người' && r.data.myRole === 'admin' && r.data.memberCount === 3 && r.data.peer === null, r.data);
  const evB = await withTimeout(sockB.next((m) => m.type === 'conversation.created' && m.data.conversation.id === group.id), 3000);
  const evC = await withTimeout(sockC.next((m) => m.type === 'conversation.created' && m.data.conversation.id === group.id), 3000);
  check('B, C nhận conversation.created', evB?.data.conversation.memberCount === 3 && evC?.data.conversation.name === 'Nhóm Ba Người', [evB, evC]);
  const asB = await call('GET', `/conversations/${group.id}`, { token: B.token });
  check('B thấy nhóm với myRole member', asB.data.myRole === 'member', asB.data);
  const list = await call('GET', '/conversations?type=group&q=ba%20ng', { token: A.token });
  check('Tìm nhóm theo tên', list.data.totalItems === 1 && list.data.items[0].id === group.id, list.data);
}

section('Sửa nhóm');
{
  const byB = await call('PATCH', `/conversations/${group.id}`, { token: B.token, body: { name: 'B đổi' } });
  check('Thành viên đổi tên -> 403', byB.status === 403, byB.data);
  const r = await call('PATCH', `/conversations/${group.id}`, { token: A.token, body: { name: 'Nhóm Đổi Tên' } });
  check('Trưởng nhóm đổi tên -> 200', r.status === 200 && r.data.name === 'Nhóm Đổi Tên', r.data);
  const ev = await withTimeout(sockB.next('conversation.updated'), 3000);
  check('B nhận conversation.updated', ev?.data?.conversation?.name === 'Nhóm Đổi Tên', ev);

  const form = new FormData();
  form.append('file', new Blob([TINY_PNG], { type: 'image/png' }), 'a.png');
  const av = await call('PUT', `/conversations/${group.id}/avatar`, { token: A.token, form });
  check('Đặt ảnh nhóm -> 200 avatarUrl', av.status === 200 && av.data.avatarUrl?.includes('/conversations/'), av.data);
  const ev2 = await withTimeout(sockC.next((m) => m.type === 'conversation.updated' && m.data.conversation.avatarUrl), 3000);
  check('C nhận conversation.updated có avatarUrl', ev2?.data?.conversation?.avatarUrl === av.data.avatarUrl, ev2);
  const form2 = new FormData();
  form2.append('file', new Blob([TINY_PNG], { type: 'image/png' }), 'a.png');
  const avB = await call('PUT', `/conversations/${group.id}/avatar`, { token: B.token, form: form2 });
  check('Thành viên đặt ảnh nhóm -> 403', avB.status === 403, avB.data);
}

section('Thành viên');
{
  const notFriend = await call('POST', `/conversations/${group.id}/members`, { token: A.token, body: { userIds: [D.id] } });
  check('Thêm người chưa là bạn -> 403', notFriend.status === 403, notFriend.data);
  await befriend(A, D);
  const byB = await call('POST', `/conversations/${group.id}/members`, { token: B.token, body: { userIds: [D.id] } });
  check('Thành viên thêm người -> 403', byB.status === 403, byB.data);
  const r = await call('POST', `/conversations/${group.id}/members`, { token: A.token, body: { userIds: [D.id] } });
  check('Trưởng nhóm thêm D -> 200, 4 thành viên', r.status === 200 && r.data.items.length === 4 && r.data.items.some((m) => m.user.id === D.id && m.role === 'member'), r.data);
  const added = await withTimeout(sockB.next('conversation.member.added'), 3000);
  check('B nhận conversation.member.added', added?.data?.members?.[0]?.id === D.id && added.data.addedBy === A.id && added.data.conversationId === group.id, added);
  const created = await withTimeout(sockD.next((m) => m.type === 'conversation.created' && m.data.conversation.id === group.id), 3000);
  check('D nhận conversation.created', created?.data?.conversation?.memberCount === 4, created);
  const again = await call('POST', `/conversations/${group.id}/members`, { token: A.token, body: { userIds: [D.id] } });
  check('Thêm lại người đã là thành viên: bỏ qua', again.status === 200 && again.data.items.length === 4, again.data);
  const empty = await call('POST', `/conversations/${group.id}/members`, { token: A.token, body: { userIds: [] } });
  check('userIds rỗng -> 400', empty.status === 400, empty.data);

  const byC = await call('DELETE', `/conversations/${group.id}/members/${D.id}`, { token: C.token });
  check('Thành viên xóa người khác -> 403', byC.status === 403, byC.data);
  const rm = await call('DELETE', `/conversations/${group.id}/members/${D.id}`, { token: A.token });
  check('Trưởng nhóm xóa D -> 204', rm.status === 204, rm.data);
  const evD = await withTimeout(sockD.next('conversation.member.removed'), 3000);
  check('D nhận conversation.member.removed (removed)', evD?.data?.userId === D.id && evD.data.reason === 'removed' && evD.data.newAdminId === null, evD);
  const dView = await call('GET', `/conversations/${group.id}`, { token: D.token });
  check('D không còn xem được nhóm -> 404', dView.status === 404, dView.data);
  const rm2 = await call('DELETE', `/conversations/${group.id}/members/${D.id}`, { token: A.token });
  check('Xóa người không còn trong nhóm -> 404', rm2.status === 404, rm2.data);
  const rmDirect = await call('DELETE', `/conversations/${convAB}/members/${B.id}`, { token: A.token });
  check('Xóa thành viên hội thoại 1-1 -> 400', rmDirect.status === 400, rmDirect.data);

  // Thêm lại D: joinedAt mới
  const re = await call('POST', `/conversations/${group.id}/members`, { token: A.token, body: { userIds: [D.id] } });
  check('Thêm lại người đã rời -> có trong danh sách', re.status === 200 && re.data.items.some((m) => m.user.id === D.id), re.data);
}

section('Rời nhóm, chuyển quyền Trưởng nhóm, xóa nhóm rỗng');
{
  const leave = await call('DELETE', `/conversations/${group.id}/members/${A.id}`, { token: A.token });
  check('Trưởng nhóm A rời nhóm -> 204', leave.status === 204, leave.data);
  const ev = await withTimeout(sockB.next((m) => m.type === 'conversation.member.removed' && m.data.userId === A.id), 3000);
  const newAdmin = ev?.data?.newAdminId;
  check('Sự kiện left + newAdminId là B hoặc C (tham gia sớm nhất)', ev?.data?.reason === 'left' && ev.data.userId === A.id && [B.id, C.id].includes(newAdmin), ev);
  const members = await call('GET', `/conversations/${group.id}/members`, { token: B.token });
  check('Trưởng nhóm mới đứng đầu danh sách, còn 3 người', members.data.items.length === 3 && members.data.items[0].user.id === newAdmin && members.data.items[0].role === 'admin', members.data);
  const aView = await call('GET', `/conversations/${group.id}`, { token: A.token });
  check('A không còn xem được nhóm', aView.status === 404, aView.data);

  const tokens = { [B.id]: B.token, [C.id]: C.token, [D.id]: D.token };
  for (const id of [B.id, C.id, D.id]) {
    await call('DELETE', `/conversations/${group.id}/members/${id}`, { token: tokens[id] });
  }
  const gone = await call('GET', `/conversations/${group.id}/members`, { token: B.token });
  check('Người cuối rời -> nhóm bị xóa (404)', gone.status === 404, gone.data);
}

// SKIP_PIN=1: bỏ qua khi chạy qua Cloudflare (mọi request chung một IP, sẽ chạm giới hạn 10 lần/5 phút của /pin/verify, /pin/disable)
const runPin = !process.env.SKIP_PIN;
if (runPin) section('PIN');
if (runPin) {
  const none = await call('POST', `/conversations/${convAB}/pin/verify`, { token: A.token, body: { pin: '1111' } });
  check('Nhập PIN khi chưa đặt -> 400 VALIDATION_ERROR', none.status === 400 && none.data.code === 'VALIDATION_ERROR', none.data);
  const bad = await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '12a4' } });
  check('PIN sai định dạng -> 400', bad.status === 400, bad.data);
  const set = await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '1111' } });
  check('Đặt PIN -> 204', set.status === 204, set.data);
  const conv = await call('GET', `/conversations/${convAB}`, { token: A.token });
  check('Hội thoại isLocked = true', conv.data.isLocked === true, conv.data);
  const forB = await call('GET', `/conversations/${convAB}`, { token: B.token });
  check('PIN chỉ áp dụng cho A (B vẫn isLocked = false)', forB.data.isLocked === false, forB.data);

  const noCurrent = await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '2222' } });
  check('Đổi PIN thiếu currentPin -> 400', noCurrent.status === 400 && noCurrent.data.code === 'VALIDATION_ERROR', noCurrent.data);
  const wrongCurrent = await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '2222', currentPin: '0000' } });
  check('currentPin sai -> 400 INVALID_PIN, còn 4 lần', wrongCurrent.status === 400 && wrongCurrent.data.code === 'INVALID_PIN' && wrongCurrent.data.details?.[0]?.field === 'attemptsRemaining' && wrongCurrent.data.details[0].message === '4', wrongCurrent.data);
  const wrong = await call('POST', `/conversations/${convAB}/pin/verify`, { token: A.token, body: { pin: '0000' } });
  check('Nhập sai PIN -> còn 3 lần', wrong.status === 400 && wrong.data.details?.[0]?.message === '3', wrong.data);
  const ok = await call('POST', `/conversations/${convAB}/pin/verify`, { token: A.token, body: { pin: '1111' } });
  check('Nhập đúng -> unlockToken', ok.status === 200 && ok.data.unlockToken, ok.data);
  const wrong2 = await call('POST', `/conversations/${convAB}/pin/verify`, { token: A.token, body: { pin: '0000' } });
  check('Nhập đúng thì bộ đếm sai được đặt lại (còn 4 lần)', wrong2.data.details?.[0]?.message === '4', wrong2.data);

  const change = await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '2222', currentPin: '1111' } });
  check('Đổi PIN đúng currentPin -> 204', change.status === 204, change.data);
  const oldPin = await call('POST', `/conversations/${convAB}/pin/verify`, { token: A.token, body: { pin: '1111' } });
  check('PIN cũ không còn đúng', oldPin.status === 400 && oldPin.data.code === 'INVALID_PIN', oldPin.data);

  const disableWrongPw = await call('POST', `/conversations/${convAB}/pin/disable`, { token: A.token, body: { password: 'SaiMatKhau1' } });
  check('Tắt PIN bằng mật khẩu sai -> 400 INVALID_CREDENTIALS', disableWrongPw.status === 400 && disableWrongPw.data.code === 'INVALID_CREDENTIALS', disableWrongPw.data);
  const disableEmpty = await call('POST', `/conversations/${convAB}/pin/disable`, { token: A.token, body: {} });
  check('Tắt PIN không gửi gì -> 400', disableEmpty.status === 400, disableEmpty.data);
  const disable = await call('POST', `/conversations/${convAB}/pin/disable`, { token: A.token, body: { password: PASSWORD } });
  check('Tắt PIN bằng mật khẩu (quên PIN) -> 204', disable.status === 204, disable.data);
  const after = await call('GET', `/conversations/${convAB}`, { token: A.token });
  check('Sau khi tắt: isLocked = false', after.data.isLocked === false, after.data);
  const disable2 = await call('POST', `/conversations/${convAB}/pin/disable`, { token: A.token, body: { pin: '2222' } });
  check('Tắt khi chưa có PIN -> 400', disable2.status === 400, disable2.data);
}

if (runPin) section('Khóa thử PIN sau 5 lần sai');
if (runPin) {
  await call('PUT', `/conversations/${convAC}/pin`, { token: A.token, body: { pin: '4321' } });
  let last;
  for (let i = 0; i < 5; i += 1) {
    last = await call('POST', `/conversations/${convAC}/pin/verify`, { token: A.token, body: { pin: '0000' } });
  }
  check('Lần sai thứ 5 -> 429 PIN_TEMPORARILY_LOCKED + Retry-After', last.status === 429 && last.data.code === 'PIN_TEMPORARILY_LOCKED' && Number(last.headers.get('retry-after')) > 0, last.data);
  const right = await call('POST', `/conversations/${convAC}/pin/verify`, { token: A.token, body: { pin: '4321' } });
  check('Đang bị khóa thì PIN đúng cũng -> 429', right.status === 429, right.data);
  const pw = await call('POST', `/conversations/${convAC}/pin/disable`, { token: A.token, body: { password: PASSWORD } });
  check('Đang bị khóa thì tắt bằng mật khẩu cũng -> 429', pw.status === 429, pw.data);
}

for (const s of [sockB, sockC, sockD]) s.ws.close();
summary();
