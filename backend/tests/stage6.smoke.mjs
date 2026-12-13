// Smoke test Chặng 6: Cuộc gọi WebRTC (signaling qua WebSocket, ICE servers, lịch sử cuộc gọi).
//   Chạy: node tests/stage6.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định)
//   Tùy chọn: GRACE_SECONDS (mặc định 10, khớp CALL_RECONNECT_GRACE_SECONDS của server),
//             EXPECT_TURN=1 (bắt buộc có TURN trong iceServers), SKIP_PIN=1 (bỏ phần PIN khi chạy qua tên miền công khai).
// Thời gian đổ chuông đọc từ `call.incoming.ringTimeoutSeconds`.
// Tạo 5 tài khoản tester mới (A..E). Seed Data chỉ ĐỌC.
// Giới hạn call.invite ≤ 5 lần/phút/người: kịch bản chia cho nhiều người gọi.
import crypto from 'node:crypto';
import { call, check, openSocket, section, sleep, summary, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Matkhau123';
const GRACE_SECONDS = Number(process.env.GRACE_SECONDS ?? 10);
const uuid = () => crypto.randomUUID();

async function register(tag, displayName) {
  const body = { email: `s6${tag}_${suffix}@example.com`, username: `s6${tag}_${suffix}`, displayName, password: PASSWORD };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken, displayName };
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
const isAck = (r) => r?.type === 'ack';
const errCode = (r) => (r?.type === 'error' ? r.data.code : null);
const waitFor = (sock, type, callId, timeout = 3000) =>
  withTimeout(sock.next((m) => m.type === type && (!callId || m.data?.callId === callId), timeout), timeout + 500);
const nothing = async (sock, type, callId, ms = 700) => (await waitFor(sock, type, callId, ms)) === null;
const callMessage = (sock, callId, timeout = 3000) =>
  withTimeout(sock.next((m) => m.type === 'message.new' && m.data.message.call?.id === callId, timeout), timeout + 500);
const SDP = 'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
const CANDIDATE = { candidate: 'candidate:842163049 1 udp 1677729535 203.0.113.7 46154 typ srflx raddr 0.0.0.0 rport 0', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd', extra: 'bị bỏ' };

section('Chuẩn bị: 5 tài khoản, quan hệ bạn bè, nhóm');
const A = await register('a', 'S6 An');
const B = await register('b', 'S6 Bình');
const C = await register('c', 'S6 Chi');
const D = await register('d', 'S6 Dũng');
const E = await register('e', 'S6 Em');
const cAB = await befriend(A, B);
const cAC = await befriend(A, C);
const cBC = await befriend(B, C);
const cCE = await befriend(C, E);
const cDE = await befriend(D, E);
const group = await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'Nhóm S6', memberIds: [B.id, C.id] } });
check('Tạo đủ hội thoại 1-1 và nhóm', cAB && cAC && cBC && cCE && cDE && group.status === 201, group.data);

section('GET /calls/ice-servers');
{
  const r0 = await call('GET', '/calls/ice-servers');
  check('Không token -> 401', r0.status === 401, r0.status);
  const r = await call('GET', '/calls/ice-servers', { token: A.token });
  const servers = r.data?.iceServers ?? [];
  check('Có token -> 200 { iceServers, ttlSeconds }', r.status === 200 && Array.isArray(servers) && Number.isInteger(r.data.ttlSeconds), r.data);
  check(
    'Mọi IceServer có urls là mảng chuỗi không rỗng (đã chuẩn hóa)',
    servers.length > 0 && servers.every((s) => Array.isArray(s.urls) && s.urls.length && s.urls.every((u) => typeof u === 'string')),
    servers.map((s) => s.urls)
  );
  check('Có STUN', servers.some((s) => s.urls.some((u) => u.startsWith('stun:'))));
  const turn = servers.filter((s) => s.urls.some((u) => /^turns?:/.test(u)));
  check('TURN (nếu có) luôn kèm username + credential', turn.every((s) => typeof s.username === 'string' && typeof s.credential === 'string'));
  if (process.env.EXPECT_TURN) check('EXPECT_TURN: có ít nhất một TURN server', turn.length > 0, servers.map((s) => s.urls));
  else console.log(`  (thông tin) số TURN server: ${turn.length}`);
}

section('Mở kết nối WebSocket');
const a1 = await openSocket(A.token);
const b1 = await openSocket(B.token);
const b2 = await openSocket(B.token);
const c1 = await openSocket(C.token);
for (const s of [a1, b1, b2, c1]) await s.next('connection.ready');
check('A, B (2 tab), C đã kết nối', true);

section('call.invite: kiểm tra dữ liệu và quyền (người gọi C)');
{
  check('conversationId sai -> VALIDATION_ERROR', errCode(await request(c1, 'call.invite', { conversationId: 'abc', callType: 'video' })) === 'VALIDATION_ERROR');
  check('callType sai -> VALIDATION_ERROR', errCode(await request(c1, 'call.invite', { conversationId: cAC, callType: 'screen' })) === 'VALIDATION_ERROR');
  check('Hội thoại không tồn tại -> NOT_FOUND', errCode(await request(c1, 'call.invite', { conversationId: uuid(), callType: 'voice' })) === 'NOT_FOUND');
  check('Gọi trong nhóm -> FORBIDDEN (không có gọi nhóm)', errCode(await request(c1, 'call.invite', { conversationId: group.data.id, callType: 'video' })) === 'FORBIDDEN');
}

section('Cuộc gọi video A -> B thành công (B mở 2 tab)');
let mainCallId;
{
  const ack = await request(a1, 'call.invite', { conversationId: cAB, callType: 'video' });
  mainCallId = ack?.data?.callId;
  const c = ack?.data?.call;
  check('ack { callId, call } với status ringing', isAck(ack) && mainCallId && c?.id === mainCallId && c.status === 'ringing', ack);
  check('call.caller = A, call.callee = B, callType video', c?.caller?.id === A.id && c?.callee?.id === B.id && c?.callType === 'video', c);

  const [i1, i2] = await Promise.all([waitFor(b1, 'call.incoming', mainCallId), waitFor(b2, 'call.incoming', mainCallId)]);
  check('call.incoming tới MỌI tab của B', i1 && i2, [i1, i2]);
  check(
    'call.incoming có conversationId, callType, caller, ringTimeoutSeconds',
    i1?.data.conversationId === cAB && i1.data.callType === 'video' && i1.data.caller.id === A.id &&
      i1.data.caller.displayName === A.displayName && Number.isInteger(i1.data.ringTimeoutSeconds),
    i1?.data
  );

  check('A gọi tiếp khi đang gọi -> CALL_IN_PROGRESS', errCode(await request(a1, 'call.invite', { conversationId: cAC, callType: 'voice' })) === 'CALL_IN_PROGRESS');

  const busy = await request(c1, 'call.invite', { conversationId: cBC, callType: 'voice' });
  const busyId = busy?.data?.callId;
  check('C gọi B đang bận -> ack, call.status = rejected', isAck(busy) && busy.data.call.status === 'rejected' && busy.data.call.endReason === 'busy', busy);
  const busyEnded = await waitFor(c1, 'call.ended', busyId);
  check('C nhận call.ended rejected / busy, endedBy null', busyEnded?.data.status === 'rejected' && busyEnded.data.endReason === 'busy' && busyEnded.data.endedBy === null, busyEnded?.data);
  check('B không đổ chuông cho cuộc gọi bận', await nothing(b1, 'call.incoming', busyId, 300));

  check('call.offer trước khi nghe máy -> INVALID_STATE', errCode(await request(a1, 'call.offer', { callId: mainCallId, sdp: SDP })) === 'INVALID_STATE');
  check('Người gọi không được call.accept -> FORBIDDEN', errCode(await request(a1, 'call.accept', { callId: mainCallId })) === 'FORBIDDEN');
  check('Người ngoài (C) call.accept -> NOT_FOUND', errCode(await request(c1, 'call.accept', { callId: mainCallId })) === 'NOT_FOUND');

  const acc = await request(b1, 'call.accept', { callId: mainCallId });
  check('B (tab 1) call.accept -> ack { callId }', isAck(acc) && acc.data.callId === mainCallId, acc);
  const accepted = await waitFor(a1, 'call.accepted', mainCallId);
  check('A nhận call.accepted { callId, acceptedAt }', accepted && accepted.data.acceptedAt, accepted?.data);
  const elsewhere = await waitFor(b2, 'call.handled_elsewhere', mainCallId);
  check('B tab 2 nhận call.handled_elsewhere (accepted)', elsewhere?.data.action === 'accepted', elsewhere?.data);
  check('call.accept lần 2 -> INVALID_STATE', errCode(await request(b2, 'call.accept', { callId: mainCallId })) === 'INVALID_STATE');
  check('call.cancel khi đã nghe máy -> INVALID_STATE', errCode(await request(a1, 'call.cancel', { callId: mainCallId })) === 'INVALID_STATE');

  a1.send('call.offer', { callId: mainCallId, sdp: SDP });
  const offer = await waitFor(b1, 'call.offer', mainCallId);
  check('call.offer (không requestId) chuyển nguyên vẹn tới tab đã nghe máy', offer?.data.sdp === SDP, offer?.data);
  check('Tab còn lại của B không nhận call.offer', await nothing(b2, 'call.offer', mainCallId, 300));
  check('Tab khác của B gửi call.answer -> FORBIDDEN', errCode(await request(b2, 'call.answer', { callId: mainCallId, sdp: SDP })) === 'FORBIDDEN');
  check('call.answer có requestId -> ack', isAck(await request(b1, 'call.answer', { callId: mainCallId, sdp: SDP })));
  check('A nhận call.answer', (await waitFor(a1, 'call.answer', mainCallId))?.data.sdp === SDP);
  check('sdp quá 32768 ký tự -> VALIDATION_ERROR', errCode(await request(a1, 'call.offer', { callId: mainCallId, sdp: 'x'.repeat(32769) })) === 'VALIDATION_ERROR');

  a1.send('call.ice_candidate', { callId: mainCallId, candidate: CANDIDATE });
  const ice = await waitFor(b1, 'call.ice_candidate', mainCallId);
  check(
    'call.ice_candidate chuyển tới B (chỉ giữ candidate/sdpMid/sdpMLineIndex/usernameFragment)',
    ice?.data.candidate?.candidate === CANDIDATE.candidate && ice.data.candidate.sdpMLineIndex === 0 && !('extra' in ice.data.candidate),
    ice?.data
  );
  b1.send('call.ice_candidate', { callId: mainCallId, candidate: null });
  const iceEnd = await waitFor(a1, 'call.ice_candidate', mainCallId);
  check('candidate = null (hết candidate) được chuyển', iceEnd && iceEnd.data.candidate === null, iceEnd?.data);
  check('candidate sai kiểu -> VALIDATION_ERROR', errCode(await request(a1, 'call.ice_candidate', { callId: mainCallId, candidate: { candidate: 5 } })) === 'VALIDATION_ERROR');

  check('call.media_state thiếu trường -> VALIDATION_ERROR', errCode(await request(a1, 'call.media_state', { callId: mainCallId, audioEnabled: true })) === 'VALIDATION_ERROR');
  a1.send('call.media_state', { callId: mainCallId, audioEnabled: false, videoEnabled: true, screenSharing: true });
  const media = await waitFor(b1, 'call.media_state', mainCallId);
  check('call.media_state chuyển tới B', media?.data.audioEnabled === false && media.data.screenSharing === true, media?.data);

  const live = await call('GET', `/calls/${mainCallId}`, { token: B.token });
  check('GET /calls/{id} khi đang gọi: ongoing, screenShared, answeredAt', live.status === 200 && live.data.status === 'ongoing' && live.data.screenShared === true && live.data.answeredAt, live.data);
  check('Người ngoài GET /calls/{id} -> 404', (await call('GET', `/calls/${mainCallId}`, { token: C.token })).status === 404);
  check('GET /calls/{id} id sai -> 404', (await call('GET', '/calls/khong-phai-uuid', { token: A.token })).status === 404);

  await sleep(1200);
  const end = await request(b1, 'call.end', { callId: mainCallId, reason: 'hangup' });
  check('B call.end -> ack', isAck(end), end);
  const [ea, eb1, eb2] = await Promise.all([waitFor(a1, 'call.ended', mainCallId), waitFor(b1, 'call.ended', mainCallId), waitFor(b2, 'call.ended', mainCallId)]);
  check('call.ended tới mọi kết nối của hai bên', ea && eb1 && eb2);
  check(
    'call.ended: ended / hangup, endedBy = B, durationSeconds ≥ 1',
    ea?.data.status === 'ended' && ea.data.endReason === 'hangup' && ea.data.endedBy === B.id && ea.data.durationSeconds >= 1 && ea.data.conversationId === cAB,
    ea?.data
  );
  const msg = await callMessage(a1, mainCallId);
  check(
    'Tin hệ thống message.new type=call (người gửi = người gọi, call.screenShared)',
    msg?.data.message.type === 'call' && msg.data.message.sender.id === A.id && msg.data.message.call.status === 'ended' && msg.data.message.call.screenShared === true,
    msg?.data
  );
  check('B cũng nhận tin hệ thống', await callMessage(b2, mainCallId));
  const done = await call('GET', `/calls/${mainCallId}`, { token: A.token });
  check('GET /calls/{id} sau khi kết thúc: endedAt, durationSeconds', done.data.status === 'ended' && done.data.endedAt && done.data.durationSeconds >= 1, done.data);
  check('call.end lần 2 -> NOT_FOUND', errCode(await request(a1, 'call.end', { callId: mainCallId })) === 'NOT_FOUND');
}

section('Từ chối (A -> B, B tab 2 từ chối)');
{
  const ack = await request(a1, 'call.invite', { conversationId: cAB, callType: 'voice' });
  const id = ack?.data?.callId;
  await waitFor(b1, 'call.incoming', id);
  await waitFor(b2, 'call.incoming', id);
  check('Người gọi không được call.reject -> FORBIDDEN', errCode(await request(a1, 'call.reject', { callId: id })) === 'FORBIDDEN');
  check('B tab 2 call.reject -> ack', isAck(await request(b2, 'call.reject', { callId: id })));
  check('B tab 1 nhận call.handled_elsewhere (rejected)', (await waitFor(b1, 'call.handled_elsewhere', id))?.data.action === 'rejected');
  const ended = await waitFor(a1, 'call.ended', id);
  check('A nhận call.ended rejected / rejected, endedBy = B, durationSeconds null', ended?.data.status === 'rejected' && ended.data.endReason === 'rejected' && ended.data.endedBy === B.id && ended.data.durationSeconds === null, ended?.data);
  check('Tin hệ thống cuộc gọi bị từ chối', (await callMessage(b1, id))?.data.message.call.status === 'rejected');
}

section('Hủy khi đang đổ chuông (A -> B)');
{
  const id = (await request(a1, 'call.invite', { conversationId: cAB, callType: 'voice' }))?.data?.callId;
  await waitFor(b1, 'call.incoming', id);
  check('Người được gọi không được call.cancel -> FORBIDDEN', errCode(await request(b1, 'call.cancel', { callId: id })) === 'FORBIDDEN');
  check('A call.cancel -> ack', isAck(await request(a1, 'call.cancel', { callId: id })));
  const ended = await waitFor(b2, 'call.ended', id);
  check('B nhận call.ended canceled / canceled, endedBy = A', ended?.data.status === 'canceled' && ended.data.endReason === 'canceled' && ended.data.endedBy === A.id, ended?.data);
}

section('Hết giờ đổ chuông -> nhỡ (A -> B)');
{
  const id = (await request(a1, 'call.invite', { conversationId: cAB, callType: 'video' }))?.data?.callId;
  const incoming = await waitFor(b1, 'call.incoming', id);
  const ringMs = (incoming?.data.ringTimeoutSeconds ?? 30) * 1000;
  console.log(`  (chờ ${ringMs / 1000} giây đổ chuông)`);
  const ended = await waitFor(a1, 'call.ended', id, ringMs + 3000);
  check('call.ended missed / timeout, endedBy null', ended?.data.status === 'missed' && ended.data.endReason === 'timeout' && ended.data.endedBy === null, ended?.data);
  check('Tin hệ thống cuộc gọi nhỡ', (await callMessage(b1, id))?.data.message.call.status === 'missed');
}

section('Giới hạn call.invite ≤ 5 lần / phút');
{
  const r = await request(a1, 'call.invite', { conversationId: cAB, callType: 'voice' });
  check('Lần mời thứ 6 trong 1 phút -> RATE_LIMITED + retryAfterSeconds', errCode(r) === 'RATE_LIMITED' && r.data.retryAfterSeconds > 0, r);
}

section('Chờ người nhận ngoại tuyến (C -> E)');
{
  const ack = await request(c1, 'call.invite', { conversationId: cCE, callType: 'voice' });
  const id = ack?.data?.callId;
  check('C nhận phase=waiting', isAck(ack) && ack.data.phase === 'waiting', ack);
  check('C chưa nhận sự kiện đổ chuông khi E ngoại tuyến', await nothing(c1, 'call.ringing', id, 500));
  const e = await openSocket(E.token);
  await e.next('connection.ready');
  const incoming = await waitFor(e, 'call.incoming', id);
  check('E online thì nhận cuộc gọi đang chờ', Boolean(incoming));
  check('C chuyển sang đổ chuông', Boolean(await waitFor(c1, 'call.ringing', id)));
  await request(e, 'call.reject', { callId: id });
  await waitFor(c1, 'call.ended', id);
  e.ws.close();
}

section('Giới hạn ICE ≤ 100 / cuộc gọi / 10 giây; mất kết nối và gắn lại (B -> A)');
{
  const bx = await openSocket(B.token);
  await bx.next('connection.ready');
  const id = (await request(bx, 'call.invite', { conversationId: cAB, callType: 'video' }))?.data?.callId;
  await waitFor(a1, 'call.incoming', id);
  await request(a1, 'call.accept', { callId: id });
  await waitFor(bx, 'call.accepted', id);
  for (let i = 0; i < 100; i += 1) bx.send('call.ice_candidate', { callId: id, candidate: CANDIDATE });
  const limited = await request(bx, 'call.ice_candidate', { callId: id, candidate: CANDIDATE });
  check('ICE candidate thứ 101 -> RATE_LIMITED', errCode(limited) === 'RATE_LIMITED', limited);
  await sleep(300);
  a1.events.splice(0); // bỏ 100 candidate đã nhận

  // B (đầu cuối) mất kết nối, kết nối lại trong thời gian chờ, gửi media_state để gắn lại
  bx.ws.close();
  await bx.closed;
  const by = await openSocket(B.token);
  await by.next('connection.ready');
  by.send('call.media_state', { callId: id, audioEnabled: true, videoEnabled: false, screenSharing: false });
  const media = await waitFor(a1, 'call.media_state', id);
  check('Kết nối lại < thời gian chờ: media_state từ kết nối mới được chuyển (đã gắn lại)', media?.data.videoEnabled === false, media?.data);
  check('Cuộc gọi chưa kết thúc', await nothing(a1, 'call.ended', id, 300));
  check('Kết nối cũ (tab khác) không thay được kết nối đã gắn -> FORBIDDEN', errCode(await request(b1, 'call.offer', { callId: id, sdp: SDP })) === 'FORBIDDEN');

  // Mất kết nối quá thời gian chờ
  by.ws.close();
  console.log(`  (chờ ${GRACE_SECONDS} giây kết nối lại)`);
  const ended = await waitFor(a1, 'call.ended', id, GRACE_SECONDS * 1000 + 3000);
  check('Quá thời gian chờ -> call.ended ended / disconnected, endedBy null', ended?.data.status === 'ended' && ended.data.endReason === 'disconnected' && ended.data.endedBy === null, ended?.data);
}

section('Người gọi đóng kết nối khi đang đổ chuông (B -> A)');
{
  const bz = await openSocket(B.token);
  await bz.next('connection.ready');
  const id = (await request(bz, 'call.invite', { conversationId: cAB, callType: 'voice' }))?.data?.callId;
  await waitFor(a1, 'call.incoming', id);
  bz.ws.close();
  const ended = await waitFor(a1, 'call.ended', id);
  check('call.ended canceled / disconnected', ended?.data.status === 'canceled' && ended.data.endReason === 'disconnected', ended?.data);
}

section('Chặn khi đang gọi (D -> E)');
{
  const d1 = await openSocket(D.token);
  const e1 = await openSocket(E.token);
  await d1.next('connection.ready');
  await e1.next('connection.ready');
  const id = (await request(d1, 'call.invite', { conversationId: cDE, callType: 'video' }))?.data?.callId;
  await waitFor(e1, 'call.incoming', id);
  await request(e1, 'call.accept', { callId: id });
  const blk = await call('PUT', `/blocks/${E.id}`, { token: D.token });
  check('D chặn E -> 204', blk.status === 204, blk.status);
  const ended = await waitFor(e1, 'call.ended', id);
  check('call.ended ended / blocked, endedBy = D', ended?.data.status === 'ended' && ended.data.endReason === 'blocked' && ended.data.endedBy === D.id, ended?.data);
  check('D gọi E khi đã chặn -> USER_BLOCKED', errCode(await request(d1, 'call.invite', { conversationId: cDE, callType: 'voice' })) === 'USER_BLOCKED');
  check('E gọi D khi bị chặn -> USER_BLOCKED', errCode(await request(e1, 'call.invite', { conversationId: cDE, callType: 'voice' })) === 'USER_BLOCKED');
  await call('DELETE', `/blocks/${E.id}`, { token: D.token });
  check('Bỏ chặn nhưng không còn là bạn -> FORBIDDEN', errCode(await request(d1, 'call.invite', { conversationId: cDE, callType: 'voice' })) === 'FORBIDDEN');

  if (!process.env.SKIP_PIN) {
    const pin = await call('PUT', `/conversations/${cCE}/pin`, { token: E.token, body: { pin: '2468' } });
    check('E đặt PIN cho hội thoại với C -> 204', pin.status === 204, pin);
    check('Kết nối chưa mở khóa gọi -> CONVERSATION_LOCKED', errCode(await request(e1, 'call.invite', { conversationId: cCE, callType: 'voice' })) === 'CONVERSATION_LOCKED');
    const h = await call('GET', `/conversations/${cCE}/calls`, { token: E.token });
    check('GET /conversations/{id}/calls khi khóa -> 423', h.status === 423, h.status);
  }
  d1.ws.close();
  e1.ws.close();
}

section('Lịch sử cuộc gọi');
{
  const r = await call('GET', `/conversations/${cAB}/calls?pageSize=50`, { token: A.token });
  const items = r.data?.items ?? [];
  check('GET /conversations/{id}/calls -> 200, PageMeta', r.status === 200 && r.data.page === 1 && r.data.totalItems === items.length, r.data);
  check('Đủ 6 cuộc gọi A–B, mới -> cũ', items.length === 6 && items.every((x, i) => i === 0 || x.createdAt <= items[i - 1].createdAt), items.map((x) => x.status));
  check('Có đủ trạng thái ended, rejected, canceled, missed', ['ended', 'rejected', 'canceled', 'missed'].every((s) => items.some((x) => x.status === s)));
  const main = items.find((x) => x.id === mainCallId);
  check('Mục Call đúng schema', main && main.caller.id === A.id && main.callee.id === B.id && main.callType === 'video' && main.screenShared === true && main.durationSeconds >= 1, main);
  check('Người ngoài xem lịch sử -> 404', (await call('GET', `/conversations/${cAB}/calls`, { token: C.token })).status === 404);
  const p = await call('GET', `/conversations/${cAB}/calls?page=2&pageSize=4`, { token: B.token });
  check('Phân trang page=2&pageSize=4 -> 2 mục', p.status === 200 && p.data.items.length === 2 && p.data.totalPages === 2, p.data);
  check('pageSize sai -> 400', (await call('GET', `/conversations/${cAB}/calls?pageSize=0`, { token: A.token })).status === 400);
  const msgs = await call('GET', `/conversations/${cAB}/messages?limit=50`, { token: A.token });
  check('Lịch sử tin nhắn có 6 tin type=call', msgs.data.items.filter((m) => m.type === 'call').length === 6, msgs.data.items.map((m) => m.type));
}

section('Dữ liệu mẫu (chỉ đọc)');
{
  const { login } = await import('./lib.mjs');
  const mt = (await login('minhanh')).tokens.accessToken;
  const conv = (await call('GET', '/conversations', { token: mt })).data.items.find((c) => c.peer?.username === 'quocbao');
  const h = await call('GET', `/conversations/${conv.id}/calls`, { token: mt });
  const video = h.data.items?.find((x) => x.callType === 'video');
  check('Seed: cuộc gọi video 03:15 có chia sẻ màn hình', video?.durationSeconds === 195 && video.screenShared === true, h.data.items);
  check('Seed: có cuộc gọi thoại nhỡ', h.data.items?.some((x) => x.callType === 'voice' && x.status === 'missed'));
  const giahuy = (await login('giahuy')).tokens.accessToken;
  check('giahuy xem chi tiết cuộc gọi của minhanh–quocbao -> 404', (await call('GET', `/calls/${video?.id}`, { token: giahuy })).status === 404);
}

for (const s of [a1, b1, b2, c1]) s.ws.close();
summary();
