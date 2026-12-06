// Smoke test: phát hiện dùng lại refresh token đã xoay vòng (sau 10 giây ân hạn) => thu hồi MỌI phiên.
import { call, check, login, openSocket, section, sleep, summary } from './lib.mjs';

section('Refresh token bị dùng lại');
const s = await login('quocbao');
const other = await login('quocbao'); // phiên thứ hai (thiết bị khác)
const sock = await openSocket(other.tokens.accessToken);
await sock.next('connection.ready');
const r1 = await call('POST', '/auth/refresh', { body: { refreshToken: s.tokens.refreshToken } });
check('Refresh lần 1', r1.status === 200, r1.data);
const graceReuse = await call('POST', '/auth/refresh', { body: { refreshToken: s.tokens.refreshToken } });
check('Dùng lại trong 10 giây ân hạn (2 tab refresh cùng lúc) vẫn được cấp token', graceReuse.status === 200, graceReuse.data);
await sleep(11_000);
const reuse = await call('POST', '/auth/refresh', { body: { refreshToken: s.tokens.refreshToken } });
check('Dùng lại sau ân hạn -> 401', reuse.status === 401, reuse.data);
const term = await sock.next('session.terminated').catch((e) => e);
check('Mọi phiên khác bị ngắt WS (session_revoked)', term.data?.reason === 'session_revoked', term);
const newer = await call('POST', '/auth/refresh', { body: { refreshToken: r1.data.refreshToken } });
check('Refresh token mới nhất cũng bị thu hồi', newer.status === 401, newer.data);
summary();
await sleep(100);
process.exit();
