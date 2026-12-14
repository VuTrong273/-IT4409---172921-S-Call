import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import createCallPeer from './callPeer.js';
import { translateWorkspace as t } from '../conversations/workspaceLanguage.js';

const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
const resultOf = (data) => data.endReason === 'busy' ? 'busy'
  : ({ ended: 'completed', rejected: 'declined', canceled: 'cancelled' }[data.status] ?? data.status);

export default function useServerCalls(socket, chat) {
  const [current, setCurrent] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const active = useRef(null);
  const requests = useRef(new Map());
  const peer = useRef(null);
  const captures = useRef({});
  const pending = useRef(new Set());
  const accepting = useRef(null);
  const early = useRef([]);
  const finishTimer = useRef(null);
  const reconnectCheck = useRef(null);

  function put(call) {
    active.current = call;
    setCurrent(call);
  }

  function update(change) {
    if (active.current) put({ ...active.current, ...change });
  }

  function signal(type, data) {
    const connection = socket.current;
    if (connection?.ws.readyState !== WebSocket.OPEN) return false;
    try {
      connection.ws.send(JSON.stringify({ type, data }));
      return true;
    } catch { return false; }
  }

  function request(type, data) {
    const connection = socket.current;
    if (connection?.ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error(t('Chưa kết nối được cuộc gọi.')));
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const timer = setTimeout(() => {
        requests.current.delete(id);
        reject(new Error(t('Máy chủ không phản hồi cuộc gọi.')));
      }, 8500);
      requests.current.set(id, { resolve, reject, timer });
      try { connection.send(type, data, id); }
      catch (failure) { clearTimeout(timer); requests.current.delete(id); reject(failure); }
    });
  }

  function cleanup() {
    clearTimeout(finishTimer.current);
    reconnectCheck.current?.abort();
    peer.current?.close();
    peer.current = null;
    Object.values(captures.current).forEach(stop);
    captures.current = {};
    pending.current.clear();
    accepting.current = null;
    early.current = [];
  }

  useEffect(() => () => {
    cleanup();
    for (const { timer } of requests.current.values()) clearTimeout(timer);
    requests.current.clear();
  }, []);

  function close(call, data) {
    if (active.current !== call && active.current?.id !== call.id) return;
    cleanup();
    put(null);
    if (data) {
      const ended = { ...call, ...data, phase: 'ended', result: resultOf(data), duration: data.durationSeconds ?? 0, endedAt: Date.parse(data.endedAt) || Date.now() };
      setHistory((previous) => [ended, ...previous.filter((item) => item.id !== call.id)]);
    }
  }

  async function start(person, type) {
    if (active.current) return;
    const dialing = { person, type, direction: 'outgoing', createdAt: Date.now(), phase: 'waiting', id: 'dialing', mic: false };
    const callCaptures = captures.current;
    put(dialing);
    if (type === 'video') capture('camera');
    try {
      const row = await chat.openDirect(person);
      const unlocked = chat.unlockToken(row.conversationId);
      if (captures.current !== callCaptures) return;
      if (unlocked) await request('conversation.unlock', { conversationId: row.conversationId, unlockToken: unlocked });
      if (captures.current !== callCaptures) return;
      const { callId, call, phase, ringAudioAt } = await request('call.invite', { conversationId: row.conversationId, callType: type });
      if (captures.current !== callCaptures) { if (call.status === 'ringing') signal('call.cancel', { callId }); return; }
      const next = { ...active.current, id: callId, conversationId: row.conversationId, ringAudioAt, phase: phase === 'waiting' ? 'waiting' : 'ringing' };
      put(next);
      if (call.status !== 'ringing') close(next, call);
    } catch (failure) {
      if (captures.current !== callCaptures) return;
      close(active.current);
      setError(failure.message);
    }
  }

  function shareState() {
    const call = active.current;
    if (call?.phase !== 'active') return;
    const { mic, camera, screen } = captures.current;
    signal('call.media_state', {
      callId: call.id, audioEnabled: Boolean(mic?.getAudioTracks()[0]?.enabled),
      videoEnabled: Boolean(camera || screen), screenSharing: Boolean(screen),
    });
  }

  async function resyncCall() {
    const call = active.current;
    if (!call || call.id === 'dialing') return;
    // Resume signaling immediately so the backend can rebind within its grace period.
    shareState();
    reconnectCheck.current?.abort();
    const controller = new AbortController();
    reconnectCheck.current = controller;
    const { signal } = controller;
    try {
      const state = await api(`/calls/${call.id}`, { signal });
      if (signal.aborted || active.current?.id !== call.id) return;
      if (state.status !== 'ringing' && state.status !== 'ongoing') close(active.current, state);
    } catch (failure) {
      if (!signal.aborted && active.current?.id === call.id && failure.status === 404) close(active.current);
    } finally {
      if (reconnectCheck.current === controller) reconnectCheck.current = null;
    }
  }

  function syncTracks() {
    const { mic, camera, screen } = captures.current;
    peer.current?.tracks(mic?.getAudioTracks()[0], (screen ?? camera)?.getVideoTracks()[0]);
    shareState();
    update({ mic: Boolean(mic?.getAudioTracks()[0]?.enabled), camera, screen });
  }

  async function capture(kind, devices = navigator.mediaDevices) {
    const call = active.current;
    const callCaptures = captures.current;
    const previewCamera = kind === 'camera' && call?.type === 'video' && call.direction === 'outgoing'
      && (call.phase === 'waiting' || call.phase === 'ringing');
    if ((call?.phase !== 'active' && !previewCamera) || callCaptures[kind] || pending.current.has(kind)) return;
    pending.current.add(kind);
    update({ mediaPending: true });
    try {
      const stream = kind === 'screen' ? await devices.getDisplayMedia({ video: true, audio: false })
        : await devices.getUserMedia({ audio: kind === 'mic', video: kind === 'camera' });
      if (captures.current !== callCaptures) { stop(stream); return; }
      callCaptures[kind] = stream;
      stream.getTracks()[0]?.addEventListener('ended', () => {
        if (captures.current[kind] !== stream) return;
        delete captures.current[kind];
        stop(stream);
        syncTracks();
      }, { once: true });
      syncTracks();
    } catch (failure) {
      if (captures.current !== callCaptures || (kind === 'screen' && failure.name === 'NotAllowedError')) return;
      update({ mediaError: kind === 'mic' ? 'Không mở được micrô.' : kind === 'camera'
        ? 'Không mở được camera. Hãy kiểm tra thiết bị và quyền truy cập.' : 'Không thể chia sẻ màn hình. Vui lòng thử lại.' });
    } finally {
      if (captures.current === callCaptures) {
        pending.current.delete(kind);
        update({ mediaPending: pending.current.size > 0 });
      }
    }
  }

  function mediaFailure(id) {
    if (active.current?.id !== id) return;
    finish(null, id, 'failed');
    setError(t('Không kết nối được âm thanh hoặc video.'));
  }

  function handlePeer(type, data) {
    if (!peer.current) { early.current.push([type, data]); return; }
    if (type === 'call.offer' || type === 'call.answer') {
      peer.current.description(type === 'call.offer' ? 'offer' : 'answer', data.sdp).then(() => {
        if (active.current?.id === data.callId && active.current.phase === 'active') syncTracks();
      });
    }
    if (type === 'call.ice_candidate') peer.current.ice(data.candidate);
  }

  function connect(call, acceptedAt) {
    if (active.current?.id !== call.id || active.current.phase === 'finishing' || peer.current) return;
    const { id, direction } = call;
    put({ ...call, phase: 'active', connectedAt: Date.parse(acceptedAt) || Date.now() });
    peer.current = createCallPeer({
      outgoing: direction === 'outgoing',
      signal: (type, data) => { if (active.current?.id === id) signal(type, { callId: id, ...data }); },
      onStreams: (remote) => { if (active.current?.id === id) update({ remote }); },
      onFailure: () => mediaFailure(id),
    });
    syncTracks();
    if (direction === 'outgoing') peer.current.offer();
    for (const event of early.current.splice(0)) handlePeer(...event);
    capture('mic');
    if (call.type === 'video' && direction === 'incoming') capture('camera');
  }

  async function accept() {
    const call = active.current;
    if (!call || call.direction !== 'incoming' || call.phase !== 'ringing' || accepting.current) return;
    accepting.current = call.id;
    try {
      await request('call.accept', { callId: call.id });
      connect(call);
    } catch (failure) {
      if (active.current?.id === call.id) { close(call); setError(failure.message); }
    } finally {
      if (accepting.current === call.id) accepting.current = null;
    }
  }

  function finish(_result, expectedId, reason = 'hangup') {
    const call = active.current;
    if (!call || call.phase === 'finishing' || (expectedId && call.id !== expectedId)) return;
    if (call.id !== 'dialing') {
      const type = call.phase === 'active' ? 'call.end' : call.direction === 'incoming' ? 'call.reject' : 'call.cancel';
      // Keep the ID so the backend's final event can populate history after the popup closes.
      cleanup();
      active.current = { ...call, phase: 'finishing' };
      setCurrent(null);
      finishTimer.current = setTimeout(() => {
        if (active.current?.id === call.id) close(call);
      }, 10000);
      request(type, { callId: call.id, ...(type === 'call.end' && { reason }) }).catch(async (failure) => {
        if (active.current?.id !== call.id) return;
        if (type !== 'call.end' && failure.code === 'INVALID_STATE') {
          try { await request('call.end', { callId: call.id, reason }); return; }
          catch (endError) { failure = endError; }
        }
        if (active.current?.id === call.id) { close(call); setError(failure.message); }
      });
      return;
    }
    close(call);
  }

  function toggle(kind, event) {
    if (active.current?.phase !== 'active') return;
    const stream = captures.current[kind];
    if (stream && kind === 'mic') {
      const [track] = stream.getAudioTracks();
      track.enabled = !track.enabled;
      syncTracks();
    } else if (stream) {
      delete captures.current[kind];
      stop(stream);
      syncTracks();
    } else {
      update({ mediaError: '' });
      capture(kind, event?.currentTarget.ownerDocument.defaultView.navigator.mediaDevices);
    }
  }

  function receive({ type, requestId, data }) {
    const entry = requests.current.get(requestId);
    if (entry && (type === 'ack' || type === 'error')) {
      clearTimeout(entry.timer);
      requests.current.delete(requestId);
      if (type === 'ack') entry.resolve(data);
      else entry.reject(Object.assign(new Error(data.message), { code: data.code }));
      return;
    }
    const call = active.current;
    if (type === 'workspace.connected') { resyncCall(); return; }
    if (type === 'workspace.disconnected') { reconnectCheck.current?.abort(); return; }
    if (type === 'call.incoming' && !call) {
      put({ id: data.callId, conversationId: data.conversationId, person: { ...data.caller, name: data.caller.displayName },
        type: data.callType, direction: 'incoming', createdAt: Date.now(), phase: 'ringing', ringAudioAt: data.ringAudioAt, mic: false });
      return;
    }
    if (!call || data?.callId !== call.id) return;
    if (type === 'call.ended') close(call, data);
    if (type === 'call.ringing' && call.phase === 'waiting') update({ phase: 'ringing', ringAudioAt: data.ringAudioAt });
    if (type === 'call.handled_elsewhere') close(call);
    if (type === 'call.accepted') connect(call, data.acceptedAt);
    if (type === 'call.media_state') update({ peerVideo: data.videoEnabled, peerScreen: data.screenSharing });
    if (['call.offer', 'call.answer', 'call.ice_candidate'].includes(type)) handlePeer(type, data);
  }

  return { current, history, start, accept, finish, toggle, receive, dismiss: () => {}, error, clearError: () => setError('') };
}
