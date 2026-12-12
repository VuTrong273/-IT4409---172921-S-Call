import { WebSocketServer } from 'ws';
import { query } from './db.js';
import { consumeWsTicket } from './lib/tokens.js';
import { CLOSE, hub, hubEvents, send } from './realtime/hub.js';
import './realtime/chat.js'; // đăng ký handler sự kiện chat
import './realtime/calls.js'; // đăng ký handler sự kiện cuộc gọi
import { dispatch } from './realtime/router.js';
import { clearTypingOf } from './realtime/typing.js';
import { onConnectionClosed as endCallsOfConnection } from './services/calls.js';
import { onlineFriendIds } from './services/presence.js';
import { loadAuthState } from './services/sessions.js';

// WebSocket / Signaling. Giao thức đầy đủ: doc/[S-Call] asyncapi.yaml
//   - Khuôn dạng bản tin: { "type": "...", "requestId": "...", "data": { ... } }
//   - Kết nối:  wss://<host>/ws?ticket=<ticket>   (ticket lấy từ POST /api/v1/auth/ws-ticket)
//   - Heartbeat: client gửi `ping` mỗi 25s, server đóng kết nối nếu 60s không nhận frame (mã 4003)

export { CLOSE };

const HEARTBEAT_TIMEOUT_MS = 60_000;
const PROTOCOL_PING_MS = 30_000;
const HEARTBEAT_INTERVAL_SECONDS = 25;
const MAX_FRAME_BYTES = 64 * 1024;
// Chống flood: tối đa 120 frame / 10 giây cho mỗi kết nối, vượt quá -> đóng 4004
const FLOOD_WINDOW_MS = 10_000;
const FLOOD_MAX_FRAMES = 120;

let wssRef = null;

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  wssRef = wss;

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.ticket = url.searchParams.get('ticket');
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    let timer;
    const armHeartbeat = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ws.close(CLOSE.HEARTBEAT_TIMEOUT, 'Quá hạn heartbeat'), HEARTBEAT_TIMEOUT_MS);
    };
    armHeartbeat();

    let windowStart = Date.now();
    let frames = 0;
    const pending = []; // frame đến trước khi xác thực xong

    const handleFrame = (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') throw new Error('thiếu type');
      } catch {
        ws.close(CLOSE.BAD_FRAME, 'Frame sai định dạng');
        return;
      }
      if (msg.type === 'ping') {
        send(ws, 'pong', { serverTime: new Date().toISOString() }, typeof msg.requestId === 'string' ? msg.requestId : undefined);
        return;
      }
      dispatch(ws, msg);
    };

    ws.on('message', (raw, isBinary) => {
      armHeartbeat();
      const now = Date.now();
      if (now - windowStart > FLOOD_WINDOW_MS) {
        windowStart = now;
        frames = 0;
      }
      if (++frames > FLOOD_MAX_FRAMES) {
        ws.close(CLOSE.FLOOD, 'Gửi quá nhanh');
        return;
      }
      if (isBinary) {
        ws.close(CLOSE.BAD_FRAME, 'Chỉ nhận frame JSON dạng text');
        return;
      }
      if (!ws.registered) {
        if (pending.length < 20) pending.push(raw);
        return;
      }
      handleFrame(raw);
    });

    ws.on('pong', armHeartbeat);
    ws.on('close', () => {
      clearTimeout(timer);
      clearTypingOf(ws);
      hub.remove(ws);
      if (ws.userId) endCallsOfConnection(ws); // sau hub.remove: biết người dùng còn kết nối khác hay không
    });
    ws.on('error', (err) => console.error('[ws] lỗi:', err.message));

    authenticateConnection(ws)
      .then(async (ok) => {
        if (!ok || ws.readyState !== ws.OPEN) return;
        hub.add(ws);
        const friendsOnline = await onlineFriendIds(ws.userId).catch((err) => {
          console.error('[ws] lỗi lấy bạn bè online:', err.message);
          return [];
        });
        send(ws, 'connection.ready', {
          userId: ws.userId,
          sessionId: ws.sessionId,
          serverTime: new Date().toISOString(),
          heartbeatIntervalSeconds: HEARTBEAT_INTERVAL_SECONDS,
          onlineFriendIds: friendsOnline,
        });
        for (const raw of pending.splice(0)) handleFrame(raw);
      })
      .catch((err) => {
        console.error('[ws] lỗi xác thực:', err);
        ws.close(CLOSE.UNAUTHENTICATED, 'Không xác thực được');
      });
  });

  // Ping mức giao thức: trình duyệt tự trả pong => giữ kết nối và phát hiện kết nối chết
  const pinger = setInterval(() => {
    for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.ping();
  }, PROTOCOL_PING_MS);
  pinger.unref();
  wss.on('close', () => clearInterval(pinger));

  return wss;
}

/** Ticket hợp lệ, chưa dùng, session còn hiệu lực và tài khoản đang active. */
async function authenticateConnection(ws) {
  const payload = consumeWsTicket(ws.ticket);
  delete ws.ticket;
  if (!payload) {
    ws.close(CLOSE.UNAUTHENTICATED, 'Ticket thiếu, sai hoặc đã hết hạn');
    return false;
  }
  const state = await loadAuthState(payload.sub, payload.sid);
  if (!state || !state.sessionValid || state.status !== 'active') {
    ws.close(CLOSE.UNAUTHENTICATED, 'Phiên đăng nhập không hợp lệ');
    return false;
  }
  ws.userId = payload.sub;
  ws.sessionId = await latestSessionId(payload.sid);
  ws.role = state.role;
  return true;
}

/** Session đã xoay vòng (refresh) => gắn kết nối vào session mới nhất trong chuỗi replaced_by. */
async function latestSessionId(sessionId) {
  const { rows } = await query(
    `WITH RECURSIVE chain AS (
       SELECT id, replaced_by, 0 AS depth FROM user_sessions WHERE id = $1
       UNION ALL
       SELECT s.id, s.replaced_by, c.depth + 1 FROM user_sessions s JOIN chain c ON s.id = c.replaced_by WHERE c.depth < 1000
     )
     SELECT id FROM chain ORDER BY depth DESC LIMIT 1`,
    [sessionId]
  );
  return rows[0]?.id ?? sessionId;
}

/**
 * Tắt êm: đóng mọi kết nối với mã 1001 (client sẽ kết nối lại).
 * Chờ bắt tay đóng tối đa `timeoutMs` rồi cắt hẳn socket còn lại: qua nginx, kết nối phía backend
 * có thể không tự đóng sau bắt tay, khiến server.close() chờ mãi.
 */
export async function closeAllConnections(timeoutMs = 2000) {
  if (!wssRef) return;
  const clients = [...wssRef.clients];
  const closed = Promise.all(clients.map((ws) => new Promise((resolve) => ws.once('close', resolve))));
  for (const ws of clients) ws.close(CLOSE.GOING_AWAY, 'Máy chủ khởi động lại');
  let timer;
  await Promise.race([closed, new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
  for (const ws of wssRef.clients) ws.terminate();
}

export { hubEvents };
