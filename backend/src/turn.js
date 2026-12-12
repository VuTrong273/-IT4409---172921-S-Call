import crypto from 'node:crypto';
import { config } from './config.js';

const { turn } = config;

// Cấu hình ICE (STUN/TURN) cho GET /api/v1/calls/ice-servers (openapi: IceServersResponse).
//   TURN_MODE=coturn : credential tạm thời HMAC (TURN REST API) cho container Coturn.
//   TURN_MODE=metered: lấy credential từ Metered.ca, chuẩn hóa `urls` thành mảng, cache 10 phút,
//                      lỗi mạng -> dùng cache cũ, không có cache -> chỉ STUN (cùng mạng vẫn gọi được).
//   TURN_MODE=none   : chỉ STUN.

const METERED_CACHE_MS = 10 * 60 * 1000;
const METERED_TIMEOUT_MS = 5_000;
let meteredCache = null; // { servers, at }

/**
 * Credential TURN tạm thời theo chuẩn "TURN REST API" (coturn: --use-auth-secret).
 *   username   = <thời điểm hết hạn (unix)>:<userId>
 *   credential = base64(HMAC-SHA1(TURN_SECRET, username))
 * Khóa dài hạn không bao giờ gửi cho trình duyệt.
 */
export function createCoturnCredentials(userId) {
  const expiresAt = Math.floor(Date.now() / 1000) + turn.ttlSeconds;
  const username = `${expiresAt}:${userId}`;
  const credential = crypto.createHmac('sha1', turn.secret).update(username).digest('base64');
  return { username, credential };
}

const toArray = (urls) => (Array.isArray(urls) ? urls : [urls]).filter((u) => typeof u === 'string' && u);

/**
 * Chuẩn hóa danh sách ICE server bất kỳ về đúng schema IceServer ({ urls: string[], username?, credential? })
 * và gộp các server dùng chung credential (ít ICE server hơn => trình duyệt dò nhanh hơn).
 */
export function normalizeIceServers(list) {
  const groups = new Map();
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || typeof s !== 'object') continue;
    const urls = toArray(s.urls ?? s.url);
    if (!urls.length) continue;
    const hasCred = typeof s.username === 'string' && typeof s.credential === 'string';
    const key = hasCred ? `turn:${s.username}:${s.credential}` : 'stun';
    if (!groups.has(key)) groups.set(key, hasCred ? { urls: [], username: s.username, credential: s.credential } : { urls: [] });
    const g = groups.get(key);
    for (const u of urls) if (!g.urls.includes(u)) g.urls.push(u);
  }
  return [...groups.values()];
}

async function fetchMetered() {
  if (meteredCache && Date.now() - meteredCache.at < METERED_CACHE_MS) return meteredCache.servers;
  try {
    if (!turn.meteredApp || !turn.meteredApiKey) throw new Error('chưa cấu hình METERED_APP_NAME / METERED_API_KEY');
    // https://www.metered.ca/docs/turn-rest-api/get-credential-list
    const url = `https://${turn.meteredApp}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(turn.meteredApiKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(METERED_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Metered trả về HTTP ${res.status}`);
    const servers = (await res.json()).filter((s) => s && s.urls);
    if (!servers.length) throw new Error('Metered trả về danh sách rỗng');
    meteredCache = { servers, at: Date.now() };
    return servers;
  } catch (err) {
    console.error('[turn] không lấy được credential Metered:', err.message);
    return meteredCache?.servers ?? []; // cache cũ (nếu có) hoặc chỉ STUN
  }
}

export async function getIceServers(userId) {
  const servers = [{ urls: turn.stunUrls }];
  if (turn.mode === 'coturn') {
    servers.push({ urls: turn.urls, ...createCoturnCredentials(userId) });
  } else if (turn.mode === 'metered') {
    servers.push(...(await fetchMetered()));
  }
  return { iceServers: normalizeIceServers(servers), ttlSeconds: turn.ttlSeconds };
}
