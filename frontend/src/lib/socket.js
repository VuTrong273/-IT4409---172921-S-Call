import { api } from './api.js';

// Kết nối WebSocket theo Docs/[S-Call] asyncapi.yaml:
//   1) POST /auth/ws-ticket  -> ticket sống 60 giây, dùng một lần
//   2) mở wss://<host>/ws?ticket=<ticket>
// Mọi frame có dạng { type, requestId?, data }.

export async function openSocket(onEvent) {
  const { ticket } = await api('/auth/ws-ticket', { method: 'POST' });
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?ticket=${encodeURIComponent(ticket)}`);

  let clockOffset = 0;
  let pendingPing;
  let pongTimeout;
  function ping() {
    if (ws.readyState !== WebSocket.OPEN) return;
    const sentAt = Date.now();
    pendingPing = { sentAt, requestId: String(sentAt) };
    ws.send(JSON.stringify({ type: 'ping', requestId: pendingPing.requestId }));
    clearTimeout(pongTimeout);
    pongTimeout = setTimeout(() => ws.close(), 10000);
  }
  ws.onmessage = (e) => {
    const frame = JSON.parse(e.data);
    const serverTime = Date.parse(frame.data?.serverTime);
    if (Number.isFinite(serverTime)) {
      if (frame.type === 'connection.ready') {
        clockOffset = serverTime - Date.now();
        ping();
      } else if (frame.type === 'pong' && pendingPing && frame.requestId === pendingPing.requestId) {
        clearTimeout(pongTimeout);
        clockOffset = serverTime - (pendingPing.sentAt + Date.now()) / 2;
        pendingPing = undefined;
      }
    }
    onEvent(frame);
  };
  // Heartbeat: gửi ping mỗi 25 giây
  const heartbeat = setInterval(ping, 25_000);
  ws.onclose = () => {
    clearInterval(heartbeat);
    clearTimeout(pongTimeout);
  };

  const send = (type, data, requestId = crypto.randomUUID()) => {
    ws.send(JSON.stringify({ type, requestId, data }));
    return requestId;
  };
  return { ws, send, serverNow: () => Date.now() + clockOffset };
}
