// Smoke test Chặng 4: Tin nhắn realtime (REST + WebSocket), đã xem, đang soạn, thu hồi, tìm kiếm, PIN theo kết nối.
//   Chạy: node tests/stage4.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định; SKIP_PIN=1 khi chạy qua tên miền công khai)
// Tạo 4 tài khoản tester mới. Seed Data chỉ ĐỌC (riêng PIN 1234 của minhanh–hoangnam được nhập ĐÚNG để lấy unlock token).
import crypto from 'node:crypto';
import { call, check, login, openSocket, section, sleep, summary, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Matkhau123';
const uuid = () => crypto.randomUUID();
async function register(tag, displayName) {
  const body = { email: `s4${tag}_${suffix}@example.com`, username: `s4${tag}_${suffix}`, displayName, password: PASSWORD };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken };
}
async function befriend(x, y) {
  const r = await call('POST', '/friend-requests', { token: x.token, body: { receiverId: y.id } });
  const a = await call('POST', `/friend-requests/${r.data.id}/accept`, { token: y.token });
  return a.data.conversationId;
}
/** Gửi frame có requestId và chờ ack/error tương ứng. */
async function request(sock, type, data, timeout = 3000) {
  const requestId = uuid();
  sock.send(type, data, requestId);
  return withTimeout(sock.next((m) => m.requestId === requestId, timeout), timeout + 500);
}
const quiet = (sock, match, ms = 1200) => withTimeout(sock.next(match, ms), ms + 300);

section('Dữ liệu mẫu (chỉ đọc)');
const minhanh = await login('minhanh');
const mt = minhanh.tokens.accessToken;
const convs = (await call('GET', '/conversations', { token: mt })).data.items;
const btl = convs.find((c) => c.name === 'BTL Web 36');
const cab = convs.find((c) => c.peer?.username === 'quocbao');
const cac = convs.find((c) => c.peer?.username === 'hoangnam');
{
  const p1 = await call('GET', `/conversations/${btl.id}/messages`, { token: mt });
  check('BTL: 20 tin mới nhất, mới -> cũ, hasMore, nextBefore', p1.status === 200 && p1.data.items.length === 20 && p1.data.hasMore === true && p1.data.nextBefore === p1.data.items[19].id && p1.data.items[0].id > p1.data.items[19].id, p1.data);
  let all = [...p1.data.items];
  let next = p1.data.nextBefore;
  while (next) {
    const r = await call('GET', `/conversations/${btl.id}/messages?before=${next}`, { token: mt });
    all = all.concat(r.data.items);
    next = r.data.nextBefore;
  }
  check('Cuộn hết lịch sử BTL: 48 tin, không trùng', all.length === 48 && new Set(all.map((m) => m.id)).size === 48, all.length);
  const ghost = all.find((m) => m.sender?.displayName === 'Người dùng đã xóa');
  check('Tin của tài khoản đã xóa: sender "Người dùng đã xóa", không ảnh', ghost && ghost.sender.avatarUrl === null, ghost);
  const file = all.find((m) => m.type === 'file' && m.attachments[0]?.fileName === 'bao-cao-tuan-5.pdf');
  check('Tin tệp có Attachment (presigned url, urlExpiresAt, sizeBytes)', file?.attachments[0].url.startsWith('http') && file.attachments[0].urlExpiresAt && file.attachments[0].sizeBytes === 706 && file.attachments[0].mimeType === 'application/pdf', file);
  if (file) {
    const dl = await fetch(file.attachments[0].url);
    check('Tải được tệp qua presigned URL', dl.status === 200, dl.status);
  }
  const limit = await call('GET', `/conversations/${btl.id}/messages?limit=51`, { token: mt });
  check('limit=51 -> 400', limit.status === 400, limit.data);
  const both = await call('GET', `/conversations/${btl.id}/messages?before=5&after=1`, { token: mt });
  check('before + after cùng lúc -> 400', both.status === 400, both.data);

  const ab = await call('GET', `/conversations/${cab.id}/messages`, { token: mt });
  const recalled = ab.data.items.find((m) => m.recalled);
  check('Tin đã thu hồi: content null, attachments [], recalledAt', recalled && recalled.content === null && recalled.attachments.length === 0 && recalled.recalledAt, recalled);
  const video = ab.data.items.find((m) => m.type === 'call' && m.call?.callType === 'video');
  check('Tin cuộc gọi video: call summary 195 giây, có chia sẻ màn hình', video?.call.durationSeconds === 195 && video.call.screenShared === true && video.call.status === 'ended', video);
  const missed = ab.data.items.find((m) => m.type === 'call' && m.call?.status === 'missed');
  check('Tin cuộc gọi nhỡ: durationSeconds null', missed && missed.call.durationSeconds === null, missed);
  const image = ab.data.items.find((m) => m.type === 'image');
  check('Tin ảnh: kind image, width/height', image?.attachments[0]?.kind === 'image' && image.attachments[0].width === 640, image);
  const recallCall = await call('POST', `/messages/${video.id}/recall`, { token: mt });
  check('Thu hồi tin cuộc gọi -> 409 INVALID_STATE', recallCall.status === 409 && recallCall.data.code === 'INVALID_STATE', recallCall.data);

  const s = await call('GET', `/conversations/${btl.id}/messages/search?q=${encodeURIComponent('BÁO CÁO')}`, { token: mt });
  check('Tìm "BÁO CÁO" (không phân biệt hoa thường) thấy tin báo cáo tuần 5', s.status === 200 && s.data.items.some((m) => m.content.includes('báo cáo tiến độ tuần 5')), s.data);
  const pct = await call('GET', `/conversations/${btl.id}/messages/search?q=%25`, { token: mt });
  check('Tìm "%" được escape (không khớp mọi tin)', pct.status === 200 && pct.data.items.length < 20, pct.data.items.length);
  const sRecalled = await call('GET', `/conversations/${cab.id}/messages/search?q=${encodeURIComponent('nhầm tab')}`, { token: mt });
  check('Tìm kiếm bỏ qua tin đã thu hồi', sRecalled.data.items.length === 0, sRecalled.data);
  const noQ = await call('GET', `/conversations/${btl.id}/messages/search`, { token: mt });
  check('Thiếu q -> 400', noQ.status === 400, noQ.data);

  const locked = await call('GET', `/conversations/${cac.id}/messages`, { token: mt });
  check('Hội thoại khóa PIN, thiếu token -> 423 CONVERSATION_LOCKED', locked.status === 423 && locked.data.code === 'CONVERSATION_LOCKED', locked.data);
  const lockedSearch = await call('GET', `/conversations/${cac.id}/messages/search?q=a`, { token: mt });
  check('Tìm kiếm khi khóa -> 423', lockedSearch.status === 423, lockedSearch.data);
  const wrongToken = await call('GET', `/conversations/${cac.id}/messages`, { token: mt, headers: { 'X-Conversation-Unlock-Token': 'abc' } });
  check('Token sai -> 423', wrongToken.status === 423, wrongToken.data);
  const v = await call('POST', `/conversations/${cac.id}/pin/verify`, { token: mt, body: { pin: '1234' } });
  const open = await call('GET', `/conversations/${cac.id}/messages`, { token: mt, headers: { 'X-Conversation-Unlock-Token': v.data.unlockToken } });
  check('Có unlock token -> đọc được 4 tin', open.status === 200 && open.data.items.length === 4, open.data);
}

const A = await register('a', 'An Bốn');
const B = await register('b', 'Bình Bốn');
const C = await register('c', 'Chi Bốn');
const convAB = await befriend(A, B);
await befriend(A, C);

const A1 = await openSocket(A.token);
const A2 = await openSocket(A.token);
const B1 = await openSocket(B.token);
const C1 = await openSocket(C.token);
await Promise.all([A1, A2, B1, C1].map((s) => s.next('connection.ready')));

section('Gửi tin qua WebSocket');
let m1;
{
  const cid = uuid();
  const ack = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: cid, type: 'text', content: 'Xin chào Bình 👋' });
  m1 = ack?.data?.message;
  check('ack { message } đúng schema', ack?.type === 'ack' && m1?.id && m1.clientMessageId === cid && m1.sender.id === A.id && m1.content === 'Xin chào Bình 👋' && m1.recalled === false && Array.isArray(m1.attachments), ack);
  const nb = await withTimeout(B1.next((m) => m.type === 'message.new' && m.data.message.id === m1.id), 3000);
  check('B nhận message.new (locked=false)', nb?.data?.locked === false && nb.data.message.content === m1.content, nb);
  const na2 = await withTimeout(A2.next((m) => m.type === 'message.new' && m.data.message.id === m1.id), 3000);
  check('Tab khác của A cũng nhận message.new', na2 !== null, na2);
  const na1 = await quiet(A1, (m) => m.type === 'message.new' && m.data.message.id === m1.id);
  check('Kết nối gửi không nhận message.new (chỉ nhận ack)', na1 === null, na1);

  const dup = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: cid, type: 'text', content: 'Xin chào Bình 👋' });
  check('Gửi lại cùng clientMessageId -> ack tin cũ', dup?.data?.message?.id === m1.id, dup);
  const dupB = await quiet(B1, (m) => m.type === 'message.new' && m.data.message.id === m1.id);
  check('Không phát message.new lần nữa', dupB === null, dupB);

  const blank = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: '   ' });
  check('Chỉ khoảng trắng -> error VALIDATION_ERROR', blank?.type === 'error' && blank.data.code === 'VALIDATION_ERROR', blank);
  const long = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'a'.repeat(5001) });
  check('5001 ký tự -> error VALIDATION_ERROR', long?.type === 'error' && long.data.code === 'VALIDATION_ERROR', long);
  const max = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'a'.repeat(5000) });
  check('Đúng 5000 ký tự -> ack', max?.type === 'ack', max?.data?.code);
  const noCid = await request(A1, 'message.send', { conversationId: convAB, type: 'text', content: 'x' });
  check('Thiếu clientMessageId -> error', noCid?.type === 'error', noCid);
  const other = await request(A1, 'message.send', { conversationId: uuid(), clientMessageId: uuid(), type: 'text', content: 'x' });
  check('Hội thoại không phải của mình -> NOT_FOUND', other?.data?.code === 'NOT_FOUND', other);
  const imgNoFile = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'image', attachmentIds: [uuid()] });
  check('Ảnh với attachmentId không tồn tại -> VALIDATION_ERROR', imgNoFile?.data?.code === 'VALIDATION_ERROR', imgNoFile);
  const unknown = await request(A1, 'message.unknown', {});
  check('Sự kiện lạ -> UNKNOWN_EVENT', unknown?.data?.code === 'UNKNOWN_EVENT', unknown);
}

section('Gửi tin qua REST (dự phòng)');
let m2;
{
  const cid = uuid();
  const r = await call('POST', `/conversations/${convAB}/messages`, { token: B.token, body: { clientMessageId: cid, type: 'text', content: 'Chào An, mình là Bình' } });
  m2 = r.data;
  check('POST messages -> 201', r.status === 201 && m2.sender.id === B.id, r.data);
  const again = await call('POST', `/conversations/${convAB}/messages`, { token: B.token, body: { clientMessageId: cid, type: 'text', content: 'Chào An, mình là Bình' } });
  check('Gửi lại cùng clientMessageId -> 200 tin cũ', again.status === 200 && again.data.id === m2.id, again.data);
  const na = await withTimeout(A1.next((m) => m.type === 'message.new' && m.data.message.id === m2.id), 3000);
  check('A nhận message.new từ tin gửi qua REST', na !== null, na);
  const nb = await withTimeout(B1.next((m) => m.type === 'message.new' && m.data.message.id === m2.id), 3000);
  check('Mọi kết nối của người gửi qua REST cũng nhận', nb !== null, nb);
  const conv = await call('GET', `/conversations/${convAB}`, { token: A.token });
  check('A: unreadCount = 1, lastMessage là tin của B', conv.data.unreadCount === 1 && conv.data.lastMessage?.id === m2.id && conv.data.lastMessageAt, conv.data);
}

section('Lịch sử và đồng bộ');
{
  const r = await call('GET', `/conversations/${convAB}/messages`, { token: B.token });
  check('B thấy 3 tin, mới -> cũ, hasMore=false, nextBefore=null', r.data.items.length === 3 && r.data.items[0].id === m2.id && r.data.hasMore === false && r.data.nextBefore === null, r.data);
  const after = await call('GET', `/conversations/${convAB}/messages?after=${m1.id}`, { token: B.token });
  check('after=<tin đầu>: chỉ các tin mới hơn, mới -> cũ', after.data.items.length === 2 && after.data.items[0].id === m2.id && after.data.items.every((m) => m.id > m1.id), after.data);
  const lim = await call('GET', `/conversations/${convAB}/messages?limit=1`, { token: B.token });
  check('limit=1 -> hasMore, nextBefore', lim.data.items.length === 1 && lim.data.hasMore && lim.data.nextBefore === m2.id, lim.data);
}

section('Đã xem');
{
  const ack = await request(A1, 'message.read', { conversationId: convAB, lastReadMessageId: m2.id });
  check('message.read -> ack', ack?.type === 'ack', ack);
  const ev = await withTimeout(B1.next((m) => m.type === 'conversation.read'), 3000);
  check('B nhận conversation.read (Đã xem)', ev?.data?.userId === A.id && ev.data.lastReadMessageId === m2.id && ev.data.readAt, ev);
  const evA2 = await withTimeout(A2.next((m) => m.type === 'conversation.read'), 3000);
  check('Tab khác của A cũng nhận (đồng bộ số chưa đọc)', evA2 !== null, evA2);
  const conv = await call('GET', `/conversations/${convAB}`, { token: A.token });
  check('unreadCount về 0', conv.data.unreadCount === 0, conv.data);
  const back = await call('POST', `/conversations/${convAB}/read`, { token: A.token, body: { lastReadMessageId: m1.id } });
  check('REST đánh dấu lùi lại -> 204 nhưng không đổi', back.status === 204, back.data);
  const noEv = await quiet(B1, (m) => m.type === 'conversation.read');
  check('Con trỏ không lùi -> không phát sự kiện', noEv === null, noEv);
  const bad = await call('POST', `/conversations/${convAB}/read`, { token: A.token, body: { lastReadMessageId: 1 } });
  check('Tin không thuộc hội thoại -> 404', bad.status === 404, bad.data);
}

section('Đang soạn tin');
{
  B1.send('typing.update', { conversationId: convAB, isTyping: true });
  const on = await withTimeout(A1.next((m) => m.type === 'typing.updated'), 3000);
  check('A nhận typing.updated (isTyping=true)', on?.data?.userId === B.id && on.data.isTyping === true, on);
  const off = await withTimeout(A1.next((m) => m.type === 'typing.updated', 7000), 7500);
  check('Tự tắt sau 5 giây', off?.data?.isTyping === false, off);

  B1.send('typing.update', { conversationId: convAB, isTyping: true });
  B1.send('typing.update', { conversationId: convAB, isTyping: true });
  await withTimeout(A1.next((m) => m.type === 'typing.updated' && m.data.isTyping), 3000);
  const dupe = await quiet(A1, (m) => m.type === 'typing.updated' && m.data.isTyping, 600);
  check('Gửi dồn dập: tối đa 1 lần / giây', dupe === null, dupe);
  await request(B1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'gõ xong rồi' });
  const stop = await withTimeout(A1.next((m) => m.type === 'typing.updated' && !m.data.isTyping), 3000);
  check('Gửi tin -> tắt trạng thái soạn tin ngay', stop !== null, stop);
}

section('Thu hồi');
{
  const byB = await request(B1, 'message.recall', { messageId: m1.id });
  check('Thu hồi tin của người khác -> FORBIDDEN', byB?.data?.code === 'FORBIDDEN', byB);
  const ack = await request(A1, 'message.recall', { messageId: m1.id });
  check('A thu hồi -> ack { message } recalled', ack?.data?.message?.recalled === true && ack.data.message.content === null && ack.data.message.recalledAt, ack);
  const ev = await withTimeout(B1.next('message.recalled'), 3000);
  check('B nhận message.recalled', ev?.data?.messageId === m1.id && ev.data.conversationId === convAB && ev.data.recalledAt, ev);
  const again = await call('POST', `/messages/${m1.id}/recall`, { token: A.token });
  check('Thu hồi lần 2 qua REST -> 200 (idempotent)', again.status === 200 && again.data.recalled, again.data);
  const none = await call('POST', '/messages/999999999/recall', { token: A.token });
  check('Tin không tồn tại -> 404', none.status === 404, none.data);
  const s = await call('GET', `/conversations/${convAB}/messages/search?q=${encodeURIComponent('xin chào')}`, { token: B.token });
  check('Tin đã thu hồi không còn trong kết quả tìm kiếm', s.data.items.length === 0, s.data);
  const s2 = await call('GET', `/conversations/${convAB}/messages/search?q=${encodeURIComponent('bình')}`, { token: B.token });
  check('Tìm thấy tin còn hiệu lực', s2.data.items.length === 1 && s2.data.items[0].id === m2.id, s2.data);
}

section('Chặn');
{
  await call('PUT', `/blocks/${A.id}`, { token: B.token });
  const r = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'còn đó không' });
  check('Bị chặn -> error USER_BLOCKED', r?.data?.code === 'USER_BLOCKED', r);
  const rest = await call('POST', `/conversations/${convAB}/messages`, { token: B.token, body: { clientMessageId: uuid(), type: 'text', content: 'x' } });
  check('Người chặn cũng không gửi được -> 403 USER_BLOCKED', rest.status === 403 && rest.data.code === 'USER_BLOCKED', rest.data);
  const hist = await call('GET', `/conversations/${convAB}/messages`, { token: A.token });
  check('Vẫn xem lại được lịch sử', hist.status === 200 && hist.data.items.length > 0, hist.status);
  await call('DELETE', `/blocks/${A.id}`, { token: B.token });
  await befriend(B, A);
}

section('Nhóm và thời điểm tham gia');
{
  const g = (await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'Nhóm Bốn', memberIds: [B.id, C.id] } })).data;
  const ack = await request(A1, 'message.send', { conversationId: g.id, clientMessageId: uuid(), type: 'text', content: 'chào cả nhóm' });
  const evB = await withTimeout(B1.next((m) => m.type === 'message.new' && m.data.message.conversationId === g.id), 3000);
  const evC = await withTimeout(C1.next((m) => m.type === 'message.new' && m.data.message.conversationId === g.id), 3000);
  check('Tin nhóm tới mọi thành viên', ack?.type === 'ack' && evB && evC, [ack?.type, !!evB, !!evC]);
  await call('DELETE', `/conversations/${g.id}/members/${C.id}`, { token: C.token });
  const left = await call('POST', `/conversations/${g.id}/messages`, { token: C.token, body: { clientMessageId: uuid(), type: 'text', content: 'x' } });
  check('Đã rời nhóm gửi tin -> 403', left.status === 403, left.data);
  const leftRead = await call('GET', `/conversations/${g.id}/messages`, { token: C.token });
  check('Đã rời nhóm đọc tin -> 404', leftRead.status === 404, leftRead.data);
  await sleep(50);
  await call('POST', `/conversations/${g.id}/members`, { token: A.token, body: { userIds: [C.id] } });
  const fresh = await call('GET', `/conversations/${g.id}/messages`, { token: C.token });
  check('Thêm lại: chỉ thấy tin từ lúc tham gia lại (0 tin)', fresh.status === 200 && fresh.data.items.length === 0, fresh.data);
  await request(A1, 'message.send', { conversationId: g.id, clientMessageId: uuid(), type: 'text', content: 'chào Chi quay lại' });
  const after = await call('GET', `/conversations/${g.id}/messages`, { token: C.token });
  const cConv = await call('GET', `/conversations/${g.id}`, { token: C.token });
  check('Thấy tin mới, unreadCount = 1', after.data.items.length === 1 && cConv.data.unreadCount === 1, [after.data, cConv.data.unreadCount]);
}

if (!process.env.SKIP_PIN) {
  section('PIN theo từng kết nối');
  await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '2468' } });
  const r = await call('POST', `/conversations/${convAB}/messages`, { token: B.token, body: { clientMessageId: uuid(), type: 'text', content: 'bí mật' } });
  const ev = await withTimeout(A1.next((m) => m.type === 'message.new' && m.data.message.id === r.data.id), 3000);
  check('Kết nối chưa mở khóa: message.new locked=true, content null', ev?.data?.locked === true && ev.data.message.content === null && ev.data.message.attachments.length === 0, ev);
  const send = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'x' });
  check('Gửi khi chưa mở khóa -> CONVERSATION_LOCKED', send?.data?.code === 'CONVERSATION_LOCKED', send);
  const read = await request(A1, 'message.read', { conversationId: convAB, lastReadMessageId: r.data.id });
  check('Đánh dấu đã xem khi chưa mở khóa -> CONVERSATION_LOCKED', read?.data?.code === 'CONVERSATION_LOCKED', read);
  const bad = await request(A1, 'conversation.unlock', { conversationId: convAB, unlockToken: 'abc' });
  check('conversation.unlock token sai -> CONVERSATION_LOCKED', bad?.data?.code === 'CONVERSATION_LOCKED', bad);

  const v = await call('POST', `/conversations/${convAB}/pin/verify`, { token: A.token, body: { pin: '2468' } });
  const un = await request(A1, 'conversation.unlock', { conversationId: convAB, unlockToken: v.data.unlockToken });
  check('conversation.unlock -> ack', un?.type === 'ack', un);
  const r2 = await call('POST', `/conversations/${convAB}/messages`, { token: B.token, body: { clientMessageId: uuid(), type: 'text', content: 'bí mật 2' } });
  const ev1 = await withTimeout(A1.next((m) => m.type === 'message.new' && m.data.message.id === r2.data.id), 3000);
  const ev2 = await withTimeout(A2.next((m) => m.type === 'message.new' && m.data.message.id === r2.data.id), 3000);
  check('Kết nối đã mở khóa nhận đủ nội dung', ev1?.data?.locked === false && ev1.data.message.content === 'bí mật 2', ev1);
  check('Kết nối khác của A (chưa mở khóa) vẫn bị che', ev2?.data?.locked === true && ev2.data.message.content === null, ev2);
  const sendOk = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'đã mở' });
  check('Gửi sau khi mở khóa -> ack', sendOk?.type === 'ack', sendOk);

  await request(A1, 'conversation.lock', { conversationId: convAB });
  const r3 = await call('POST', `/conversations/${convAB}/messages`, { token: B.token, body: { clientMessageId: uuid(), type: 'text', content: 'bí mật 3' } });
  const ev3 = await withTimeout(A1.next((m) => m.type === 'message.new' && m.data.message.id === r3.data.id), 3000);
  check('conversation.lock -> bị che lại', ev3?.data?.locked === true, ev3);

  const rest = await call('GET', `/conversations/${convAB}/messages`, { token: A.token, headers: { 'X-Conversation-Unlock-Token': v.data.unlockToken } });
  check('REST kèm token đọc được', rest.status === 200 && rest.data.items[0].content === 'bí mật 3', rest.data);
  await call('PUT', `/conversations/${convAB}/pin`, { token: A.token, body: { pin: '1357', currentPin: '2468' } });
  const stale = await call('GET', `/conversations/${convAB}/messages`, { token: A.token, headers: { 'X-Conversation-Unlock-Token': v.data.unlockToken } });
  check('Đổi PIN -> token cũ mất hiệu lực (423)', stale.status === 423, stale.data);
  await call('POST', `/conversations/${convAB}/pin/disable`, { token: A.token, body: { pin: '1357' } });
}

section('Giới hạn tốc độ và quyền');
{
  let limited = null;
  for (let i = 0; i < 22 && !limited; i += 1) {
    const r = await request(B1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: `spam ${i}` });
    if (r?.type === 'error' && r.data.code === 'RATE_LIMITED') limited = r;
  }
  check('Gửi > 20 tin / 10 giây -> RATE_LIMITED + retryAfterSeconds', limited?.data?.retryAfterSeconds > 0, limited);
  const admin = await login('admin');
  const sock = await openSocket(admin.tokens.accessToken);
  await sock.next('connection.ready');
  const r = await request(sock, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'text', content: 'x' });
  check('Admin gửi tin qua WS -> FORBIDDEN', r?.data?.code === 'FORBIDDEN', r);
  const rest = await call('GET', `/conversations/${convAB}/messages`, { token: admin.tokens.accessToken });
  check('Admin đọc tin qua REST -> 403', rest.status === 403, rest.data);
  sock.ws.close();
}

for (const s of [A1, A2, B1, C1]) s.ws.close();
summary();
