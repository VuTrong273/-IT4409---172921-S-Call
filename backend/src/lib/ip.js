import net from 'node:net';

/**
 * IP thật của client. Ưu tiên header Cloudflare (`cf-connecting-ip`, Cloudflare Tunnel luôn ghi đè giá trị này),
 * sau đó `req.ip` (đã qua `trust proxy` của nginx).
 */
export function getClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  return (typeof cfIp === 'string' && cfIp.trim()) || req.ip || 'unknown';
}

/** IP hợp lệ để lưu vào cột `inet` (trả về null nếu không phải địa chỉ IP, tránh lỗi 500 khi header bị giả mạo). */
export function clientInet(req) {
  const ip = getClientIp(req).replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  return net.isIP(ip) ? ip : null;
}

export const userAgentOf = (req) => {
  const ua = req.get?.('user-agent') ?? req.headers?.['user-agent'];
  return typeof ua === 'string' && ua ? ua.slice(0, 500) : null;
};
