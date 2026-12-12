// Smoke test Chặng 5: Ảnh và tệp đính kèm (MinIO).
//   Chạy: node tests/stage5.smoke.mjs   (BASE_URL=http://localhost:3000 mặc định; SKIP_PIN=1 khi chạy qua tên miền công khai)
// Tạo 3 tài khoản tester mới. Seed Data chỉ ĐỌC.
import crypto from 'node:crypto';
import { call, check, login, openSocket, section, summary, TINY_PNG, withTimeout } from './lib.mjs';

const suffix = Math.random().toString(36).slice(2, 8);
const PASSWORD = 'Matkhau123';
const uuid = () => crypto.randomUUID();
async function register(tag, displayName) {
  const body = { email: `s5${tag}_${suffix}@example.com`, username: `s5${tag}_${suffix}`, displayName, password: PASSWORD };
  const r = await call('POST', '/auth/register', { body });
  if (r.status !== 201) throw new Error(`Đăng ký ${tag} lỗi: ${r.status} ${JSON.stringify(r.data)}`);
  return { id: r.data.user.id, token: r.data.tokens.accessToken };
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
function upload(token, conversationId, name, bytes, { mime = 'application/octet-stream', headers } = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), name);
  return call('POST', `/conversations/${conversationId}/attachments`, { token, form, headers });
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const EXE = Buffer.from('4d5a90000300000004000000ffff0000b800000000000000400000000000000000000000000000000000000000000000000000000000000000000000800000000e1fba0e00b409cd21b8014ccd21546869732070726f6772616d', 'hex');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

section('Dữ liệu mẫu (chỉ đọc)');
const minhanh = await login('minhanh');
const mt = minhanh.tokens.accessToken;
const convs = (await call('GET', '/conversations', { token: mt })).data.items;
const cab = convs.find((c) => c.peer?.username === 'quocbao');
const btl = convs.find((c) => c.name === 'BTL Web 36');
let seedImageId;
{
  const ab = await call('GET', `/conversations/${cab.id}/messages?limit=50`, { token: mt });
  const img = ab.data.items.find((m) => m.type === 'image').attachments[0];
  seedImageId = img.id;
  const get = await fetch(img.url);
  check('Ảnh mẫu memechongheorach.png tải được (image/png)', get.status === 200 && get.headers.get('content-type') === 'image/png', get.status);
  const r = await call('GET', `/attachments/${img.id}/url?disposition=attachment`, { token: mt });
  check('GET /attachments/{id}/url?disposition=attachment -> url mới + urlExpiresAt', r.status === 200 && r.data.url.includes('response-content-disposition') && r.data.urlExpiresAt, r.data);
  const dl = await fetch(r.data.url);
  check('URL tải về có Content-Disposition: attachment', dl.status === 200 && /^attachment/.test(dl.headers.get('content-disposition') ?? ''), dl.headers.get('content-disposition'));
  const bad = await call('GET', `/attachments/${img.id}/url?disposition=abc`, { token: mt });
  check('disposition sai -> 400', bad.status === 400, bad.data);

  const all = [];
  let before;
  do {
    const p = await call('GET', `/conversations/${btl.id}/messages?limit=50${before ? `&before=${before}` : ''}`, { token: mt });
    all.push(...p.data.items);
    before = p.data.nextBefore;
  } while (before);
  const zip = all.flatMap((m) => m.attachments).find((a) => a.fileName === 'source-code.zip');
  const zget = zip && (await fetch(zip.url));
  check('Tệp mẫu source-code.zip tải được, đúng kích thước', zget?.status === 200 && Number(zget.headers.get('content-length')) === 297, zget?.status);
}

const A = await register('a', 'An Năm');
const B = await register('b', 'Bình Năm');
const C = await register('c', 'Chi Năm');
const convAB = await befriend(A, B);
await befriend(A, C);
const convAC = (await call('POST', '/conversations', { token: A.token, body: { type: 'direct', userId: C.id } })).data.id;
const A1 = await openSocket(A.token);
const B1 = await openSocket(B.token);
await Promise.all([A1.next('connection.ready'), B1.next('connection.ready')]);

section('Quyền và dữ liệu mẫu');
{
  const r = await call('GET', `/attachments/${seedImageId}/url`, { token: A.token });
  check('Người ngoài lấy URL tệp mẫu -> 404', r.status === 404, r.data);
  const x = await call('GET', '/attachments/abc/url', { token: A.token });
  check('attachmentId sai -> 404', x.status === 404, x.data);
  const up = await upload(A.token, cab.id, 'a.png', TINY_PNG, { mime: 'image/png' });
  check('Tải lên hội thoại không phải của mình -> 404', up.status === 404, up.data);
}

section('Tải lên');
let png;
let pdf;
let txt;
{
  const r = await upload(A.token, convAB, 'anh-dep.png', TINY_PNG, { mime: 'image/png' });
  png = r.data;
  check('PNG -> 201 Attachment kind image, 1x1, mimeType image/png', r.status === 201 && png.kind === 'image' && png.width === 1 && png.height === 1 && png.mimeType === 'image/png' && png.sizeBytes === TINY_PNG.length && png.fileName === 'anh-dep.png', r.data);
  const get = await fetch(png.url);
  check('URL presigned của ảnh vừa tải mở được', get.status === 200 && get.headers.get('content-type') === 'image/png', get.status);

  const p = await upload(A.token, convAB, 'Báo cáo cuối kỳ.pdf', PDF, { mime: 'application/pdf' });
  pdf = p.data;
  check('PDF tên tiếng Việt -> 201 kind file, giữ nguyên tên', p.status === 201 && pdf.kind === 'file' && pdf.mimeType === 'application/pdf' && pdf.fileName === 'Báo cáo cuối kỳ.pdf' && pdf.width === null, p.data);
  const t = await upload(A.token, convAB, 'ghi-chu.txt', Buffer.from('Ghi chú họp nhóm\nThứ 2: 9h\n'), { mime: 'text/plain' });
  txt = t.data;
  check('TXT UTF-8 -> 201 kind file text/plain', t.status === 201 && txt.mimeType.startsWith('text/plain'), t.data);
  const fake = await upload(A.token, convAB, 'thuc-ra-la-anh.pdf', TINY_PNG, { mime: 'application/pdf' });
  check('Ảnh PNG đổi đuôi .pdf -> nhận dạng theo nội dung (kind image)', fake.status === 201 && fake.data.kind === 'image' && fake.data.mimeType === 'image/png', fake.data);

  const exe = await upload(A.token, convAB, 'setup.exe', EXE);
  check('.exe -> 415 UNSUPPORTED_FILE_TYPE', exe.status === 415 && exe.data.code === 'UNSUPPORTED_FILE_TYPE', exe.data);
  const exeRenamed = await upload(A.token, convAB, 'tai-lieu.pdf', EXE, { mime: 'application/pdf' });
  check('.exe đổi đuôi .pdf -> vẫn 415', exeRenamed.status === 415, exeRenamed.data);
  const svg = await upload(A.token, convAB, 'x.svg', SVG, { mime: 'image/svg+xml' });
  check('SVG (có thể chứa script) -> 415', svg.status === 415, svg.data);
  const binTxt = await upload(A.token, convAB, 'x.txt', Buffer.from([0x41, 0x00, 0x42, 0xff]));
  check('.txt chứa dữ liệu nhị phân -> 415', binTxt.status === 415, binTxt.data);
  const empty = await upload(A.token, convAB, 'rong.txt', Buffer.alloc(0));
  check('Tệp rỗng -> 400', empty.status === 400, empty.data);
  const json = await call('POST', `/conversations/${convAB}/attachments`, { token: A.token, body: { file: 'x' } });
  check('Không phải multipart -> 400', json.status === 400, json.data);
  const big = await upload(A.token, convAB, 'lon.pdf', Buffer.concat([PDF, Buffer.alloc(20 * 1024 * 1024 + 1)]));
  check('> 20 MB -> 413 FILE_TOO_LARGE', big.status === 413 && big.data.code === 'FILE_TOO_LARGE', big.data);
}

section('Gửi tin kèm tệp');
let imgMsg;
{
  const ack = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'image', content: 'ảnh nè', attachmentIds: [png.id] });
  imgMsg = ack?.data?.message;
  check('Gửi tin ảnh qua WS -> ack, có attachments + caption', imgMsg?.type === 'image' && imgMsg.attachments[0]?.id === png.id && imgMsg.attachments[0].url && imgMsg.content === 'ảnh nè', ack);
  const ev = await withTimeout(B1.next((m) => m.type === 'message.new' && m.data.message.id === imgMsg?.id), 3000);
  check('B nhận message.new có ảnh', ev?.data?.message?.attachments?.[0]?.url, ev);

  const again = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'image', attachmentIds: [png.id] });
  check('Dùng lại tệp đã gửi -> VALIDATION_ERROR', again?.data?.code === 'VALIDATION_ERROR', again);
  const wrongKind = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'image', attachmentIds: [pdf.id] });
  check('Tin image kèm tệp PDF -> VALIDATION_ERROR', wrongKind?.data?.code === 'VALIDATION_ERROR', wrongKind);
  const byB = await request(B1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'file', attachmentIds: [pdf.id] });
  check('Gửi tệp do người khác tải lên -> VALIDATION_ERROR', byB?.data?.code === 'VALIDATION_ERROR', byB);
  const otherConv = await request(A1, 'message.send', { conversationId: convAC, clientMessageId: uuid(), type: 'file', attachmentIds: [pdf.id] });
  check('Gửi tệp của hội thoại khác -> VALIDATION_ERROR', otherConv?.data?.code === 'VALIDATION_ERROR', otherConv);
  const tooMany = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'file', attachmentIds: Array.from({ length: 11 }, uuid) });
  check('Quá 10 tệp -> VALIDATION_ERROR', tooMany?.data?.code === 'VALIDATION_ERROR', tooMany);

  const pending = await call('GET', `/attachments/${pdf.id}/url`, { token: B.token });
  check('Tệp đang chờ của A: B không lấy được URL (404)', pending.status === 404, pending.data);
  const own = await call('GET', `/attachments/${pdf.id}/url`, { token: A.token });
  check('Người tải lên lấy được URL tệp đang chờ', own.status === 200, own.data);

  const r = await call('POST', `/conversations/${convAB}/messages`, { token: A.token, body: { clientMessageId: uuid(), type: 'file', content: 'tài liệu', attachmentIds: [pdf.id, txt.id] } });
  check('Gửi tin file với 2 tệp qua REST -> 201, đủ 2 tệp', r.status === 201 && r.data.attachments.length === 2 && r.data.attachments.map((a) => a.id).sort().join() === [pdf.id, txt.id].sort().join(), r.data);
  const url = await call('GET', `/attachments/${pdf.id}/url?disposition=attachment`, { token: B.token });
  const dl = url.status === 200 && (await fetch(url.data.url));
  check('B tải về PDF: đúng nội dung, tên tệp UTF-8 trong Content-Disposition', dl && dl.status === 200 && (await dl.arrayBuffer()).byteLength === PDF.length && (dl.headers.get('content-disposition') ?? '').includes("filename*=UTF-8''B%C3%A1o"), dl && dl.headers.get('content-disposition'));
}

section('Thu hồi xóa tệp khỏi MinIO');
{
  const oldUrl = imgMsg.attachments[0].url;
  const ack = await request(A1, 'message.recall', { messageId: imgMsg.id });
  check('Thu hồi tin ảnh -> attachments rỗng', ack?.data?.message?.recalled && ack.data.message.attachments.length === 0, ack);
  const gone = await fetch(oldUrl);
  check('Object trên MinIO đã bị xóa (URL cũ -> 404)', gone.status === 404, gone.status);
  const url = await call('GET', `/attachments/${png.id}/url`, { token: B.token });
  check('GET url của tệp đã thu hồi -> 404', url.status === 404, url.data);
}

section('Thành viên vào sau không xem tệp cũ');
{
  const g = (await call('POST', '/conversations', { token: A.token, body: { type: 'group', name: 'Nhóm Năm', memberIds: [B.id, C.id] } })).data;
  const up = await upload(A.token, g.id, 'nhom.png', TINY_PNG, { mime: 'image/png' });
  await call('POST', `/conversations/${g.id}/messages`, { token: A.token, body: { clientMessageId: uuid(), type: 'image', attachmentIds: [up.data.id] } });
  const okC = await call('GET', `/attachments/${up.data.id}/url`, { token: C.token });
  check('Thành viên hiện tại lấy được URL', okC.status === 200, okC.data);
  await call('DELETE', `/conversations/${g.id}/members/${C.id}`, { token: C.token });
  const left = await call('GET', `/attachments/${up.data.id}/url`, { token: C.token });
  check('Rời nhóm -> 404', left.status === 404, left.data);
  await call('POST', `/conversations/${g.id}/members`, { token: A.token, body: { userIds: [C.id] } });
  const rejoined = await call('GET', `/attachments/${up.data.id}/url`, { token: C.token });
  check('Thêm lại: tệp gửi trước khi tham gia lại -> 404', rejoined.status === 404, rejoined.data);
}

section('Chặn');
{
  await call('PUT', `/blocks/${A.id}`, { token: B.token });
  // Chặn chỉ ngăn tương tác (gửi tin), không ngăn xem lại hội thoại 1-1 và tệp cũ
  const viewA = await call('GET', `/attachments/${pdf.id}/url`, { token: A.token });
  const viewB = await call('GET', `/attachments/${pdf.id}/url`, { token: B.token });
  check('Bị chặn: cả hai vẫn lấy được URL tệp cũ', viewA.status === 200 && viewB.status === 200, [viewA.status, viewB.status]);
  const up = await upload(A.token, convAB, 'a.png', TINY_PNG, { mime: 'image/png' });
  check('Bị chặn: tải tệp lên vẫn được (không lỗi hiển thị phía FE)', up.status === 201, up.data);
  const send = await request(A1, 'message.send', { conversationId: convAB, clientMessageId: uuid(), type: 'image', attachmentIds: [up.data.id] });
  check('Bị chặn: gửi tin kèm tệp -> USER_BLOCKED', send?.data?.code === 'USER_BLOCKED', send);
  await call('DELETE', `/blocks/${A.id}`, { token: B.token });
}

if (!process.env.SKIP_PIN) {
  section('PIN');
  await call('PUT', `/conversations/${convAC}/pin`, { token: A.token, body: { pin: '1122' } });
  const up = await upload(A.token, convAC, 'a.png', TINY_PNG, { mime: 'image/png' });
  check('Hội thoại khóa PIN, thiếu token: tải lên -> 423', up.status === 423, up.data);
  const v = await call('POST', `/conversations/${convAC}/pin/verify`, { token: A.token, body: { pin: '1122' } });
  const headers = { 'X-Conversation-Unlock-Token': v.data.unlockToken };
  const up2 = await upload(A.token, convAC, 'a.png', TINY_PNG, { mime: 'image/png', headers });
  check('Có unlock token -> 201', up2.status === 201, up2.data);
  const url = await call('GET', `/attachments/${up2.data.id}/url`, { token: A.token });
  check('Lấy URL khi khóa, thiếu token -> 423', url.status === 423, url.data);
  const url2 = await call('GET', `/attachments/${up2.data.id}/url`, { token: A.token, headers });
  check('Có token -> 200', url2.status === 200, url2.data);
}

A1.ws.close();
B1.ws.close();
summary();
