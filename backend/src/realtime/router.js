import { AppError } from '../lib/errors.js';
import { send } from './hub.js';

// Bảng định tuyến sự kiện client -> server theo asyncapi.yaml.
// Handler: async (ctx, data, msg) => kết quả. Nếu frame có requestId và handler trả về object -> `ack`.
// Ném AppError -> `error` { code, message, retryAfterSeconds? } mang đúng requestId.

const handlers = new Map();

export function on(type, handler, { ack = true } = {}) {
  handlers.set(type, { handler, ack });
}

export async function dispatch(ws, msg) {
  const { type, requestId } = msg;
  const rid = typeof requestId === 'string' && requestId.length <= 64 ? requestId : undefined;
  const entry = handlers.get(type);
  if (!entry) {
    send(ws, 'error', { code: 'UNKNOWN_EVENT', message: `Sự kiện chưa hỗ trợ: ${String(type).slice(0, 64)}` }, rid);
    return;
  }
  const ctx = { ws, userId: ws.userId, sessionId: ws.sessionId, role: ws.role, requestId: rid };
  try {
    const result = await entry.handler(ctx, msg.data && typeof msg.data === 'object' ? msg.data : {}, msg);
    if (entry.ack && rid) send(ws, 'ack', result ?? {}, rid);
  } catch (err) {
    if (err instanceof AppError) {
      const retry = err.headers?.['Retry-After'];
      send(
        ws,
        'error',
        { code: err.code, message: err.message, ...(retry ? { retryAfterSeconds: Number(retry) } : {}) },
        rid
      );
    } else {
      console.error(`[ws] lỗi khi xử lý ${type}:`, err);
      send(ws, 'error', { code: 'INTERNAL_ERROR', message: 'Lỗi hệ thống' }, rid);
    }
  }
}
