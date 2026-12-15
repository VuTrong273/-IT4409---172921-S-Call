// Smoke test các tính năng mở rộng theo FE: hồ sơ (giới tính, ngày sinh, SĐT), biệt danh, cài đặt riêng của hội thoại
// (ghim / lưu trữ / tắt thông báo), trả lời / chuyển tiếp, cảm xúc, ghim tin, quyền thành viên nhóm, xóa tin phía tôi,
// xóa lịch sử, tìm kiếm toàn cục, lọc / sắp xếp người dùng của Admin, tin hệ thống khi rời nhóm (group_leave),
// đăng ký kèm ngày sinh / số điện thoại.
//   Chạy: node tests/stage8.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định)
// Tạo 4 tài khoản tester mới; Seed Data chỉ ĐỌC (Admin mẫu `admin` chỉ dùng để xem danh sách người dùng).
import crypto from 'node:crypto';
import { call, check, login, openSocket, section, summary, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Matkhau123';
const uuid = () => crypto.randomUUID();
async function register(tag, displayName) {
  const body = { email: `s8${tag}_${suffix}@example.com`, username: `s8${tag}_${suffix}`, displayName, password: PASSWORD };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken, username: body.username };
}
async function befriend(x, y) {
  const r = await call('POST', '/friend-requests', { token: x.token, body: { receiverId: y.id } });
  const a = await call('POST', `/friend-requests/${r.data.id}/accept`, { token: y.token });
  return a.data.conversationId;
}
const send = (who, conversationId, body) =>
  call('POST', `/conversations/${conversationId}/messages`, { token: who.token, body: { clientMessageId: uuid(), type: 'text', ...body } });
const list = async (who, conversationId) => (await call('GET', `/conversations/${conversationId}/messages?limit=50`, { token: who.token })).data.items;
const conversation = async (who, conversationId) => (await call('GET', `/conversations/${conversationId}`, { token: who.token })).data;
/** Không có sự kiện khớp trong `ms` -> null. */
const quiet = (sock, match, ms = 1000) => withTimeout(sock.next(match, ms), ms + 300);
const ofMessage = (type, id) => (m) => m.type === type && (m.data.message?.id ?? m.data.messageId) === id;

// A: Lê Minh An, B: Nguyễn Văn Ánh, C: Trần Dũng, D: Phạm Đức (tên gọi An < Ánh < Dũng < Đức theo tiếng Việt)
const A = await register('a', 'Lê Minh An');
const B = await register('b', 'Nguyễn Văn Ánh');
const C = await register('c', 'Trần Dũng');
const D = await register('d', 'Phạm Đức');
const dAB = await befriend(A, B);
const dAC = await befriend(A, C);
await befriend(A, D);
const group = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: `Nhóm S8 ${suffix}`, memberIds: [B.id, C.id] } });
const G = group.data.id;

const SA = await openSocket(A.token);
const SB = await openSocket(B.token);
const SC = await openSocket(C.token);
const SD = await openSocket(D.token);
await Promise.all([SA, SB, SC, SD].map((s) => s.next('connection.ready')));

section('Hồ sơ: giới tính, ngày sinh, số điện thoại');
{
  const r = await call('PATCH', '/users/me', { token: A.token, body: { gender: 'female', dateOfBirth: '2004-03-12', phoneNumber: '0912 345.678' } });
  check('PATCH /users/me lưu gender, dateOfBirth, SĐT đã chuẩn hóa', r.status === 200 && r.data.gender === 'female' && r.data.dateOfBirth === '2004-03-12' && r.data.phoneNumber === '0912345678', r.data);
  const me = await call('GET', '/users/me', { token: A.token });
  check('GET /users/me trả đủ ba trường', me.data.gender === 'female' && me.data.dateOfBirth === '2004-03-12' && me.data.phoneNumber === '0912345678', me.data);
  const pub = await call('GET', `/users/${A.id}`, { token: B.token });
  check('Người khác thấy gender, dateOfBirth nhưng không thấy SĐT', pub.data.gender === 'female' && pub.data.dateOfBirth === '2004-03-12' && !('phoneNumber' in pub.data), pub.data);
  const intl = await call('PATCH', '/users/me', { token: A.token, body: { phoneNumber: '+84 912 345 678' } });
  check('SĐT quốc tế +84… hợp lệ, trường khác giữ nguyên', intl.data.phoneNumber === '+84912345678' && intl.data.gender === 'female', intl.data);
  const bad = [
    [{ gender: 'x' }, 'gender'],
    [{ dateOfBirth: '2004-02-30' }, 'dateOfBirth'],
    [{ dateOfBirth: '2999-01-01' }, 'dateOfBirth'],
    [{ dateOfBirth: '1899-12-31' }, 'dateOfBirth'],
    [{ phoneNumber: '12ab' }, 'phoneNumber'],
    [{ phoneNumber: '1234567' }, 'phoneNumber'],
  ];
  for (const [body, field] of bad) {
    const res = await call('PATCH', '/users/me', { token: A.token, body });
    check(`${JSON.stringify(body)} -> 400 (${field})`, res.status === 400 && res.data.details?.some((d) => d.field === field), res.data);
  }
  check('Body rỗng -> 400', (await call('PATCH', '/users/me', { token: A.token, body: {} })).status === 400);
  const clear = await call('PATCH', '/users/me', { token: A.token, body: { gender: null, dateOfBirth: '', phoneNumber: null } });
  check('null / chuỗi rỗng xóa giá trị', clear.status === 200 && clear.data.gender === null && clear.data.dateOfBirth === null && clear.data.phoneNumber === null, clear.data);
}

section('Biệt danh (chỉ người đặt thấy)');
{
  const set = await call('PUT', `/users/${B.id}/nickname`, { token: A.token, body: { nickname: '  Ánh lớp trưởng ' } });
  check('PUT nickname -> 200, đã cắt khoảng trắng', set.status === 200 && set.data.nickname === 'Ánh lớp trưởng' && set.data.userId === B.id, set.data);
  const ev = await withTimeout(SA.next('user.nickname.updated'), 2000);
  check('A nhận user.nickname.updated', ev?.data.userId === B.id && ev.data.nickname === 'Ánh lớp trưởng', ev);
  const mine = await call('GET', '/users/me/nicknames', { token: A.token });
  check('GET /users/me/nicknames có biệt danh vừa đặt', mine.data.items?.length === 1 && mine.data.items[0].nickname === 'Ánh lớp trưởng', mine.data);
  const other = await call('GET', '/users/me/nicknames', { token: B.token });
  check('B không thấy biệt danh A đặt', other.data.items?.length === 0, other.data);
  check('Đặt cho chính mình -> 400', (await call('PUT', `/users/${A.id}/nickname`, { token: A.token, body: { nickname: 'Tôi' } })).status === 400);
  check('Người không tồn tại -> 404', (await call('PUT', `/users/${uuid()}/nickname`, { token: A.token, body: { nickname: 'X' } })).status === 404);
  check('Biệt danh rỗng -> 400', (await call('PUT', `/users/${B.id}/nickname`, { token: A.token, body: { nickname: '   ' } })).status === 400);
  check('Biệt danh quá 100 ký tự -> 400', (await call('PUT', `/users/${B.id}/nickname`, { token: A.token, body: { nickname: 'x'.repeat(101) } })).status === 400);
  const del = await call('DELETE', `/users/${B.id}/nickname`, { token: A.token });
  const ev2 = await withTimeout(SA.next('user.nickname.updated'), 2000);
  check('DELETE nickname -> 204, sự kiện nickname = null', del.status === 204 && ev2?.data.nickname === null, ev2);
  check('Danh sách biệt danh trống', (await call('GET', '/users/me/nicknames', { token: A.token })).data.items.length === 0);
}

section('Cài đặt riêng của hội thoại: ghim, lưu trữ, tắt thông báo');
{
  const until = new Date(Date.now() + 3600_000).toISOString();
  const r = await call('PATCH', `/conversations/${dAB}/preferences`, { token: A.token, body: { pinned: true, archived: true, muted: true, mutedUntil: until } });
  check('PATCH preferences -> Conversation có pinned/archived/muted/mutedUntil', r.status === 200 && r.data.pinned === true && r.data.archived === true && r.data.muted === true && Date.parse(r.data.mutedUntil) === Date.parse(until), r.data);
  const ev = await withTimeout(SA.next((m) => m.type === 'conversation.preferences.updated' && m.data.conversationId === dAB), 2000);
  check('A nhận conversation.preferences.updated', ev?.data.pinned === true && ev.data.archived === true && ev.data.muted === true, ev);
  check('B không nhận sự kiện cài đặt của A', (await quiet(SB, 'conversation.preferences.updated', 600)) === null);
  const bView = await conversation(B, dAB);
  check('Cài đặt của A không ảnh hưởng B', bView.pinned === false && bView.archived === false && bView.muted === false, bView);
  const listed = (await call('GET', '/conversations', { token: A.token })).data.items.find((c) => c.id === dAB);
  check('GET /conversations có các trường cài đặt + memberPermissions null (1-1)', listed?.pinned === true && listed.memberPermissions === null && listed.clearedThroughMessageId === null, listed);

  const forever = await call('PATCH', `/conversations/${dAB}/preferences`, { token: A.token, body: { muted: true, mutedUntil: null } });
  check('muted không kèm thời hạn -> mutedUntil null', forever.data.muted === true && forever.data.mutedUntil === null, forever.data);
  const unmute = await call('PATCH', `/conversations/${dAB}/preferences`, { token: A.token, body: { muted: false } });
  check('Bật lại thông báo', unmute.data.muted === false && unmute.data.mutedUntil === null, unmute.data);
  const badCases = [
    [{}, 'body rỗng'],
    [{ pinned: 'yes' }, 'pinned không phải boolean'],
    [{ mutedUntil: until }, 'mutedUntil thiếu muted=true'],
    [{ muted: true, mutedUntil: '2000-01-01T00:00:00Z' }, 'mutedUntil trong quá khứ'],
  ];
  for (const [body, label] of badCases) {
    check(`${label} -> 400`, (await call('PATCH', `/conversations/${dAB}/preferences`, { token: A.token, body })).status === 400);
  }
  check('Người ngoài -> 404', (await call('PATCH', `/conversations/${dAB}/preferences`, { token: C.token, body: { pinned: true } })).status === 404);

  // Gửi tin vào hội thoại đang lưu trữ -> tự bỏ lưu trữ (người gửi)
  SA.events.length = 0;
  await send(A, dAB, { content: 'Bỏ lưu trữ khi gửi' });
  const unarchived = await withTimeout(SA.next((m) => m.type === 'conversation.preferences.updated' && m.data.conversationId === dAB), 2000);
  check('Gửi tin -> tự bỏ lưu trữ, có sự kiện', unarchived?.data.archived === false && (await conversation(A, dAB)).archived === false, unarchived);
}

section('Trả lời và chuyển tiếp');
let m1;
{
  m1 = (await send(B, dAB, { content: 'Tin gốc để trả lời '.repeat(15) })).data;
  const reply = await send(A, dAB, { content: 'Trả lời nè', replyToMessageId: m1.id });
  check('Trả lời -> 201, replyToMessageId + replyTo (trích ≤ 200 ký tự)', reply.status === 201 && reply.data.replyToMessageId === m1.id && reply.data.replyTo?.id === m1.id && reply.data.replyTo.sender.id === B.id && Array.from(reply.data.replyTo.content).length === 200 && reply.data.forwarded === false, reply.data);
  const ev = await withTimeout(SB.next(ofMessage('message.new', reply.data.id)), 2000);
  check('B nhận message.new có replyTo', ev?.data.message.replyTo?.id === m1.id, ev);
  const fwd = await send(A, dAC, { content: 'Tin chuyển tiếp', forwarded: true });
  check('forwarded=true được lưu', fwd.status === 201 && fwd.data.forwarded === true, fwd.data);
  const cross = await send(A, dAC, { content: 'x', replyToMessageId: m1.id });
  check('Trả lời tin ở hội thoại khác -> 400 replyToMessageId', cross.status === 400 && cross.data.details?.some((d) => d.field === 'replyToMessageId'), cross.data);
  const badType = await send(A, dAB, { content: 'x', forwarded: 'yes' });
  check('forwarded không phải boolean -> 400', badType.status === 400, badType.data);
  // Qua WebSocket
  const requestId = uuid();
  SA.send('message.send', { conversationId: dAB, clientMessageId: uuid(), type: 'text', content: 'Trả lời qua WS', replyToMessageId: m1.id }, requestId);
  const ack = await withTimeout(SA.next((m) => m.requestId === requestId), 3000);
  check('message.send qua WS hỗ trợ replyToMessageId', ack?.type === 'ack' && ack.data.message.replyTo?.id === m1.id, ack);
}

section('Cảm xúc');
{
  const r = await call('PUT', `/messages/${m1.id}/reaction`, { token: B.token, body: { emoji: '👍' } });
  check('PUT reaction -> Message có reactions', r.status === 200 && r.data.reactions?.length === 1 && r.data.reactions[0].emoji === '👍' && r.data.reactions[0].userIds.join() === B.id, r.data);
  const ev = await withTimeout(SA.next(ofMessage('message.updated', m1.id)), 2000);
  check('A nhận message.updated', ev?.data.message.reactions?.[0]?.emoji === '👍' && ev.data.locked === false, ev);
  await withTimeout(SB.next(ofMessage('message.updated', m1.id)), 2000);
  await call('PUT', `/messages/${m1.id}/reaction`, { token: A.token, body: { emoji: '❤️' } });
  const both = await call('PUT', `/messages/${m1.id}/reaction`, { token: B.token, body: { emoji: '❤️' } });
  check('Đổi cảm xúc: mỗi người một cảm xúc, gộp theo emoji', both.data.reactions.length === 1 && both.data.reactions[0].emoji === '❤️' && both.data.reactions[0].userIds.length === 2, both.data.reactions);
  SA.events.length = 0;
  await call('PUT', `/messages/${m1.id}/reaction`, { token: B.token, body: { emoji: '❤️' } });
  check('Đặt lại đúng cảm xúc cũ: không phát sự kiện', (await quiet(SA, ofMessage('message.updated', m1.id), 600)) === null);
  check('emoji ngoài danh sách -> 400', (await call('PUT', `/messages/${m1.id}/reaction`, { token: B.token, body: { emoji: '🍕' } })).status === 400);
  check('Người ngoài -> 404', (await call('PUT', `/messages/${m1.id}/reaction`, { token: C.token, body: { emoji: '👍' } })).status === 404);
  check('messageId sai định dạng -> 404', (await call('PUT', '/messages/abc/reaction', { token: B.token, body: { emoji: '👍' } })).status === 404);
  const del = await call('DELETE', `/messages/${m1.id}/reaction`, { token: B.token });
  check('DELETE reaction -> chỉ còn cảm xúc của A', del.status === 200 && del.data.reactions.length === 1 && del.data.reactions[0].userIds.join() === A.id, del.data.reactions);
}

section('Ghim tin nhắn');
{
  const r = await call('PUT', `/messages/${m1.id}/pin`, { token: A.token });
  check('1-1: cả hai người được ghim', r.status === 200 && r.data.pinnedAt && r.data.pinnedBy === A.id, r.data);
  const ev = await withTimeout(SB.next((m) => m.type === 'message.updated' && m.data.message.id === m1.id && m.data.message.pinnedAt), 2000);
  check('B nhận message.updated có pinnedAt', Boolean(ev), ev);
  const pinned = await call('GET', `/conversations/${dAB}/pinned-messages`, { token: B.token });
  check('GET pinned-messages có tin vừa ghim', pinned.status === 200 && pinned.data.items.map((m) => m.id).join() === String(m1.id), pinned.data);
  const recall = await call('POST', `/messages/${m1.id}/recall`, { token: B.token });
  check('Thu hồi tin đã ghim: bỏ ghim, xóa cảm xúc', recall.status === 200 && recall.data.recalled && recall.data.pinnedAt === null && recall.data.reactions.length === 0, recall.data);
  check('Danh sách ghim trống sau thu hồi', (await call('GET', `/conversations/${dAB}/pinned-messages`, { token: A.token })).data.items.length === 0);
  const again = await call('PUT', `/messages/${m1.id}/pin`, { token: A.token });
  check('Ghim / thả cảm xúc tin đã thu hồi -> 409 INVALID_STATE', again.status === 409 && again.data.code === 'INVALID_STATE' && (await call('PUT', `/messages/${m1.id}/reaction`, { token: A.token, body: { emoji: '👍' } })).status === 409, again.data);
  const replyRecalled = await send(A, dAB, { content: 'x', replyToMessageId: m1.id });
  check('Trả lời tin đã thu hồi -> 400', replyRecalled.status === 400, replyRecalled.data);
  const view = (await list(A, dAB)).find((m) => m.replyToMessageId === m1.id);
  check('Tin trả lời cũ: replyTo.recalled = true, content null', view?.replyTo?.recalled === true && view.replyTo.content === null, view?.replyTo);
}

section('Quyền thành viên nhóm');
let gOld;
{
  const info = await conversation(B, G);
  check('Nhóm mới: memberPermissions mặc định', info.memberPermissions?.editProfile === false && info.memberPermissions.pinMessages === false && info.memberPermissions.sendMessages === true, info.memberPermissions);
  check('Thành viên đổi tên khi chưa được phép -> 403', (await call('PATCH', `/conversations/${G}`, { token: B.token, body: { name: 'Đổi tên' } })).status === 403);
  gOld = (await send(A, G, { content: `Tin nhóm cũ zebra${suffix}` })).data;
  check('Thành viên ghim khi chưa được phép -> 403', (await call('PUT', `/messages/${gOld.id}/pin`, { token: B.token })).status === 403);
  SB.events.length = 0;
  const upd = await call('PATCH', `/conversations/${G}`, { token: A.token, body: { memberPermissions: { editProfile: true, pinMessages: true } } });
  check('Trưởng nhóm đổi quyền -> 200', upd.status === 200 && upd.data.memberPermissions.editProfile === true && upd.data.memberPermissions.pinMessages === true && upd.data.memberPermissions.sendMessages === true, upd.data);
  const ev = await withTimeout(SB.next((m) => m.type === 'conversation.updated' && m.data.conversation.id === G), 2000);
  check('Thành viên nhận conversation.updated có memberPermissions', ev?.data.conversation.memberPermissions?.editProfile === true, ev);
  const rename = await call('PATCH', `/conversations/${G}`, { token: B.token, body: { name: `Nhóm S8 đổi ${suffix}` } });
  check('Thành viên đổi tên khi được phép -> 200', rename.status === 200 && rename.data.name === `Nhóm S8 đổi ${suffix}`, rename.data);
  check('Thành viên đổi quyền -> 403', (await call('PATCH', `/conversations/${G}`, { token: B.token, body: { memberPermissions: { sendMessages: false } } })).status === 403);
  check('Thành viên ghim khi được phép -> 200', (await call('PUT', `/messages/${gOld.id}/pin`, { token: B.token })).status === 200);
  check('Khóa quyền sai tên -> 400', (await call('PATCH', `/conversations/${G}`, { token: A.token, body: { memberPermissions: { editInfo: true } } })).status === 400);
  check('Giá trị quyền không phải boolean -> 400', (await call('PATCH', `/conversations/${G}`, { token: A.token, body: { memberPermissions: { pinMessages: 1 } } })).status === 400);
  check('Đổi quyền ở hội thoại 1-1 -> lỗi', (await call('PATCH', `/conversations/${dAB}`, { token: A.token, body: { memberPermissions: { pinMessages: true } } })).status >= 400);

  await call('PATCH', `/conversations/${G}`, { token: A.token, body: { memberPermissions: { sendMessages: false } } });
  const blocked = await send(B, G, { content: 'Không được gửi' });
  check('Nhóm chỉ Trưởng nhóm gửi tin: thành viên -> 403 FORBIDDEN', blocked.status === 403 && blocked.data.code === 'FORBIDDEN', blocked.data);
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF\n')], { type: 'application/pdf' }), 'a.pdf');
  check('… và không tải tệp lên được -> 403', (await call('POST', `/conversations/${G}/attachments`, { token: B.token, form })).status === 403);
  const requestId = uuid();
  SB.send('message.send', { conversationId: G, clientMessageId: uuid(), type: 'text', content: 'qua WS' }, requestId);
  const err = await withTimeout(SB.next((m) => m.requestId === requestId), 3000);
  check('… qua WS -> error FORBIDDEN', err?.type === 'error' && err.data.code === 'FORBIDDEN', err);
  check('Trưởng nhóm vẫn gửi được', (await send(A, G, { content: 'Trưởng nhóm gửi' })).status === 201);
  await call('PATCH', `/conversations/${G}`, { token: A.token, body: { memberPermissions: { sendMessages: true } } });
  check('Mở lại quyền gửi -> thành viên gửi được', (await send(B, G, { content: 'Gửi lại được' })).status === 201);
}

section('Thành viên vào sau không thấy tin cũ qua trả lời / sự kiện');
{
  const add = await call('POST', `/conversations/${G}/members`, { token: A.token, body: { userIds: [D.id] } });
  check('Thêm D vào nhóm', add.status === 200 || add.status === 201, add.data);
  const reply = await send(B, G, { content: 'Trả lời tin cũ', replyToMessageId: gOld.id });
  const dEv = await withTimeout(SD.next(ofMessage('message.new', reply.data.id)), 2000);
  check('D nhận tin trả lời với replyTo = null (vẫn giữ replyToMessageId)', dEv?.data.message.replyTo === null && dEv.data.message.replyToMessageId === gOld.id, dEv?.data.message);
  const dList = (await list(D, G)).find((m) => m.id === reply.data.id);
  check('Lịch sử của D: replyTo = null', dList && dList.replyTo === null, dList);
  check('B vẫn thấy replyTo', reply.data.replyTo?.id === gOld.id);
  SD.events.length = 0;
  await call('PUT', `/messages/${gOld.id}/reaction`, { token: B.token, body: { emoji: '😂' } });
  check('D không nhận message.updated của tin trước khi vào nhóm', (await quiet(SD, ofMessage('message.updated', gOld.id), 600)) === null);
  check('D thả cảm xúc tin trước khi vào nhóm -> 404', (await call('PUT', `/messages/${gOld.id}/reaction`, { token: D.token, body: { emoji: '👍' } })).status === 404);
  const dD = await send(D, G, { content: 'x', replyToMessageId: gOld.id });
  check('D trả lời tin trước khi vào nhóm -> 400', dD.status === 400, dD.data);
  const pinned = await call('GET', `/conversations/${G}/pinned-messages`, { token: D.token });
  check('D không thấy tin ghim trước khi vào nhóm', pinned.data.items.length === 0, pinned.data);
}

section('Xóa tin phía tôi');
let c1, c2, c3;
{
  c1 = (await send(A, dAC, { content: `Một zebra${suffix}` })).data;
  c2 = (await send(A, dAC, { content: `Hai zebra${suffix}` })).data;
  c3 = (await send(A, dAC, { content: 'Ba' })).data;
  const del = await call('DELETE', `/messages/${c2.id}`, { token: C.token });
  check('DELETE /messages/{id} -> 204', del.status === 204, del.data);
  const ev = await withTimeout(SC.next((m) => m.type === 'message.hidden' && m.data.messageId === c2.id), 2000);
  check('C nhận message.hidden', ev?.data.conversationId === dAC, ev);
  check('A không nhận message.hidden', (await quiet(SA, 'message.hidden', 600)) === null);
  check('Lịch sử của C không còn tin đã xóa', !(await list(C, dAC)).some((m) => m.id === c2.id));
  check('A vẫn thấy tin', (await list(A, dAC)).some((m) => m.id === c2.id));
  check('Xóa lần nữa vẫn 204 (idempotent)', (await call('DELETE', `/messages/${c2.id}`, { token: C.token })).status === 204);
  check('Thả cảm xúc tin đã xóa phía mình -> 404', (await call('PUT', `/messages/${c2.id}/reaction`, { token: C.token, body: { emoji: '👍' } })).status === 404);
  const search = await call('GET', `/conversations/${dAC}/messages/search?q=zebra${suffix}`, { token: C.token });
  check('Tìm trong hội thoại bỏ qua tin đã xóa phía mình', search.data.items.map((m) => m.id).join() === String(c1.id), search.data.items.map((m) => m.id));
  check('Người ngoài xóa -> 404', (await call('DELETE', `/messages/${c1.id}`, { token: B.token })).status === 404);
}

section('Tìm kiếm toàn cục');
{
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF\n')], { type: 'application/pdf' }), `bao-cao-zebra${suffix}.pdf`);
  const up = await call('POST', `/conversations/${dAB}/attachments`, { token: A.token, form });
  const fileMsg = await send(A, dAB, { type: 'file', attachmentIds: [up.data.id] });
  check('Gửi tệp để tìm theo tên', fileMsg.status === 201, fileMsg.data);
  const all = await call('GET', `/messages/search?q=ZEBRA${suffix}`, { token: A.token });
  const ids = all.data.items?.map((m) => m.id) ?? [];
  check('A tìm thấy tin ở nhiều hội thoại (nhóm, 1-1, tệp), mới -> cũ', all.status === 200 && [gOld.id, c1.id, c2.id, fileMsg.data.id].every((id) => ids.includes(id)) && ids.every((id, i) => i === 0 || id < ids[i - 1]), ids);
  const cIds = (await call('GET', `/messages/search?q=zebra${suffix}`, { token: C.token })).data.items.map((m) => m.id);
  check('C: không thấy tin đã xóa phía mình, không thấy hội thoại không tham gia', cIds.includes(c1.id) && !cIds.includes(c2.id) && !cIds.includes(fileMsg.data.id) && cIds.includes(gOld.id), cIds);
  const dIds = (await call('GET', `/messages/search?q=zebra${suffix}`, { token: D.token })).data.items.map((m) => m.id);
  check('D (vào nhóm sau) không thấy tin cũ', !dIds.includes(gOld.id), dIds);
  const files = (await call('GET', `/messages/search?q=zebra${suffix}&kind=file`, { token: A.token })).data.items.map((m) => m.id);
  const texts = (await call('GET', `/messages/search?q=zebra${suffix}&kind=text`, { token: A.token })).data.items.map((m) => m.id);
  check('kind=file chỉ trả tin tệp, kind=text chỉ trả tin văn bản', files.join() === String(fileMsg.data.id) && !texts.includes(fileMsg.data.id) && texts.includes(c1.id), { files, texts });
  const page = await call('GET', `/messages/search?q=zebra${suffix}&limit=2`, { token: A.token });
  const page2 = await call('GET', `/messages/search?q=zebra${suffix}&limit=2&before=${page.data.nextBefore}`, { token: A.token });
  check('Phân trang bằng before / nextBefore', page.data.items.length === 2 && page.data.hasMore === true && page2.data.items[0].id < page.data.items[1].id, [page.data, page2.data.items.map((m) => m.id)]);
  check('Thiếu q -> 400, kind sai -> 400', (await call('GET', '/messages/search', { token: A.token })).status === 400 && (await call('GET', '/messages/search?q=a&kind=img', { token: A.token })).status === 400);

  const setPin = await call('PUT', `/conversations/${dAC}/pin`, { token: A.token, body: { pin: '2468' } });
  const locked = (await call('GET', `/messages/search?q=zebra${suffix}`, { token: A.token })).data.items.map((m) => m.id);
  check('Hội thoại đã đặt PIN không xuất hiện trong tìm kiếm toàn cục', setPin.status < 300 && !locked.includes(c1.id) && locked.includes(gOld.id), locked);
}

section('Xóa lịch sử phía tôi');
{
  const cleared = await call('POST', `/conversations/${dAC}/clear-history`, { token: C.token });
  check('clear-history -> clearedThroughMessageId = tin mới nhất', cleared.status === 200 && cleared.data.clearedThroughMessageId === c3.id, cleared.data);
  const ev = await withTimeout(SC.next((m) => m.type === 'conversation.preferences.updated' && m.data.conversationId === dAC), 2000);
  check('C nhận conversation.preferences.updated', ev?.data.clearedThroughMessageId === c3.id, ev);
  check('Lịch sử của C trống', (await list(C, dAC)).length === 0);
  const cView = await conversation(C, dAC);
  check('Conversation của C: lastMessage null, unreadCount 0', cView.lastMessage === null && cView.unreadCount === 0 && cView.clearedThroughMessageId === c3.id, cView);
  // A đã đặt PIN cho dAC ở trên, nên A đọc lịch sử cần unlock token
  const unlock = await call('POST', `/conversations/${dAC}/pin/verify`, { token: A.token, body: { pin: '2468' } });
  const unlocked = { 'X-Conversation-Unlock-Token': unlock.data.unlockToken };
  const aList = await call('GET', `/conversations/${dAC}/messages`, { token: A.token, headers: unlocked });
  check('A vẫn thấy đủ tin', aList.data.items?.some((m) => m.id === c1.id), aList.data);
  const newer = (await call('POST', `/conversations/${dAC}/messages`, { token: A.token, headers: unlocked, body: { clientMessageId: uuid(), type: 'text', content: 'Tin sau khi xóa lịch sử' } })).data;
  const after = await list(C, dAC);
  check('Tin mới sau khi xóa lịch sử vẫn hiện', after.map((m) => m.id).join() === String(newer.id), after.map((m) => m.id));
  check('C trả lời tin đã bị xóa lịch sử -> 400', (await send(C, dAC, { content: 'x', replyToMessageId: c1.id })).status === 400);
  const older = await call('POST', `/conversations/${dAC}/clear-history`, { token: C.token, body: { throughMessageId: c1.id } });
  check('throughMessageId nhỏ hơn mốc cũ: giữ nguyên mốc', older.data.clearedThroughMessageId === c3.id, older.data);
  check('throughMessageId không thuộc hội thoại -> 400', (await call('POST', `/conversations/${dAC}/clear-history`, { token: C.token, body: { throughMessageId: gOld.id } })).status === 400);
  check('A xóa lịch sử hội thoại có PIN khi chưa mở khóa -> 423', (await call('POST', `/conversations/${dAC}/clear-history`, { token: A.token })).status === 423);
}

section('Admin: lọc theo ngày tạo, sắp xếp theo tên gọi');
{
  const at = (await login('admin')).tokens.accessToken;
  const names = (await call('GET', `/admin/users?q=${suffix}&sort=givenName`, { token: at })).data.items.map((u) => u.displayName);
  check('sort=givenName: An < Ánh < Dũng < Đức', names.join('|') === 'Lê Minh An|Nguyễn Văn Ánh|Trần Dũng|Phạm Đức', names);
  const desc = (await call('GET', `/admin/users?q=${suffix}&sort=-givenName`, { token: at })).data.items.map((u) => u.displayName);
  check('sort=-givenName đảo ngược', desc.join('|') === [...names].reverse().join('|'), desc);
  const detail = (await call('GET', `/admin/users/${C.id}`, { token: at })).data;
  check('Chi tiết người dùng (Admin) có gender / dateOfBirth / phoneNumber', ['gender', 'dateOfBirth', 'phoneNumber'].every((k) => k in detail), detail);
  const cCreated = detail.createdAt;
  const from = (await call('GET', `/admin/users?q=${suffix}&from=${encodeURIComponent(cCreated)}&sort=username`, { token: at })).data.items.map((u) => u.username);
  const to = (await call('GET', `/admin/users?q=${suffix}&to=${encodeURIComponent(cCreated)}&sort=username`, { token: at })).data.items.map((u) => u.username);
  check('from (bao gồm mốc): C, D', from.join() === [C.username, D.username].join(), from);
  check('to (bao gồm mốc): A, B, C', to.join() === [A.username, B.username, C.username].join(), to);
  check('from > to -> 400', (await call('GET', `/admin/users?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z`, { token: at })).status === 400);
  check('from sai định dạng -> 400', (await call('GET', '/admin/users?from=hôm-qua', { token: at })).status === 400);
}

section('Tin hệ thống khi thành viên tự rời nhóm (group_leave)');
{
  // Nhóm G lúc này: A (Trưởng nhóm), B, C, D
  for (const s of [SA, SB, SC, SD]) s.events.length = 0;
  const leave = await call('DELETE', `/conversations/${G}/members/${C.id}`, { token: C.token });
  check('C tự rời nhóm -> 204', leave.status === 204, leave.data);
  const evB = await withTimeout(SB.next((m) => m.type === 'message.new' && m.data.message.conversationId === G && m.data.message.type === 'group_leave'), 2000);
  const sys = evB?.data.message;
  check('B nhận message.new type = group_leave, content = tên hiển thị của C, không có người gửi', sys?.content === 'Trần Dũng' && sys.sender === null, sys);
  const evA = await withTimeout(SA.next(ofMessage('message.new', sys?.id)), 2000);
  const evD = await withTimeout(SD.next(ofMessage('message.new', sys?.id)), 2000);
  check('A và D (vào nhóm sau) cũng nhận', Boolean(evA && evD));
  check('C (người rời) không nhận tin này', (await quiet(SC, ofMessage('message.new', sys?.id), 600)) === null);
  check('Lịch sử nhóm và lastMessage có tin rời nhóm', (await list(A, G)).some((m) => m.id === sys?.id) && (await conversation(B, G)).lastMessage?.id === sys?.id);
  const react = await call('PUT', `/messages/${sys?.id}/reaction`, { token: B.token, body: { emoji: '👍' } });
  check('Thả cảm xúc tin hệ thống -> 409 INVALID_STATE', react.status === 409 && react.data.code === 'INVALID_STATE', react.data);
  check('Ghim tin hệ thống -> 409', (await call('PUT', `/messages/${sys?.id}/pin`, { token: A.token })).status === 409);
  check('Trả lời tin hệ thống -> 400', (await send(B, G, { content: 'x', replyToMessageId: sys?.id })).status === 400);
  check('Thu hồi tin hệ thống -> 403', (await call('POST', `/messages/${sys?.id}/recall`, { token: A.token })).status === 403);
  const inConv = (await call('GET', `/conversations/${G}/messages/search?q=${encodeURIComponent('Trần Dũng')}`, { token: B.token })).data.items ?? [];
  const global = (await call('GET', `/messages/search?q=${encodeURIComponent('Trần Dũng')}`, { token: B.token })).data.items ?? [];
  check('Tìm kiếm (trong hội thoại và toàn cục) không trả tin hệ thống', !inConv.some((m) => m.id === sys?.id) && !global.some((m) => m.id === sys?.id), { inConv, global });

  SB.events.length = 0;
  const kick = await call('DELETE', `/conversations/${G}/members/${D.id}`, { token: A.token });
  check('Trưởng nhóm xóa D -> 204, không tạo tin rời nhóm', kick.status === 204 &&
    (await quiet(SB, (m) => m.type === 'message.new' && m.data.message.type === 'group_leave', 800)) === null, kick.data);
}

section('Đăng ký kèm ngày sinh, số điện thoại (tùy chọn)');
{
  const tag = Math.random().toString(36).slice(2, 8);
  const body = { email: `s8r_${tag}@example.com`, username: `s8r_${tag}`, displayName: 'Tester Đăng Ký', password: PASSWORD };
  const r = await call('POST', '/auth/register', { body: { ...body, dateOfBirth: '2003-05-20', phoneNumber: '0987 654.321' } });
  check('Đăng ký có ngày sinh + SĐT -> 201, SĐT đã chuẩn hóa', r.status === 201 && r.data.user.dateOfBirth === '2003-05-20' && r.data.user.phoneNumber === '0987654321', r.data);
  const me = await call('GET', '/users/me', { token: r.data.tokens?.accessToken });
  check('GET /users/me trả lại đúng hai trường', me.data.dateOfBirth === '2003-05-20' && me.data.phoneNumber === '0987654321', me.data);
  const plain = await call('POST', '/auth/register', { body: { ...body, email: `s8s_${tag}@example.com`, username: `s8s_${tag}` } });
  check('Không gửi hai trường -> 201, giá trị null', plain.status === 201 && plain.data.user.dateOfBirth === null && plain.data.user.phoneNumber === null, plain.data.user);
  const badDate = await call('POST', '/auth/register', { body: { ...body, email: `s8t_${tag}@example.com`, username: `s8t_${tag}`, dateOfBirth: '2003-02-30' } });
  const badPhone = await call('POST', '/auth/register', { body: { ...body, email: `s8u_${tag}@example.com`, username: `s8u_${tag}`, phoneNumber: '12ab' } });
  check('Ngày sinh / SĐT sai -> 400 kèm tên trường', badDate.status === 400 && JSON.stringify(badDate.data).includes('dateOfBirth') &&
    badPhone.status === 400 && JSON.stringify(badPhone.data).includes('phoneNumber'), [badDate.data, badPhone.data]);
}

for (const s of [SA, SB, SC, SD]) s.ws.close();
summary();
