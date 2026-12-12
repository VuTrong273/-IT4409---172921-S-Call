// Tiện ích dùng chung cho các smoke test (chạy bằng Node >= 22, không cần thư viện test).
//   BASE_URL mặc định http://localhost:3000 (gọi thẳng backend), có thể trỏ vào http://localhost:8080 (qua nginx).
import WebSocket from 'ws';

export const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const API = `${BASE}/api/v1`;
export const PASSWORD = 'Scall@2026';

let passed = 0;
let failed = 0;

export function check(name, condition, extra) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${name}`, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : '');
  }
}

export function section(title) {
  console.log(`\n# ${title}`);
}

export function summary() {
  console.log(`\nKết quả: ${passed} đạt, ${failed} lỗi`);
  process.exitCode = failed ? 1 : 0;
}

// Mỗi request mang một IP giả khác nhau để không chạm rate limit đăng nhập (10 lần/phút/IP) khi chạy test.
let ipCounter = Math.floor(Math.random() * 200);
const nextIp = () => `10.99.${Math.floor(ipCounter / 250) % 250}.${(ipCounter++ % 250) + 1}`;

export async function call(method, path, { token, body, headers = {}, form } = {}) {
  // /dev/* bị chặn khi có header Cloudflare (đúng thiết kế), nên không gắn IP giả cho các đường dẫn này
  // Khi test qua tên miền Cloudflare thật (NO_FAKE_IP=1) không được gửi header này: Cloudflare trả lỗi 1000.
  const cf = path.startsWith('/dev/') || process.env.NO_FAKE_IP ? {} : { 'CF-Connecting-IP': nextIp() };
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...cf,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

export async function login(identifier, password = PASSWORD) {
  const res = await call('POST', '/auth/login', { body: { identifier, password } });
  if (res.status !== 200) throw new Error(`Đăng nhập ${identifier} thất bại: ${res.status} ${JSON.stringify(res.data)}`);
  return res.data;
}

/** Mở WebSocket bằng ticket; trả về { ws, events, next(type), closed } */
export async function openSocket(token) {
  const { data } = await call('POST', '/auth/ws-ticket', { token });
  return connectWithTicket(data.ticket);
}

export function connectWithTicket(ticket) {
  const url = `${BASE.replace(/^http/, 'ws')}/ws${ticket === undefined ? '' : `?ticket=${encodeURIComponent(ticket)}`}`;
  const ws = new WebSocket(url);
  const events = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    // Một sự kiện chỉ giao cho một lần chờ; không ai chờ thì giữ lại trong `events`.
    const w = waiters.find((x) => x.match(msg));
    if (w) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(msg);
    } else {
      events.push(msg);
    }
  });
  const closed = new Promise((resolve) => ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() })));
  ws.on('error', () => {});
  const next = (match, timeout = 3000) => {
    const fn = typeof match === 'string' ? (m) => m.type === match : match;
    const found = events.find(fn);
    if (found) {
      events.splice(events.indexOf(found), 1);
      return Promise.resolve(found);
    }
    return new Promise((resolve, reject) => {
      const w = { match: fn, resolve };
      waiters.push(w);
      setTimeout(() => {
        const i = waiters.indexOf(w);
        if (i >= 0) {
          waiters.splice(i, 1);
          reject(new Error(`Hết giờ chờ sự kiện ${typeof match === 'string' ? match : 'tùy chỉnh'}`));
        }
      }, timeout);
    });
  };
  const sendFrame = (type, data, requestId) => ws.send(JSON.stringify({ type, requestId, data }));
  return { ws, events, next, closed, send: sendFrame };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Chờ tối đa `ms`; hết giờ (hoặc promise bị reject vì hết giờ chờ sự kiện) thì trả `fallback`. */
export const withTimeout = (promise, ms, fallback = null) =>
  Promise.race([promise.catch(() => fallback), sleep(ms).then(() => fallback)]);

/** PNG 1x1 hợp lệ. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
