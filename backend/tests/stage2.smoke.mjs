// Smoke test Chặng 2: Bạn bè, Lời mời kết bạn, Chặn, Presence (online/offline).
//   Chạy: node tests/stage2.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định)
// Tạo 3 tài khoản tester mới; với Seed Data chỉ ĐỌC (minhanh, admin).
import { call, check, login, openSocket, section, sleep, summary, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
async function register(tag, displayName) {
  const body = {
    email: `s2${tag}_${suffix}@example.com`,
    username: `s2${tag}_${suffix}`,
    displayName,
    password: 'Matkhau123',
  };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken, username: body.username };
}

const A = await register('a', 'An Tester');
const B = await register('b', 'Bình Tester');
const C = await register('c', 'Chi Tester');

section('Dữ liệu mẫu (chỉ đọc)');
const minhanh = await login('minhanh');
const mt = minhanh.tokens.accessToken;
{
  const r = await call('GET', '/friends', { token: mt });
  check('minhanh có 4 bạn, có PageMeta', r.status === 200 && r.data.totalItems === 4 && r.data.items.length === 4 && r.data.totalPages === 1, r.data);
  const f = r.data.items[0];
  check(
    'Friend có đủ trường (isOnline, lastSeenAt, friendsSince, conversationId)',
    f && typeof f.isOnline === 'boolean' && 'lastSeenAt' in f && f.friendsSince && 'conversationId' in f && f.username,
    f
  );
  const qb = r.data.items.find((x) => x.username === 'quocbao');
  check('Bạn quocbao có hội thoại 1-1 từ Seed', qb?.conversationId, qb);
  const q = await call('GET', '/friends?q=quoc', { token: mt });
  check('Lọc ?q=quoc chỉ còn quocbao', q.status === 200 && q.data.totalItems === 1 && q.data.items[0].username === 'quocbao', q.data);
  const p = await call('GET', '/friends?page=2&pageSize=3', { token: mt });
  check('Phân trang page=2&pageSize=3 -> 1 mục', p.status === 200 && p.data.items.length === 1 && p.data.totalPages === 2, p.data);
  const bad = await call('GET', '/friends?pageSize=500', { token: mt });
  check('pageSize=500 -> 400', bad.status === 400 && bad.data.code === 'VALIDATION_ERROR', bad.data);

  const inc = await call('GET', '/friend-requests', { token: mt });
  check('Lời mời đến (mặc định incoming): từ phuongthao', inc.status === 200 && inc.data.items.some((x) => x.sender.username === 'phuongthao' && x.status === 'pending'), inc.data);
  const out = await call('GET', '/friend-requests?direction=outgoing', { token: mt });
  check('Lời mời đã gửi: tới thanhha', out.status === 200 && out.data.items.some((x) => x.receiver.username === 'thanhha'), out.data);
  const dir = await call('GET', '/friend-requests?direction=abc', { token: mt });
  check('direction sai -> 400', dir.status === 400, dir.data);
  const bl = await call('GET', '/blocks', { token: mt });
  check('minhanh đã chặn vantoan99', bl.status === 200 && bl.data.items.some((x) => x.user.username === 'vantoan99' && x.blockedAt), bl.data);

  const admin = await login('admin');
  const ad = await call('GET', '/friends', { token: admin.tokens.accessToken });
  check('Admin gọi /friends -> 403', ad.status === 403, ad.data);
  const no = await call('GET', '/friends');
  check('Không token -> 401', no.status === 401, no.data);
}

section('Gửi lời mời kết bạn');
const sockA = await openSocket(A.token);
const sockB = await openSocket(B.token);
await sockA.next('connection.ready');
const readyB = await sockB.next('connection.ready');
check('connection.ready có onlineFriendIds = [] khi chưa có bạn', Array.isArray(readyB.data.onlineFriendIds) && readyB.data.onlineFriendIds.length === 0, readyB.data);

let reqAB;
{
  const self = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: A.id } });
  check('Tự gửi cho mình -> 400', self.status === 400 && self.data.code === 'VALIDATION_ERROR', self.data);
  const badId = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: 'abc' } });
  check('receiverId sai -> 400', badId.status === 400, badId.data);
  const ghost = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: '00000000-0000-4000-8000-000000000000' } });
  check('Người không tồn tại -> 404', ghost.status === 404, ghost.data);

  const r = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: B.id } });
  reqAB = r.data;
  check(
    'A gửi B -> 201 FriendRequest pending',
    r.status === 201 && r.data.status === 'pending' && r.data.sender.id === A.id && r.data.receiver.id === B.id && r.data.respondedAt === null,
    r.data
  );
  const ev = await withTimeout(sockB.next('friend.request.received'), 3000);
  check('B nhận WS friend.request.received', ev?.data?.request?.id === reqAB.id, ev);

  const dup = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: B.id } });
  check('Gửi lại -> 409 REQUEST_ALREADY_EXISTS', dup.status === 409 && dup.data.code === 'REQUEST_ALREADY_EXISTS', dup.data);
  const rev = await call('POST', '/friend-requests', { token: B.token, body: { receiverId: A.id } });
  check('Chiều ngược lại -> 409 REQUEST_ALREADY_EXISTS', rev.status === 409 && rev.data.code === 'REQUEST_ALREADY_EXISTS', rev.data);

  const pub = await call('GET', `/users/${B.id}`, { token: A.token });
  check('Hồ sơ B nhìn từ A: request_sent + friendRequestId', pub.data.relationship === 'request_sent' && pub.data.friendRequestId === reqAB.id, pub.data);
  const inc = await call('GET', '/friend-requests?direction=incoming', { token: B.token });
  check('B thấy lời mời đến', inc.data.totalItems === 1 && inc.data.items[0].id === reqAB.id, inc.data);
  const out = await call('GET', '/friend-requests?direction=outgoing', { token: A.token });
  check('A thấy lời mời đã gửi', out.data.totalItems === 1 && out.data.items[0].id === reqAB.id, out.data);
}

section('Quyền trên lời mời');
{
  const cancelByB = await call('DELETE', `/friend-requests/${reqAB.id}`, { token: B.token });
  check('Người nhận hủy -> 403', cancelByB.status === 403, cancelByB.data);
  const acceptByA = await call('POST', `/friend-requests/${reqAB.id}/accept`, { token: A.token });
  check('Người gửi tự chấp nhận -> 403', acceptByA.status === 403, acceptByA.data);
  const byC = await call('POST', `/friend-requests/${reqAB.id}/accept`, { token: C.token });
  check('Người ngoài -> 404', byC.status === 404, byC.data);
  const badUuid = await call('POST', `/friend-requests/abc/accept`, { token: B.token });
  check('requestId sai -> 404', badUuid.status === 404, badUuid.data);
}

section('Chấp nhận lời mời + hội thoại 1-1');
let convAB;
{
  const r = await call('POST', `/friend-requests/${reqAB.id}/accept`, { token: B.token });
  convAB = r.data?.conversationId;
  check(
    'B chấp nhận -> 200 { friend, conversationId }',
    r.status === 200 && r.data.friend?.id === A.id && r.data.friend.isOnline === true && r.data.friend.friendsSince && convAB,
    r.data
  );
  check('friend.conversationId trùng conversationId', r.data.friend?.conversationId === convAB, r.data);
  const acc = await withTimeout(sockA.next('friend.request.accepted'), 3000);
  check(
    'A nhận WS friend.request.accepted (friend = B, có isOnline)',
    acc?.data?.requestId === reqAB.id && acc.data.friend?.id === B.id && acc.data.friend.isOnline === true && acc.data.conversationId === convAB,
    acc
  );
  const cA = await withTimeout(sockA.next('conversation.created'), 3000);
  const cB = await withTimeout(sockB.next('conversation.created'), 3000);
  check(
    'A nhận conversation.created (peer = B, memberCount 2)',
    cA?.data?.conversation?.id === convAB && cA.data.conversation.type === 'direct' && cA.data.conversation.peer?.id === B.id && cA.data.conversation.memberCount === 2,
    cA
  );
  check('B nhận conversation.created (peer = A)', cB?.data?.conversation?.peer?.id === A.id, cB);

  const again = await call('POST', `/friend-requests/${reqAB.id}/accept`, { token: B.token });
  check('Chấp nhận lần 2 -> 409 INVALID_STATE', again.status === 409 && again.data.code === 'INVALID_STATE', again.data);
  const fr = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: B.id } });
  check('Đã là bạn -> 409 ALREADY_FRIENDS', fr.status === 409 && fr.data.code === 'ALREADY_FRIENDS', fr.data);
  const list = await call('GET', '/friends', { token: A.token });
  check('A có 1 bạn là B, đang online', list.data.totalItems === 1 && list.data.items[0].id === B.id && list.data.items[0].isOnline && list.data.items[0].lastSeenAt === null, list.data);
  const pub = await call('GET', `/users/${A.id}`, { token: B.token });
  check('Hồ sơ A nhìn từ B: friend', pub.data.relationship === 'friend' && pub.data.friendRequestId === null, pub.data);
}

section('Presence');
{
  const sockB2 = await openSocket(B.token);
  const ready = await sockB2.next('connection.ready');
  check('connection.ready của B có A trong onlineFriendIds', ready.data.onlineFriendIds.includes(A.id), ready.data);
  // B còn kết nối khác -> A không nhận offline
  sockB2.ws.close();
  sockB.ws.close();
  const offline = await withTimeout(sockA.next((m) => m.type === 'presence.updated' && m.data.userId === B.id, 9000), 9500);
  check('A nhận presence.updated offline của B (sau thời gian chờ) kèm lastSeenAt', offline?.data?.isOnline === false && offline.data.lastSeenAt, offline);
  const list = await call('GET', '/friends', { token: A.token });
  check('GET /friends: B offline, có lastSeenAt', list.data.items[0].isOnline === false && list.data.items[0].lastSeenAt, list.data.items[0]);

  const sockB3 = await openSocket(B.token);
  await sockB3.next('connection.ready');
  const online = await withTimeout(sockA.next((m) => m.type === 'presence.updated' && m.data.userId === B.id, 3000), 3500);
  check('A nhận presence.updated online của B', online?.data?.isOnline === true, online);

  // Tải lại trang (đóng rồi mở lại trong 5 giây) -> không phát offline/online
  sockB3.ws.close();
  await sleep(500);
  const sockB4 = await openSocket(B.token);
  await sockB4.next('connection.ready');
  const flap = await withTimeout(sockA.next((m) => m.type === 'presence.updated' && m.data.userId === B.id, 6500), 7000);
  check('Kết nối lại trong 5 giây: bạn bè không thấy nhấp nháy offline', flap === null, flap);
  globalThis.sockB = sockB4;
}

section('Hủy kết bạn');
{
  const sockB = globalThis.sockB;
  const r = await call('DELETE', `/friends/${B.id}`, { token: A.token });
  check('A hủy kết bạn B -> 204', r.status === 204, r.data);
  const evB = await withTimeout(sockB.next('friend.removed'), 3000);
  const evA = await withTimeout(sockA.next('friend.removed'), 3000);
  check('B nhận friend.removed { userId: A }', evB?.data?.userId === A.id, evB);
  check('Tab khác của A nhận friend.removed { userId: B }', evA?.data?.userId === B.id, evA);
  const again = await call('DELETE', `/friends/${B.id}`, { token: A.token });
  check('Hủy lần 2 -> 404', again.status === 404, again.data);
  const conv = await call('GET', '/friends', { token: B.token });
  check('B không còn bạn', conv.data.totalItems === 0, conv.data);

  // Kết bạn lại: dùng lại hội thoại 1-1 cũ, không phát conversation.created
  const req = await call('POST', '/friend-requests', { token: B.token, body: { receiverId: A.id } });
  check('B gửi lại lời mời cho A -> 201', req.status === 201, req.data);
  const acc = await call('POST', `/friend-requests/${req.data.id}/accept`, { token: A.token });
  check('Kết bạn lại dùng lại hội thoại cũ', acc.status === 200 && acc.data.conversationId === convAB, acc.data);
  const created = await withTimeout(sockB.next('conversation.created', 1500), 2000);
  check('Không phát conversation.created lần nữa', created === null, created);
}

section('Từ chối và hủy lời mời');
{
  const r1 = await call('POST', '/friend-requests', { token: C.token, body: { receiverId: A.id } });
  const rej = await call('POST', `/friend-requests/${r1.data.id}/reject`, { token: A.token });
  check('A từ chối lời mời của C -> 204', rej.status === 204, rej.data);
  const rej2 = await call('POST', `/friend-requests/${r1.data.id}/reject`, { token: A.token });
  check('Từ chối lần 2 -> 409 INVALID_STATE', rej2.status === 409 && rej2.data.code === 'INVALID_STATE', rej2.data);
  const r2 = await call('POST', '/friend-requests', { token: C.token, body: { receiverId: A.id } });
  check('Sau khi bị từ chối có thể gửi lại', r2.status === 201, r2.data);
  const cancel = await call('DELETE', `/friend-requests/${r2.data.id}`, { token: C.token });
  check('C hủy lời mời -> 204', cancel.status === 204, cancel.data);
  const inc = await call('GET', '/friend-requests', { token: A.token });
  check('A không còn lời mời đến', inc.data.totalItems === 0, inc.data);
}

section('Chặn / bỏ chặn');
{
  const sockB = globalThis.sockB;
  const self = await call('PUT', `/blocks/${A.id}`, { token: A.token });
  check('Tự chặn mình -> 400', self.status === 400, self.data);
  const ghost = await call('PUT', '/blocks/00000000-0000-4000-8000-000000000000', { token: A.token });
  check('Chặn người không tồn tại -> 404', ghost.status === 404, ghost.data);

  // C gửi lời mời cho A trước khi bị chặn -> lời mời bị hủy
  await call('POST', '/friend-requests', { token: C.token, body: { receiverId: A.id } });
  const bC = await call('PUT', `/blocks/${C.id}`, { token: A.token });
  check('A chặn C -> 204', bC.status === 204, bC.data);
  const out = await call('GET', '/friend-requests?direction=outgoing', { token: C.token });
  check('Lời mời đang chờ giữa A và C bị hủy', out.data.totalItems === 0, out.data);

  const bB = await call('PUT', `/blocks/${B.id}`, { token: A.token });
  check('A chặn bạn B -> 204', bB.status === 204, bB.data);
  const ev = await withTimeout(sockB.next('friend.removed'), 3000);
  check('B nhận friend.removed khi bị chặn', ev?.data?.userId === A.id, ev);
  const again = await call('PUT', `/blocks/${B.id}`, { token: A.token });
  check('Chặn lại (idempotent) -> 204', again.status === 204, again.data);

  const list = await call('GET', '/blocks', { token: A.token });
  check('GET /blocks có B và C', list.data.totalItems === 2 && list.data.items.every((x) => x.user && x.blockedAt), list.data);
  const fr = await call('GET', '/friends', { token: A.token });
  check('A không còn bạn B', fr.data.totalItems === 0, fr.data);

  const send1 = await call('POST', '/friend-requests', { token: B.token, body: { receiverId: A.id } });
  check('Người bị chặn gửi lời mời -> 403 USER_BLOCKED', send1.status === 403 && send1.data.code === 'USER_BLOCKED', send1.data);
  const send2 = await call('POST', '/friend-requests', { token: A.token, body: { receiverId: B.id } });
  check('Người chặn gửi lời mời -> 403 USER_BLOCKED', send2.status === 403 && send2.data.code === 'USER_BLOCKED', send2.data);
  const search = await call('GET', `/users/search?q=${A.username}`, { token: B.token });
  check('Người bị chặn không tìm thấy A', search.status === 200 && search.data.items.length === 0, search.data);
  const pub = await call('GET', `/users/${B.id}`, { token: A.token });
  check('Hồ sơ B nhìn từ A: blocked', pub.data.relationship === 'blocked', pub.data);

  const un = await call('DELETE', `/blocks/${B.id}`, { token: A.token });
  check('Bỏ chặn B -> 204', un.status === 204, un.data);
  const un2 = await call('DELETE', `/blocks/${B.id}`, { token: A.token });
  check('Bỏ chặn lần 2 vẫn 204', un2.status === 204, un2.data);
  const pub2 = await call('GET', `/users/${B.id}`, { token: A.token });
  check('Bỏ chặn không khôi phục bạn bè (relationship none)', pub2.data.relationship === 'none', pub2.data);
  sockB.ws.close();
}

sockA.ws.close();
summary();
