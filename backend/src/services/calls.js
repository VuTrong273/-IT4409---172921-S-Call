import { config } from '../config.js';
import { query } from '../db.js';
import { AppError, errors, isUniqueViolation } from '../lib/errors.js';
import { pageResult } from '../lib/http.js';
import { iso, userColumns, userSummary } from '../lib/serializers.js';
import { hub, hubEvents, send } from '../realtime/hub.js';
import { connectionUnlocked } from '../realtime/unlocks.js';
import { loadMembership } from './conversations.js';
import { deliverNewMessage, loadMessagesByIds } from './messages.js';

// Cuộc gọi WebRTC 1-1 (asyncapi §8): máy trạng thái trong RAM (backend chạy MỘT instance) + bảng `calls`.
//
//   ringing --call.accept--> ongoing --call.end--> ended / failed
//      |--call.reject--> rejected      |--mất WS quá 10 s--> ended (disconnected)
//      |--call.cancel--> canceled      |--chặn nhau--> ended (blocked)
//      |--hết 30 s-----> missed (timeout)
//   Nếu người nhận ngoại tuyến, chờ kết nối trong RAM trước khi bắt đầu tính thời gian đổ chuông.
//   Bản ghi DB giữ status 'ringing' cho cả hai giai đoạn để giữ ràng buộc một cuộc gọi trên hội thoại.
//
// Mỗi cuộc gọi gắn với MỘT kết nối của mỗi bên: kết nối caller lúc `call.invite`, kết nối callee lúc `call.accept`.
// offer/answer/ice_candidate/media_state chỉ chuyển giữa hai kết nối này. Mất kết nối khi `ongoing`: server chờ
// CALL_RECONNECT_GRACE_SECONDS; trong lúc chờ, frame call.* đầu tiên (nên là `call.media_state`) từ một kết nối mới
// của cùng người dùng sẽ gắn lại kết nối đó vào cuộc gọi.
// Mọi kết thúc: cập nhật DB, `call.ended` cho mọi kết nối của hai bên, tin hệ thống `type = call` + `message.new`.

const RING_MS = config.call.ringTimeoutSeconds * 1000;
const GRACE_MS = config.call.reconnectGraceSeconds * 1000;
const INVITE_WINDOW_MS = 60_000;
const INVITE_MAX = 5;
const ICE_WINDOW_MS = 10_000;
const ICE_MAX = 100;
const MAX_SDP = 32_768;
const DELETED_NAME = 'Người dùng đã xóa';
const RESERVED = Symbol('reserved'); // giữ chỗ trong lúc `call.invite` đang kiểm tra (chống gọi chồng)

const active = new Map(); // callId -> trạng thái cuộc gọi đang ringing/ongoing
const busy = new Map(); // userId -> callId | RESERVED
const inviteTimes = new Map(); // userId -> [ms]

const callInProgress = (message) => new AppError(409, 'CALL_IN_PROGRESS', message);
const invalidState = (message) => new AppError(409, 'INVALID_STATE', message);
const callNotFound = () => errors.notFound('Không tìm thấy cuộc gọi');
const rateLimited = (message, retryMs) =>
  new AppError(429, 'RATE_LIMITED', message, { headers: { 'Retry-After': String(Math.max(Math.ceil(retryMs / 1000), 1)) } });

// ---------------------------------------------------------------------------
// Serializer (openapi: Call)
// ---------------------------------------------------------------------------
const CALL_SELECT = `
  SELECT k.id, k.conversation_id, k.call_type, k.status, k.end_reason, k.screen_shared,
         k.created_at, k.answered_at, k.ended_at, k.ended_by, k.duration_seconds, k.caller_id, k.callee_id,
         ${userColumns('cu', 'caller_')}, cu.status AS caller_status,
         ${userColumns('ce', 'callee_')}, ce.status AS callee_status
    FROM calls k
    JOIN users cu ON cu.id = k.caller_id
    JOIN users ce ON ce.id = k.callee_id`;

function party(row, prefix) {
  const summary = userSummary(row, prefix);
  if (row[`${prefix}status`] === 'deleted') return { ...summary, displayName: DELETED_NAME, avatarUrl: null };
  return summary;
}

function callView(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    caller: party(row, 'caller_'),
    callee: party(row, 'callee_'),
    callType: row.call_type,
    status: row.status,
    endReason: row.end_reason ?? null,
    screenShared: row.screen_shared || Boolean(active.get(row.id)?.screenShared),
    createdAt: iso(row.created_at),
    answeredAt: iso(row.answered_at),
    endedAt: iso(row.ended_at),
    durationSeconds: row.duration_seconds ?? null,
  };
}

async function loadCallView(callId) {
  const { rows } = await query(`${CALL_SELECT} WHERE k.id = $1`, [callId]);
  return rows[0] ? callView(rows[0]) : null;
}

// ---------------------------------------------------------------------------
// REST: GET /calls/{callId}, GET /conversations/{id}/calls
// ---------------------------------------------------------------------------

/** Chỉ caller / callee xem được; người khác nhận 404 (không lộ sự tồn tại). */
export async function getCall(userId, callId) {
  const { rows } = await query(`${CALL_SELECT} WHERE k.id = $1 AND (k.caller_id = $2 OR k.callee_id = $2)`, [callId, userId]);
  if (!rows[0]) throw callNotFound();
  return callView(rows[0]);
}

/** `member`: dòng thành viên đã kiểm tra mở khóa. Chỉ cuộc gọi từ lúc người xem tham gia hội thoại, mới -> cũ. */
export async function listConversationCalls(member, pagination) {
  const params = [member.conversation_id, member.joined_at];
  const [list, count] = await Promise.all([
    query(
      `${CALL_SELECT} WHERE k.conversation_id = $1 AND k.created_at >= $2
        ORDER BY k.created_at DESC, k.id DESC LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    ),
    query(`SELECT count(*) AS total FROM calls k WHERE k.conversation_id = $1 AND k.created_at >= $2`, params),
  ]);
  return pageResult(list.rows.map(callView), pagination, Number(count.rows[0].total));
}

// ---------------------------------------------------------------------------
// Kết thúc cuộc gọi
// ---------------------------------------------------------------------------

function release(state) {
  clearTimeout(state.ringTimer);
  clearTimeout(state.graceTimers.caller);
  clearTimeout(state.graceTimers.callee);
  active.delete(state.id);
  for (const id of [state.callerId, state.calleeId]) if (busy.get(id) === state.id) busy.delete(id);
}

/** Phát `call.ended` cho hai bên và tạo tin hệ thống `type = call` (người gửi = caller, như dữ liệu mẫu). */
async function announceEnded(row, { notify = true } = {}) {
  if (notify) {
    hub.sendToUsers([row.caller_id, row.callee_id], 'call.ended', {
      callId: row.id,
      conversationId: row.conversation_id,
      status: row.status,
      endReason: row.end_reason,
      endedBy: row.ended_by ?? null,
      durationSeconds: row.duration_seconds ?? null,
      endedAt: iso(row.ended_at),
    });
  }
  const { rows } = await query(
    `INSERT INTO messages (conversation_id, sender_id, type, call_id)
     VALUES ($1, $2, 'call', $3)
     ON CONFLICT (call_id) WHERE call_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [row.conversation_id, row.caller_id, row.id]
  );
  if (rows[0] && notify) {
    const [message] = await loadMessagesByIds([rows[0].id]);
    await deliverNewMessage(message);
  }
}

/** Idempotent: chỉ lần gọi đầu tiên có tác dụng. */
async function finishCall(state, { status, reason, endedBy = null }) {
  if (state.ending) return;
  state.ending = true;
  release(state);
  try {
    const { rows } = await query(
      `UPDATE calls SET status = $2, end_reason = $3, ended_by = $4, ended_at = now(), screen_shared = screen_shared OR $5
        WHERE id = $1 AND status IN ('ringing', 'ongoing')
        RETURNING *`,
      [state.id, status, reason, endedBy, state.screenShared]
    );
    if (rows[0]) await announceEnded(rows[0]);
  } catch (err) {
    console.error(`[call] lỗi khi kết thúc cuộc gọi ${state.id}:`, err);
  }
}

// ---------------------------------------------------------------------------
// call.invite
// ---------------------------------------------------------------------------

function checkInviteRate(userId) {
  const now = Date.now();
  const times = (inviteTimes.get(userId) ?? []).filter((t) => now - t < INVITE_WINDOW_MS);
  if (times.length >= INVITE_MAX) {
    inviteTimes.set(userId, times);
    throw rateLimited('Bạn gọi quá nhiều lần, vui lòng thử lại sau ít phút', INVITE_WINDOW_MS - (now - times[0]));
  }
  times.push(now);
  inviteTimes.set(userId, times);
}

function startRinging(state, notifyCaller) {
  clearTimeout(state.ringTimer);
  state.status = 'ringing';
  state.ringAudioAt = Date.now() + 350;
  state.ringTimer = setTimeout(() => finishCall(state, { status: 'missed', reason: 'timeout' }), RING_MS);
  if (notifyCaller) send(state.callerWs, 'call.ringing', { callId: state.id, ringAudioAt: state.ringAudioAt });
  hub.sendToUser(state.calleeId, 'call.incoming', {
    callId: state.id,
    conversationId: state.conversationId,
    callType: state.callType,
    caller: state.caller,
    ringAudioAt: state.ringAudioAt,
    ringTimeoutSeconds: config.call.ringTimeoutSeconds,
  });
}

hubEvents.on('user:online', (userId) => {
  const state = active.get(busy.get(userId));
  if (state?.calleeId !== userId || state.status !== 'waiting') return;
  loadPeer(state.conversationId, state.callerId).then((peer) => {
    if (state.ending || state.status !== 'waiting' || !hub.isOnline(userId)) return;
    if (!peer || peer.status !== 'active' || !peer.is_friend || peer.blocked) {
      return finishCall(state, { status: 'missed', reason: peer?.blocked ? 'blocked' : 'disconnected' });
    }
    startRinging(state, true);
  }).catch((error) => console.error('[call] lỗi khi bắt đầu đổ chuông:', error));
});

/** Người kia trong hội thoại 1-1 kèm trạng thái chặn / bạn bè. */
async function loadPeer(conversationId, userId) {
  const { rows } = await query(
    `SELECT ${userColumns('u')}, u.status,
            EXISTS (SELECT 1 FROM user_blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $2)) AS blocked,
            EXISTS (SELECT 1 FROM v_user_friends vf WHERE vf.user_id = $2 AND vf.friend_id = u.id) AS is_friend
       FROM conversation_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.conversation_id = $1 AND pm.user_id <> $2`,
    [conversationId, userId]
  );
  return rows[0] ?? null;
}

/**
 * `ws`: kết nối của caller. Trả về { callId, call } cho `ack`.
 * Callee bận: kết thúc ngay. Callee ngoại tuyến: trả phase=waiting và chờ họ kết nối.
 */
export async function inviteCall(ws, { conversationId, callType }) {
  const callerId = ws.userId;
  checkInviteRate(callerId);
  if (busy.has(callerId)) throw callInProgress('Bạn đang trong một cuộc gọi khác');

  busy.set(callerId, RESERVED);
  let calleeReserved = null;
  try {
    const member = await loadMembership(conversationId, callerId);
    if (member.type !== 'direct') throw errors.forbidden('Chỉ gọi được trong cuộc trò chuyện 1-1');
    if (!connectionUnlocked(ws, conversationId, { hasPin: Boolean(member.pin_hash), pinSetAt: member.pin_set_at })) {
      throw errors.conversationLocked();
    }
    const peer = await loadPeer(conversationId, callerId);
    if (!peer || peer.status === 'deleted') throw errors.forbidden('Người dùng này không còn tồn tại');
    if (peer.blocked) throw errors.forbidden('Bạn không thể gọi cho người dùng này', 'USER_BLOCKED');
    if (!peer.is_friend) throw errors.forbidden('Chỉ gọi được cho người đã là bạn bè');
    for (const s of active.values()) {
      if (s.conversationId === conversationId) throw callInProgress('Cuộc trò chuyện này đang có cuộc gọi');
    }

    // Tài khoản không hoạt động không thể kết nối để nhận lời mời.
    const calleeBusy = busy.has(peer.id);
    if (calleeBusy || peer.status !== 'active') {
      const [status, reason] = calleeBusy ? ['rejected', 'busy'] : ['missed', 'disconnected'];
      const { rows } = await query(
        `INSERT INTO calls (conversation_id, caller_id, callee_id, call_type, status, end_reason, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, now()) RETURNING *`,
        [conversationId, callerId, peer.id, callType, status, reason]
      );
      setImmediate(() => announceEnded(rows[0]).catch((err) => console.error('[call] lỗi phát call.ended:', err)));
      return { callId: rows[0].id, call: await loadCallView(rows[0].id) };
    }

    busy.set(peer.id, RESERVED);
    calleeReserved = peer.id;
    let row;
    try {
      ({ rows: [row] } = await query(
        `INSERT INTO calls (conversation_id, caller_id, callee_id, call_type) VALUES ($1, $2, $3, $4) RETURNING *`,
        [conversationId, callerId, peer.id, callType]
      ));
    } catch (err) {
      if (isUniqueViolation(err, 'uq_calls_one_active_per_conversation')) {
        throw callInProgress('Cuộc trò chuyện này đang có cuộc gọi');
      }
      throw err;
    }

    const call = await loadCallView(row.id);
    const state = {
      id: row.id,
      conversationId,
      callerId,
      calleeId: peer.id,
      callType,
      caller: call.caller,
      status: 'waiting',
      callerWs: ws,
      calleeWs: null,
      accepting: false,
      ending: false,
      screenShared: false,
      graceTimers: { caller: null, callee: null },
      iceTimes: new Map(),
    };
    active.set(state.id, state);
    busy.set(callerId, state.id);
    busy.set(peer.id, state.id);
    calleeReserved = null;
    if (ws.readyState !== ws.OPEN) await finishCall(state, { status: 'canceled', reason: 'disconnected' });
    else if (hub.isOnline(peer.id)) startRinging(state, false);
    else state.ringTimer = setTimeout(() => finishCall(state, { status: 'missed', reason: 'disconnected' }), RING_MS);
    return { callId: state.id, call, phase: state.status, ringAudioAt: state.ringAudioAt };
  } finally {
    if (busy.get(callerId) === RESERVED) busy.delete(callerId);
    if (calleeReserved && busy.get(calleeReserved) === RESERVED) busy.delete(calleeReserved);
  }
}

// ---------------------------------------------------------------------------
// call.accept / reject / cancel / end
// ---------------------------------------------------------------------------

/** Cuộc gọi đang diễn ra mà người dùng là một bên; không có -> 404. */
function stateFor(userId, callId) {
  const state = active.get(callId);
  if (!state || state.ending || (state.callerId !== userId && state.calleeId !== userId)) throw callNotFound();
  return state;
}

const otherCalleeConnections = (state, except) => [...hub.connectionsOf(state.calleeId)].filter((c) => c !== except);

export async function acceptCall(ws, callId) {
  const state = stateFor(ws.userId, callId);
  if (state.calleeId !== ws.userId) throw errors.forbidden('Chỉ người được gọi mới nghe máy được');
  if (state.status !== 'ringing' || state.accepting) throw invalidState('Cuộc gọi không còn đổ chuông');
  state.accepting = true;
  clearTimeout(state.ringTimer);

  const { rows } = await query(
    `UPDATE calls SET status = 'ongoing', answered_at = now() WHERE id = $1 AND status = 'ringing' RETURNING answered_at`,
    [callId]
  );
  if (!rows[0] || state.ending) throw invalidState('Cuộc gọi đã kết thúc');
  state.status = 'ongoing';
  state.calleeWs = ws;
  const acceptedAt = iso(rows[0].answered_at);

  if (state.callerWs) send(state.callerWs, 'call.accepted', { callId, acceptedAt });
  for (const c of otherCalleeConnections(state, ws)) send(c, 'call.handled_elsewhere', { callId, action: 'accepted' });
  return { callId };
}

export async function rejectCall(ws, callId) {
  const state = stateFor(ws.userId, callId);
  if (state.calleeId !== ws.userId) throw errors.forbidden('Chỉ người được gọi mới từ chối được');
  if (state.status !== 'ringing' || state.accepting) throw invalidState('Cuộc gọi không còn đổ chuông');
  for (const c of otherCalleeConnections(state, ws)) send(c, 'call.handled_elsewhere', { callId, action: 'rejected' });
  await finishCall(state, { status: 'rejected', reason: 'rejected', endedBy: ws.userId });
  return {};
}

export async function cancelCall(ws, callId) {
  const state = stateFor(ws.userId, callId);
  if (state.callerId !== ws.userId) throw errors.forbidden('Chỉ người gọi mới hủy được cuộc gọi');
  if (!['waiting', 'ringing'].includes(state.status) || state.accepting) throw invalidState('Cuộc gọi đã được nghe máy, hãy dùng call.end');
  await finishCall(state, { status: 'canceled', reason: 'canceled', endedBy: ws.userId });
  return {};
}

/** `call.end` khi `ongoing`. Gửi lúc còn đổ chuông thì hiểu là hủy (caller) / từ chối (callee). */
export async function endCall(ws, callId, reason = 'hangup') {
  const state = stateFor(ws.userId, callId);
  if (['waiting', 'ringing'].includes(state.status) && !state.accepting) {
    return state.callerId === ws.userId ? cancelCall(ws, callId) : rejectCall(ws, callId);
  }
  if (state.status !== 'ongoing') throw invalidState('Cuộc gọi đang được kết nối, vui lòng thử lại');
  await finishCall(state, {
    status: reason === 'failed' ? 'failed' : 'ended',
    reason: reason === 'failed' ? 'failed' : 'hangup',
    endedBy: ws.userId,
  });
  return {};
}

// ---------------------------------------------------------------------------
// Relay: call.offer / call.answer / call.ice_candidate / call.media_state
// ---------------------------------------------------------------------------

/**
 * Kết nối đầu cuối của người gửi + kết nối của đối phương. Trong thời gian chờ kết nối lại,
 * kết nối mới của cùng người dùng được gắn lại vào cuộc gọi.
 */
function relayEnds(ws, callId) {
  const state = stateFor(ws.userId, callId);
  if (state.status !== 'ongoing') throw invalidState('Cuộc gọi chưa được nghe máy');
  const role = state.callerId === ws.userId ? 'caller' : 'callee';
  const key = `${role}Ws`;
  if (state[key] !== ws) {
    if (state[key]) throw errors.forbidden('Cuộc gọi đang diễn ra ở thiết bị hoặc tab khác');
    state[key] = ws;
    clearTimeout(state.graceTimers[role]);
    state.graceTimers[role] = null;
  }
  return { state, peerWs: role === 'caller' ? state.calleeWs : state.callerWs };
}

export function relaySdp(ws, type, callId, sdp) {
  if (typeof sdp !== 'string' || !sdp.length || sdp.length > MAX_SDP) {
    throw errors.validation([{ field: 'sdp', message: `sdp phải là chuỗi từ 1 đến ${MAX_SDP} ký tự` }]);
  }
  const { peerWs } = relayEnds(ws, callId);
  if (peerWs) send(peerWs, type, { callId, sdp });
  return {};
}

const optString = (value, max) => value === undefined || value === null || (typeof value === 'string' && value.length <= max);

export function relayIceCandidate(ws, callId, candidate) {
  if (candidate !== null) {
    const valid =
      candidate &&
      typeof candidate === 'object' &&
      typeof candidate.candidate === 'string' &&
      candidate.candidate.length <= 2048 &&
      optString(candidate.sdpMid, 256) &&
      optString(candidate.usernameFragment, 256) &&
      (candidate.sdpMLineIndex === undefined ||
        candidate.sdpMLineIndex === null ||
        (Number.isInteger(candidate.sdpMLineIndex) && candidate.sdpMLineIndex >= 0 && candidate.sdpMLineIndex < 1024));
    if (!valid) throw errors.validation([{ field: 'candidate', message: 'candidate không hợp lệ' }]);
  }
  const { state, peerWs } = relayEnds(ws, callId);

  const now = Date.now();
  const times = (state.iceTimes.get(ws.userId) ?? []).filter((t) => now - t < ICE_WINDOW_MS);
  if (times.length >= ICE_MAX) {
    state.iceTimes.set(ws.userId, times);
    throw rateLimited('Gửi ICE candidate quá nhanh', ICE_WINDOW_MS - (now - times[0]));
  }
  times.push(now);
  state.iceTimes.set(ws.userId, times);

  const clean =
    candidate === null
      ? null
      : {
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid ?? null,
          sdpMLineIndex: candidate.sdpMLineIndex ?? null,
          usernameFragment: candidate.usernameFragment ?? null,
        };
  if (peerWs) send(peerWs, 'call.ice_candidate', { callId, candidate: clean });
  return {};
}

export async function relayMediaState(ws, callId, { audioEnabled, videoEnabled, screenSharing }) {
  const bad = Object.entries({ audioEnabled, videoEnabled, screenSharing }).filter(([, v]) => typeof v !== 'boolean');
  if (bad.length) throw errors.validation(bad.map(([field]) => ({ field, message: `${field} phải là true hoặc false` })));
  const { state, peerWs } = relayEnds(ws, callId);
  // Chuyển tiếp đồng bộ (giữ đúng thứ tự frame). callView() ghép state.screenShared nên GET ngay sau đó vẫn đúng.
  if (peerWs) send(peerWs, 'call.media_state', { callId, audioEnabled, videoEnabled, screenSharing });
  if (screenSharing && !state.screenShared) {
    state.screenShared = true;
    await query(`UPDATE calls SET screen_shared = true WHERE id = $1`, [callId]);
  }
  return {};
}

// ---------------------------------------------------------------------------
// Sự kiện hệ thống
// ---------------------------------------------------------------------------

/** Gọi SAU khi kết nối đã bị gỡ khỏi hub (ws.js, sự kiện close). */
export function onConnectionClosed(ws) {
  for (const state of [...active.values()]) {
    if (state.ending) continue;
    if (state.status === 'waiting') {
      if (state.callerWs === ws) finishCall(state, { status: 'canceled', reason: 'disconnected' });
      continue;
    }
    if (state.status === 'ringing' && !state.accepting) {
      if (state.callerWs === ws) {
        // Người gọi đóng tab / mất mạng khi đang đổ chuông: không còn ai để nghe máy
        finishCall(state, { status: 'canceled', reason: 'disconnected' });
      } else if (state.calleeId === ws.userId && !hub.isOnline(state.calleeId)) {
        finishCall(state, { status: 'missed', reason: 'disconnected' });
      }
      continue;
    }
    for (const role of ['caller', 'callee']) {
      if (state[`${role}Ws`] !== ws) continue;
      state[`${role}Ws`] = null;
      clearTimeout(state.graceTimers[role]);
      state.graceTimers[role] = setTimeout(() => finishCall(state, { status: 'ended', reason: 'disconnected' }), GRACE_MS);
    }
  }
}

/** Chặn nhau khi đang gọi: kết thúc ngay với endReason = blocked. */
export async function endCallsBetween(userA, userB, endedBy) {
  const states = [...active.values()].filter(
    (s) => (s.callerId === userA && s.calleeId === userB) || (s.callerId === userB && s.calleeId === userA)
  );
  await Promise.all(
    states.map((s) =>
      finishCall(s, { status: s.status === 'ongoing' || s.accepting ? 'ended' : 'canceled', reason: 'blocked', endedBy })
    )
  );
}

/** Tài khoản bị khóa / xóa: kết thúc ngay mọi cuộc gọi của người đó (không chờ kết nối lại). */
export async function endCallsOfUser(userId) {
  const states = [...active.values()].filter((s) => s.callerId === userId || s.calleeId === userId);
  await Promise.all(
    states.map((s) =>
      finishCall(
        s,
        s.status === 'ongoing' || s.accepting
          ? { status: 'ended', reason: 'disconnected' }
          : { status: s.callerId === userId ? 'canceled' : 'missed', reason: 'disconnected' }
      )
    )
  );
}

/** Tắt máy chủ: kết thúc mọi cuộc gọi đang diễn ra (gửi call.ended trước khi đóng kết nối). */
export async function endAllCalls() {
  await Promise.all(
    [...active.values()].map((s) =>
      finishCall(s, s.status === 'ongoing' ? { status: 'ended', reason: 'disconnected' } : { status: 'missed', reason: 'disconnected' })
    )
  );
}

/** Khởi động: cuộc gọi còn treo trong DB (tiến trình trước bị dừng đột ngột) -> kết thúc + tin hệ thống. */
export async function recoverStaleCalls() {
  const { rows } = await query(
    `UPDATE calls
        SET status = CASE WHEN status = 'ongoing' THEN 'ended'::call_status ELSE 'missed'::call_status END,
            end_reason = 'disconnected', ended_at = now()
      WHERE status IN ('ringing', 'ongoing')
      RETURNING *`
  );
  for (const row of rows) await announceEnded(row, { notify: false });
  if (rows.length) console.log(`[call] đã kết thúc ${rows.length} cuộc gọi còn treo từ lần chạy trước`);
}

/** Dùng cho thống kê / kiểm thử. */
export const activeCallCount = () => active.size;
