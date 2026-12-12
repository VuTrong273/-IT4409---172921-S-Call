import { errors } from '../lib/errors.js';
import { isUuid } from '../lib/validation.js';
import * as calls from '../services/calls.js';
import { on } from './router.js';

// Sự kiện cuộc gọi client -> server (asyncapi §8). Chỉ role `user`.
// Relay (offer/answer/ice_candidate/media_state) không bắt buộc requestId; nếu có thì server trả `ack {}`.

function requireUser(ctx) {
  if (ctx.role !== 'user') throw errors.forbidden('Tài khoản quản trị không dùng chức năng gọi điện');
}

function uuidOf(data, field) {
  if (!isUuid(data[field])) throw errors.validation([{ field, message: `${field} phải là UUID hợp lệ` }]);
  return data[field].toLowerCase();
}

on('call.invite', async (ctx, data) => {
  requireUser(ctx);
  const conversationId = uuidOf(data, 'conversationId');
  if (data.callType !== 'voice' && data.callType !== 'video') {
    throw errors.validation([{ field: 'callType', message: 'callType phải là voice hoặc video' }]);
  }
  return calls.inviteCall(ctx.ws, { conversationId, callType: data.callType });
});

on('call.accept', async (ctx, data) => {
  requireUser(ctx);
  return calls.acceptCall(ctx.ws, uuidOf(data, 'callId'));
});

on('call.reject', async (ctx, data) => {
  requireUser(ctx);
  return calls.rejectCall(ctx.ws, uuidOf(data, 'callId'));
});

on('call.cancel', async (ctx, data) => {
  requireUser(ctx);
  return calls.cancelCall(ctx.ws, uuidOf(data, 'callId'));
});

on('call.end', async (ctx, data) => {
  requireUser(ctx);
  const reason = data.reason ?? 'hangup';
  if (reason !== 'hangup' && reason !== 'failed') {
    throw errors.validation([{ field: 'reason', message: 'reason phải là hangup hoặc failed' }]);
  }
  return calls.endCall(ctx.ws, uuidOf(data, 'callId'), reason);
});

on('call.offer', async (ctx, data) => {
  requireUser(ctx);
  return calls.relaySdp(ctx.ws, 'call.offer', uuidOf(data, 'callId'), data.sdp);
});

on('call.answer', async (ctx, data) => {
  requireUser(ctx);
  return calls.relaySdp(ctx.ws, 'call.answer', uuidOf(data, 'callId'), data.sdp);
});

on('call.ice_candidate', async (ctx, data) => {
  requireUser(ctx);
  if (!('candidate' in data)) throw errors.validation([{ field: 'candidate', message: 'Thiếu candidate (null = hết candidate)' }]);
  return calls.relayIceCandidate(ctx.ws, uuidOf(data, 'callId'), data.candidate);
});

on('call.media_state', async (ctx, data) => {
  requireUser(ctx);
  return calls.relayMediaState(ctx.ws, uuidOf(data, 'callId'), data);
});
