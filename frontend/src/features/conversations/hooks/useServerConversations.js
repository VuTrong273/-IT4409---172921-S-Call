import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { listApi } from '../../../lib/listApi.js';
import { getSession } from '../../../lib/session.js';
import { callDirectionLabel, callResultLabel, formatCallTime } from '../../calls/callModel.js';
import { conversationPreview, countMessageCharacters, groupAvatarError, MESSAGE_CHARACTER_LIMIT, MIN_GROUP_MEMBERS } from '../chatModel.js';
import { translateWorkspace as t } from '../workspaceLanguage.js';
import usePendingMessageDeletions from './usePendingMessageDeletions.js';

function conversationView(item, myId) {
  const group = item.type === 'group';
  const createdAt = item.lastMessageAt || item.createdAt;
  return {
    ...item.peer,
    id: group ? item.id : item.peer.id,
    conversationId: item.id,
    type: item.type,
    name: group ? item.name : item.peer.displayName,
    avatarUrl: item.avatarUrl,
    myRole: item.myRole,
    leaderId: item.myRole === 'admin' ? myId : '',
    memberCount: item.memberCount,
    memberPermissions: item.memberPermissions ?? undefined,
    isLocked: item.isLocked,
    pinned: Boolean(item.pinned),
    archived: Boolean(item.archived),
    muted: Boolean(item.muted),
    mutedUntil: item.mutedUntil ? Date.parse(item.mutedUntil) : null,
    clearedThrough: Number(item.clearedThroughMessageId) || 0,
    unread: Number(item.unreadCount),
    lastMessageId: item.lastMessage ? String(item.lastMessage.id) : null,
    hasLastMessage: Boolean(item.lastMessageAt),
    sortAt: Date.parse(createdAt) || 0,
    time: createdAt ? formatCallTime(createdAt) : '',
    preview: item.lastMessage ? conversationPreview(messageViews(item.lastMessage, myId)[0]) : '',
  };
}

function replyView(reply, myId) {
  return reply && {
    id: String(reply.id), serverId: Number(reply.id), mine: reply.sender?.id === myId, sender: reply.sender?.displayName, senderId: reply.sender?.id,
    recalled: reply.recalled, kind: reply.type === 'text' ? undefined : reply.type, text: reply.content ?? '', name: reply.fileName ?? undefined,
  };
}

function messageViews(message, myId) {
  const { id, sender, createdAt, recalled } = message;
  const reactions = message.reactions ?? [];
  const base = {
    id: String(id), serverId: Number(id), conversationId: message.conversationId, mine: sender?.id === myId, sender: sender?.displayName,
    senderId: sender?.id, senderAvatarUrl: sender?.avatarUrl, createdAt, time: formatCallTime(createdAt), recalled, status: 'sent',
    reactions, reaction: reactions.find(({ userIds }) => userIds.includes(myId))?.emoji ?? null,
    pinnedAt: message.pinnedAt ? Date.parse(message.pinnedAt) : null,
  };
  const parts = messageParts(message, base, myId);
  if (recalled || (message.replyToMessageId == null && !message.forwarded)) return parts;
  // Trả lời / chuyển tiếp chỉ gắn vào phần đầu của tin (tin nhiều tệp được tách thành nhiều dòng)
  parts[0] = {
    ...parts[0], forwarded: Boolean(message.forwarded),
    replyToId: message.replyToMessageId != null ? String(message.replyToMessageId) : undefined,
    reply: replyView(message.replyTo, myId),
  };
  return parts;
}

function messageParts(message, base, myId) {
  const { id, recalled, call, content, attachments } = message;
  if (recalled) return [base];
  if (message.type === 'group_leave') return [{ ...base, kind: 'system', text: t("{#} đã rời nhóm.", content) }];
  if (call) {
    const direction = call.callerId === myId ? 'outgoing' : 'incoming';
    const status = { ended: 'completed', rejected: 'declined', canceled: 'cancelled' }[call.status] ?? call.status;
    return [{
      ...base, kind: 'call', mine: direction === 'outgoing', callType: call.callType, callDirection: direction,
      callResult: status, callDuration: call.durationSeconds,
      text: callDirectionLabel(call.callType, direction) + ' · ' + callResultLabel({ result: status, direction, duration: call.durationSeconds ?? 0 }),
    }];
  }
  if (!attachments?.length) return [{ ...base, text: content ?? '' }];
  const files = attachments.map((file, index) => ({
    ...base, id: index ? `${id}:${file.id}` : base.id, kind: file.kind, url: file.url,
    attachmentId: file.id, name: file.fileName, size: file.sizeBytes,
  }));
  return content ? [...files, { ...base, id: `${id}:text`, text: content }] : files;
}

function mergeHistory(history, messages, myId) {
  const recalled = new Set(history.filter((entry) => entry.recalled).map((entry) => entry.serverId));
  const updates = new Map();
  for (const message of messages) {
    const id = Number(message.id);
    if (!updates.get(id)?.recalled && (message.recalled || !recalled.has(id))) updates.set(id, message);
  }
  return [...history.filter((entry) => !updates.has(entry.serverId)), ...[...updates.values()].flatMap((message) => messageViews(message, myId))]
    .sort((a, b) => a.serverId - b.serverId);
}

/** Cập nhật tin đã có trong lịch sử đang tải (không chèn tin cũ nằm ngoài khoảng đã tải). */
function patchHistory(history, message, myId) {
  return history?.some((entry) => entry.serverId === Number(message.id)) ? mergeHistory(history, [message], myId) : history;
}

/** Danh sách tin ghim (mới ghim trước) sau khi một tin thay đổi. */
function patchPinned(items, message) {
  if (!items) return items;
  const rest = items.filter((item) => Number(item.id) !== Number(message.id));
  if (!message.pinnedAt || message.recalled) return rest;
  return [...rest, message].sort((a, b) => Date.parse(b.pinnedAt) - Date.parse(a.pinnedAt) || b.id - a.id);
}

function uploadBody(file) {
  const body = new FormData();
  body.append('file', file);
  return body;
}

function messageSendError(failure) {
  return failure.code === 'UNSUPPORTED_FILE_TYPE'
    ? t("Định dạng tệp này không được hỗ trợ. Vui lòng chọn tệp khác.")
    : failure.message;
}

export default function useServerConversations(friends, visible, socket, nicknames) {
  const myId = getSession()?.user.id;
  const activeKey = `scall-server-active:${myId}`;
  const [rows, setRows] = useState([]);
  const [activeId, setActiveId] = useState(() => {
    try { return sessionStorage.getItem(activeKey); } catch { return null; }
  });
  const [members, setMembers] = useState({});
  const [historyById, setHistory] = useState({});
  const [drafts, setDrafts] = useState({});
  const [pinnedById, setPinnedById] = useState({});
  const [unlocks, setUnlocks] = useState({});
  const currentUnlocks = useRef(unlocks);
  const [revision, setRevision] = useState(0);
  const [contentRevision, setContentRevision] = useState(0);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [cursors, setCursors] = useState({});
  const [readByPeer, setReadByPeer] = useState({});
  const [groupReads, setGroupReads] = useState({});
  const [unreadWindow, setUnreadWindow] = useState(null);
  const openedThread = useRef(null);
  const displayedThread = useRef(null);
  const connectionEpoch = useRef(0);
  const checkpoints = useRef(new Map());
  const pinRequests = useRef(new Map());
  const pendingReads = useRef({});
  const olderPending = useRef(new Set());
  const selectionVersion = useRef(0);
  const listVersion = useRef(0);
  const sendAttempt = useRef(null);
  const attachmentRequests = useRef(new Map());
  const deletions = usePendingMessageDeletions(myId, commitDeletion);
  const pendingHidden = new Map();
  const pendingCleared = new Map();
  for (const entry of deletions.pending) {
    if (entry.cutoff !== undefined) {
      pendingCleared.set(entry.conversationId, Math.max(pendingCleared.get(entry.conversationId) ?? 0, entry.cutoff));
    } else pendingHidden.set(entry.messageId, true);
  }
  const activeRow = rows.find((row) => row.id === activeId);
  const token = activeRow && unlocks[activeRow.conversationId]?.unlockToken;
  const refresh = () => setRevision((value) => value + 1);
  const refreshHistory = () => setContentRevision((value) => value + 1);
  const invalidateHistoryCheckpoints = () => {
    connectionEpoch.current += 1;
    pinRequests.current.clear();
  };
  const contactById = new Map(friends.map((friend) => [friend.id, friend]));
  function withSenderNickname(message) {
    return {
      ...message, senderNickname: nicknames[message.senderId],
      reply: message.reply && { ...message.reply, senderNickname: nicknames[message.reply.senderId] },
    };
  }
  const hiddenThroughOf = (row) => Math.max(row?.clearedThrough ?? 0, pendingCleared.get(row?.conversationId) ?? 0);
  const isHidden = (hiddenThrough, serverId) => serverId <= hiddenThrough || pendingHidden.has(serverId);
  const people = rows.map((row) => {
    const contact = contactById.get(row.id);
    const muted = row.muted && (row.mutedUntil == null || row.mutedUntil > Date.now());
    const hiddenThrough = hiddenThroughOf(row);
    const preview = row.lastMessageId && isHidden(hiddenThrough, Number(row.lastMessageId))
      ? conversationPreview((historyById[row.id] ?? []).findLast((message) => !isHidden(hiddenThrough, message.serverId)))
      : row.preview;
    return { ...row, muted, preview, nickname: row.type === 'group' ? undefined : contact?.nickname || nicknames[row.id] || undefined,
      isOnline: contact?.isOnline ?? row.isOnline, lastSeenAt: contact?.lastSeenAt ?? row.lastSeenAt,
      members: members[row.conversationId]?.items.map((member) => ({ ...member, nickname: nicknames[member.id] })),
      leaderId: members[row.conversationId]?.leaderId ?? row.leaderId };
  }).sort((a, b) => b.sortAt - a.sortAt);
  const listedPeople = people.filter((row) => {
    const pendingCutoff = pendingCleared.get(row.conversationId);
    const cutoff = hiddenThroughOf(row);
    if (!cutoff) return true;
    if (row.lastMessageId) return Number(row.lastMessageId) > cutoff;
    // Hội thoại khóa PIN chỉ trả thời điểm của tin cuối, dù vẫn có tin sau mốc xóa.
    return !pendingCutoff && row.hasLastMessage;
  });
  const active = people.find((item) => item.id === activeId);
  function historyFor(id) {
    const hiddenThrough = hiddenThroughOf(rows.find((row) => row.id === id));
    return (historyById[id] ?? []).flatMap((message) => {
      if (isHidden(hiddenThrough, message.serverId)) return [];
      const status = message.mine && message.serverId <= (readByPeer[id] ?? 0) ? 'read' : message.status;
      return [{ ...withSenderNickname(message), status }];
    });
  }
  const history = historyFor(activeId);
  const unreadMessageId = unreadWindow?.id === activeId ? history.find((message) => !message.mine
    && message.serverId > unreadWindow.after && message.serverId <= unreadWindow.through)?.id : undefined;
  const draft = drafts[activeId] || '';

  useEffect(() => {
    try { if (activeId) sessionStorage.setItem(activeKey, activeId); else sessionStorage.removeItem(activeKey); }
    catch { /* Storage unavailable. */ }
  }, [activeKey, activeId]);

  useEffect(() => {
    const controller = new AbortController();
    const version = ++listVersion.current;
    listApi('/conversations', controller.signal).then((items) => {
      if (controller.signal.aborted || version !== listVersion.current) return;
      setRows(items.map((item) => conversationView(item, myId)));
      setLoaded(true);
    }).catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [myId, revision]);

  useEffect(() => {
    if (loaded && activeId && !activeRow) setActiveId(null);
  }, [loaded, activeId, activeRow]);

  useEffect(() => {
    if (!visible) return;
    const refreshWhenVisible = () => { if (!document.hidden) refreshHistory(); };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => document.removeEventListener('visibilitychange', refreshWhenVisible);
  }, [visible]);

  function headersFor(id) {
    const entry = currentUnlocks.current[id];
    return entry && Date.parse(entry.expiresAt) > Date.now() ? { 'X-Conversation-Unlock-Token': entry.unlockToken } : undefined;
  }

  function sendPinState(id, unlockToken) {
    const connection = socket.current;
    if (!id || connection?.ws.readyState !== WebSocket.OPEN) return;
    try {
      const requestId = unlockToken
        ? connection.send('conversation.unlock', { conversationId: id, unlockToken })
        : connection.send('conversation.lock', { conversationId: id });
      if (unlockToken) pinRequests.current.set(requestId, { id, unlockToken });
    } catch { /* The next connection restores valid PIN unlocks. */ }
  }

  function resyncSocket() {
    for (const id of Object.keys(currentUnlocks.current)) {
      const token = headersFor(id)?.['X-Conversation-Unlock-Token'];
      if (token) sendPinState(id, token);
    }
    refreshHistory();
    setConnectionRevision((current) => current + 1);
  }

  function receivePinResponse({ type, requestId, data }) {
    const pending = pinRequests.current.get(requestId);
    if (!pending) return;
    pinRequests.current.delete(requestId);
    if (type === 'error' && data?.code === 'CONVERSATION_LOCKED'
      && headersFor(pending.id)?.['X-Conversation-Unlock-Token'] === pending.unlockToken) {
      lock(pending.id);
      refresh();
    }
  }

  function getAttachmentUrl(message, disposition = 'inline') {
    const headers = headersFor(message.conversationId);
    const key = JSON.stringify([message.attachmentId, disposition, headers]);
    const requests = attachmentRequests.current;
    if (!requests.has(key)) {
      const request = api(`/attachments/${message.attachmentId}/url?disposition=${disposition}`, { headers })
        .then(({ url }) => url)
        .finally(() => requests.delete(key));
      requests.set(key, request);
    }
    return requests.get(key);
  }

  function lock(id) {
    if (!id) return;
    if (currentUnlocks.current[id]) {
      const next = { ...currentUnlocks.current };
      delete next[id];
      currentUnlocks.current = next;
      setUnlocks(next);
    }
    sendPinState(id);
    checkpoints.current.delete(id);
    const row = rows.find((item) => item.conversationId === id);
    if (row) setHistory((current) => ({ ...current, [row.id]: [] }));
  }

  useEffect(() => {
    const next = Object.entries(unlocks).sort((a, b) => Date.parse(a[1].expiresAt) - Date.parse(b[1].expiresAt))[0];
    if (!next) return;
    const timer = setTimeout(() => lock(next[0]), Math.max(0, Date.parse(next[1].expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [unlocks, rows]);

  const conversationId = activeRow?.conversationId;
  const groupReadCursors = groupReads[conversationId];
  const locked = Boolean(activeRow?.isLocked && !token);
  useEffect(() => {
    if (!visible || !conversationId) return;
    displayedThread.current = { id: conversationId };
    return () => {
      displayedThread.current = null;
      if (currentUnlocks.current[conversationId]) lock(conversationId);
    };
  }, [visible, conversationId]);
  useEffect(() => {
    if (!visible || !conversationId || locked) {
      openedThread.current = null;
      setUnreadWindow(null);
      return;
    }
    if (openedThread.current?.id !== conversationId) {
      openedThread.current = { id: conversationId, ready: false, receivedThrough: 0, retryDelay: 1000 };
      setUnreadWindow(null);
    }
    const visit = openedThread.current;
    const epoch = connectionEpoch.current;
    const checkpoint = checkpoints.current.get(conversationId);
    const controller = new AbortController();
    const { signal } = controller;
    const headers = token ? { 'X-Conversation-Unlock-Token': token } : undefined;
    const path = `/conversations/${conversationId}/messages`;
    let retry;
    let catchingUp = checkpoint && checkpoint.epoch !== epoch;
    setHistoryError('');
    api(path, { signal, headers }).then(async (result) => {
      if (signal.aborted || epoch !== connectionEpoch.current) return;
      const messages = [...result.items];
      let nextBefore = result.nextBefore ?? null;
      const through = Number(result.items[0]?.id) || 0;
      let fetchedThrough = through;
      if (checkpoint && checkpoint.through < through
        && (checkpoint.epoch !== epoch || Number(nextBefore) > checkpoint.through)) {
        catchingUp = true;
        // A live frame can arrive while these pages are loading. Only advance the checkpoint
        // after the server has filled the entire interval up to the initial latest message.
        let after = checkpoint.through;
        while (after < through) {
          const page = await api(`${path}?after=${after}&limit=50`, { signal, headers });
          if (signal.aborted || epoch !== connectionEpoch.current) return;
          messages.push(...page.items);
          const newest = Number(page.items[0]?.id) || 0;
          fetchedThrough = Math.max(fetchedThrough, newest);
          if (!page.hasMore || newest <= after) break;
          after = newest;
        }
      }
      if (!visit.ready) {
        const after = Number(result.lastReadMessageId) || 0;
        while (through > after && nextBefore && Number(nextBefore) > after) {
          const page = await api(`${path}?before=${nextBefore}&limit=50`, { signal, headers });
          if (signal.aborted || epoch !== connectionEpoch.current) return;
          messages.push(...page.items);
          nextBefore = page.nextBefore ?? null;
        }
        setUnreadWindow({ id: activeId, after, through });
        visit.ready = true;
      }
      const previousCheckpoint = checkpoints.current.get(conversationId);
      checkpoints.current.set(conversationId, { epoch, through: Math.max(fetchedThrough, previousCheckpoint?.through ?? 0) });
      visit.retryDelay = 1000;
      setHistory((current) => ({ ...current, [activeId]: mergeHistory(current[activeId] ?? [], messages, myId) }));
      setCursors((current) => {
        const previous = current[activeId];
        if (previous === null || (previous !== undefined && nextBefore !== null && Number(previous) <= Number(nextBefore))) return current;
        return { ...current, [activeId]: nextBefore };
      });
      if (!document.hidden) markRead(conversationId, Math.max(fetchedThrough, visit.receivedThrough), headers);
    }).catch((failure) => {
      if (signal.aborted || epoch !== connectionEpoch.current) return;
      if (failure.code === 'CONVERSATION_LOCKED') { lock(conversationId); refresh(); }
      else if (catchingUp && navigator.onLine && (!failure.status || failure.status >= 500 || failure.status === 429)) {
        retry = setTimeout(refreshHistory, visit.retryDelay);
        visit.retryDelay = Math.min(15000, visit.retryDelay * 2);
      } else setHistoryError(failure.message);
    });
    return () => { controller.abort(); clearTimeout(retry); };
  }, [visible, activeId, conversationId, locked, token, myId, contentRevision]);

  useEffect(() => {
    if (!visible || !conversationId || locked) return;
    const controller = new AbortController();
    const headers = token ? { 'X-Conversation-Unlock-Token': token } : undefined;
    api(`/conversations/${conversationId}/pinned-messages`, { signal: controller.signal, headers })
      .then(({ items }) => { if (!controller.signal.aborted) setPinnedById((current) => ({ ...current, [conversationId]: items })); })
      .catch(() => { /* Danh sách ghim tải lại cùng lịch sử. */ });
    return () => controller.abort();
  }, [visible, conversationId, locked, token, contentRevision]);

  async function markRead(id, latest, headers) {
    if (!latest || latest <= (pendingReads.current[id] ?? 0)) return;
    pendingReads.current[id] = latest;
    try {
      await api(`/conversations/${id}/read`, { method: 'POST', headers, body: { lastReadMessageId: latest } });
      setRows((current) => current.map((row) => row.conversationId === id ? { ...row, unread: 0 } : row));
    } catch {
      if (pendingReads.current[id] === latest) delete pendingReads.current[id];
    }
  }

  async function loadOlder() {
    const cursor = cursors[activeId];
    if (!cursor || locked || olderPending.current.has(activeId)) return;
    olderPending.current.add(activeId);
    try {
      const result = await api(`/conversations/${conversationId}/messages?before=${cursor}`, { headers: headersFor(conversationId) });
      setHistory((current) => ({ ...current, [activeId]: mergeHistory(current[activeId] ?? [], result.items, myId) }));
      setCursors((current) => ({ ...current, [activeId]: result.nextBefore ?? null }));
    } catch (failure) { setHistoryError(failure.message); }
    finally { olderPending.current.delete(activeId); }
  }

  async function loadMembers(group, signal) {
    if (!group?.conversationId) return;
    try {
      const { items } = await api(`/conversations/${group.conversationId}/members`, { signal });
      if (signal?.aborted) return;
      if (group.type !== 'group') {
        const readId = Number(items.find(({ user }) => user.id !== myId)?.lastReadMessageId) || 0;
        setReadByPeer((current) => ({ ...current, [group.id]: Math.max(current[group.id] ?? 0, readId) }));
        return;
      }
      setMembers((current) => ({ ...current, [group.conversationId]: {
        items: items.filter(({ user }) => user.id !== myId).map(({ user, joinedAt }) => ({ ...user, name: user.displayName, joinedAt })),
        leaderId: items.find((member) => member.role === 'admin')?.user.id,
      } }));
      setGroupReads((current) => {
        const previous = current[group.conversationId] ?? {};
        const cursors = Object.fromEntries(items.map(({ user, lastReadMessageId }) =>
          [user.id, Math.max(previous[user.id] ?? 0, Number(lastReadMessageId) || 0)]));
        return { ...current, [group.conversationId]: cursors };
      });
    } catch (failure) { if (!signal?.aborted) setError(failure.message); }
  }

  const groupId = activeRow?.type === 'group' ? conversationId : null;
  useEffect(() => {
    if (!groupId) return;
    const controller = new AbortController();
    loadMembers({ type: 'group', conversationId: groupId }, controller.signal);
    return () => controller.abort();
  }, [groupId, revision]);

  useEffect(() => {
    if (!conversationId || groupId || locked) return;
    const controller = new AbortController();
    loadMembers({ id: activeId, type: 'direct', conversationId }, controller.signal);
    return () => controller.abort();
  }, [activeId, conversationId, groupId, locked, connectionRevision]);

  async function searchHistory(query, signal, before) {
    if (!conversationId || locked || !query.trim()) return { items: [], nextBefore: null };
    const params = new URLSearchParams({ q: query.trim(), limit: 50 });
    if (before != null) params.set('before', before);
    const { items, hasMore, nextBefore } = await api(`/conversations/${conversationId}/messages/search?${params}`,
      { signal, headers: headersFor(conversationId) });
    const hiddenThrough = hiddenThroughOf(activeRow);
    const visible = items.flatMap((message) => messageViews(message, myId))
      .filter((message) => !isHidden(hiddenThrough, message.serverId))
      .map(withSenderNickname);
    return { items: visible, nextBefore: hasMore && nextBefore !== before ? nextBefore : null };
  }

  /** Tìm tin nhắn / tệp trong mọi hội thoại (trừ hội thoại đã khóa PIN). `kind`: text | file | undefined. */
  async function searchMessages(query, signal, kind, before) {
    const params = new URLSearchParams({ q: query.trim(), limit: 50 });
    if (kind) params.set('kind', kind);
    if (before != null) params.set('before', before);
    const { items, hasMore, nextBefore } = await api(`/messages/search?${params}`, { signal });
    const keyword = query.trim().toLocaleLowerCase();
    const matches = items.flatMap((message) => {
      const row = rows.find((item) => item.conversationId === message.conversationId);
      if (!row || isHidden(hiddenThroughOf(row), Number(message.id))) return [];
      return messageViews(message, myId).filter((view) => view.kind === 'image' || view.kind === 'file'
        ? kind !== 'text' && view.name?.toLocaleLowerCase().includes(keyword)
        : kind !== 'file' && view.text?.toLocaleLowerCase().includes(keyword))
        .map((view) => ({ conversationId: row.id, message: view }));
    });
    return { items: matches, nextBefore: hasMore && nextBefore !== before ? nextBefore : null };
  }

  async function revealMessage(message) {
    if (history.some((item) => item.id === message.id)) return;
    const version = selectionVersion.current;
    let cursor = cursors[activeId];
    const received = [];
    try {
      while (cursor && version === selectionVersion.current) {
        const result = await api(`/conversations/${conversationId}/messages?before=${cursor}&limit=50`,
          { headers: headersFor(conversationId) });
        received.push(...result.items);
        cursor = result.nextBefore;
        if (result.items.some((item) => Number(item.id) <= message.serverId)) break;
      }
      if (received.length && version === selectionVersion.current) {
        setHistory((current) => ({ ...current, [activeId]: mergeHistory(current[activeId] ?? [], received, myId) }));
        setCursors((current) => ({ ...current, [activeId]: cursor }));
      }
    } catch (failure) { setError(failure.message); }
  }

  function putRow(item) {
    const next = conversationView(item, myId);
    listVersion.current += 1;
    setRows((current) => [next, ...current.filter((row) => row.conversationId !== next.conversationId)]);
    refresh();
    return next;
  }

  async function searchConversations(query, signal, type) {
    const params = new URLSearchParams({ q: query });
    if (type) params.set('type', type);
    const items = await listApi(`/conversations?${params}`, signal);
    return items.map((item) => conversationView(item, myId));
  }

  async function ensureConversation(person) {
    const existing = rows.find((row) => row.conversationId === person.conversationId);
    if (existing) return existing;
    return putRow(await api(`/conversations/${person.conversationId}`));
  }

  async function openDirect(person) {
    const existing = rows.find((row) => row.id === person.id);
    if (existing) return existing;
    const item = await api('/conversations', { method: 'POST', body: { type: 'direct', userId: person.id } });
    return putRow(item);
  }

  async function selectConversation(person) {
    const version = ++selectionVersion.current;
    try {
      const row = await (person.conversationId ? ensureConversation(person) : openDirect(person));
      if (version !== selectionVersion.current) return false;
      setActiveId(row.id);
      return true;
    } catch (failure) {
      if (version === selectionVersion.current) setError(failure.message);
      return false;
    }
  }

  function setDraft(value) {
    if (activeId) setDrafts((current) => ({ ...current, [activeId]: typeof value === 'function' ? value(current[activeId] ?? '') : value }));
  }

  /** PATCH /conversations/{id}/preferences: ghim, lưu trữ, tắt thông báo (cài đặt riêng của tôi). */
  async function savePreferences(row, change) {
    const body = {};
    for (const key of ['pinned', 'archived', 'muted']) if (key in change) body[key] = Boolean(change[key]);
    if (body.muted && change.mutedUntil != null) body.mutedUntil = new Date(change.mutedUntil).toISOString();
    if (!Object.keys(body).length) return;
    setRows((current) => current.map((item) => item.conversationId === row.conversationId
      ? { ...item, ...body, ...('muted' in body && { mutedUntil: body.muted ? change.mutedUntil ?? null : null }) } : item));
    try {
      putRow(await api(`/conversations/${row.conversationId}/preferences`, { method: 'PATCH', body }));
    } catch (failure) {
      refresh();
      throw failure;
    }
  }

  async function updateConversation(change, id = activeId) {
    const row = rows.find((item) => item.id === id);
    if (!row) return false;
    const { name, members: nextMembers, memberPermissions, ...local } = change;
    delete local.nickname; // biệt danh do danh sách bạn bè lưu (PUT /users/{id}/nickname)
    const path = `/conversations/${row.conversationId}`;
    try {
      if (row.type === 'group' && (name !== undefined || memberPermissions)) {
        putRow(await api(path, { method: 'PATCH', body: { ...(name !== undefined && { name }), ...(memberPermissions && { memberPermissions }) } }));
      }
      if (nextMembers) {
        const previous = members[row.conversationId]?.items ?? [];
        const added = nextMembers.filter((member) => !previous.some((item) => item.id === member.id)).map((member) => member.id);
        const removed = previous.filter((member) => !nextMembers.some((item) => item.id === member.id));
        if (added.length) await api(path + '/members', { method: 'POST', body: { userIds: added } });
        await Promise.all(removed.map((member) => api(path + '/members/' + member.id, { method: 'DELETE' })));
        await loadMembers(row);
        refresh();
      }
      if (Object.keys(local).length) await savePreferences(row, local);
      return true;
    } catch (failure) { setError(failure.message); return false; }
  }

  async function updateGroupAvatar(file, id = activeId) {
    const invalid = groupAvatarError(file);
    if (invalid) return invalid;
    const row = rows.find((item) => item.id === id);
    try {
      putRow(await api(`/conversations/${row.conversationId}/avatar`, { method: 'PUT', body: uploadBody(file) }));
      return '';
    } catch (failure) { return failure.message; }
  }

  async function createGroup(name, contacts, avatar) {
    const memberIds = [...new Set(contacts.map((contact) => contact.id))];
    if (memberIds.length < MIN_GROUP_MEMBERS) return;
    const groupName = name.trim() || Array.from(contacts.map((contact) => contact.name).join(', ')).slice(0, 100).join('') || t("Nhóm trò chuyện");
    try {
      const item = await api('/conversations', { method: 'POST', body: { type: 'group', name: groupName, memberIds } });
      const group = putRow(item);
      if (avatar) {
        const failure = await api(`/conversations/${item.id}/avatar`, { method: 'PUT', body: uploadBody(avatar) })
          .then((updated) => { putRow(updated); }, (error) => error.message);
        if (failure) setError(failure);
      }
      setActiveId(group.id);
      return group;
    } catch (failure) { setError(failure.message); }
  }

  async function leaveGroup() {
    if (!active || active.type !== 'group') return false;
    try {
      await api(`/conversations/${conversationId}/members/${myId}`, { method: 'DELETE' });
      setRows((current) => current.filter((row) => row.conversationId !== conversationId));
      setActiveId((id) => id === active.id ? null : id);
      refresh();
      return true;
    } catch (failure) { setError(failure.message); return false; }
  }

  async function postMessage(row, files, text, extra, attempt = { id: crypto.randomUUID(), uploads: [] }) {
    if (files.length > 10) throw new Error(t("Mỗi tin nhắn chỉ gửi tối đa 10 tệp."));
    const path = `/conversations/${row.conversationId}`;
    const headers = headersFor(row.conversationId);
    const uploads = await Promise.all(files.map((file, index) => {
      attempt.uploads[index] ??= api(path + '/attachments', { method: 'POST', body: uploadBody(file), headers })
        .catch((failure) => {
          delete attempt.uploads[index];
          throw failure;
        });
      return attempt.uploads[index];
    }));
    const type = uploads.length ? (uploads.every((file) => file.kind === 'image') ? 'image' : 'file') : 'text';
    const message = await api(path + '/messages', {
      method: 'POST', headers,
      body: { clientMessageId: attempt.id, type, content: text || undefined, attachmentIds: uploads.map((file) => file.id), ...extra },
    });
    setHistory((current) => ({ ...current, [row.id]: mergeHistory(current[row.id] ?? [], [message], myId) }));
    // Server tự bỏ lưu trữ hội thoại của người gửi
    setRows((current) => current.map((item) => item.conversationId === row.conversationId ? { ...item, archived: false } : item));
    refresh();
    return true;
  }

  async function sendMessage(files = [], replyToId) {
    const text = draft.trim();
    if (!active || (!text && !files.length) || countMessageCharacters(text) > MESSAGE_CHARACTER_LIMIT) return false;
    let attempt = sendAttempt.current;
    if (attempt?.conversationId !== active.conversationId || attempt.text !== text || attempt.replyToId !== replyToId ||
      attempt.files.length !== files.length || files.some((file, index) => file !== attempt.files[index])) {
      attempt = { id: crypto.randomUUID(), uploads: [], conversationId: active.conversationId, text, replyToId, files };
      sendAttempt.current = attempt;
    }
    try {
      const replyToMessageId = replyToId ? history.find((message) => message.id === replyToId)?.serverId : undefined;
      await postMessage(active, files, text, replyToMessageId ? { replyToMessageId } : undefined, attempt);
      if (sendAttempt.current === attempt) sendAttempt.current = null;
      setDrafts((current) => current[active.id] === draft ? { ...current, [active.id]: '' } : current);
      return true;
    } catch (failure) {
      setError(messageSendError(failure));
      if (failure.code === 'UNSUPPORTED_FILE_TYPE') throw failure;
      return false;
    }
  }

  async function forwardMessage(id, person, sourceId = activeId, link) {
    const message = historyFor(sourceId).find((entry) => entry.id === id);
    if (!message || message.recalled || message.kind === 'call') return false;
    try {
      const files = [];
      if (!link && message.attachmentId) {
        const url = await getAttachmentUrl(message);
        const response = await fetch(url);
        if (!response.ok) throw new Error(t("Không tải được tệp."));
        const blob = await response.blob();
        files.push(new File([blob], message.name, { type: blob.type }));
      }
      return await postMessage(await openDirect(person), files, link || message.text || '', { forwarded: true });
    } catch (failure) { setError(messageSendError(failure)); return false; }
  }

  async function recallMessage(id, rowId = activeId) {
    const row = rows.find((item) => item.id === rowId);
    const entry = historyFor(rowId).find((message) => message.id === id);
    if (!row || !entry?.mine || entry.recalled || entry.kind === 'call') return;
    try {
      const message = await api(`/messages/${entry.serverId}/recall`, { method: 'POST', headers: headersFor(row.conversationId) });
      setHistory((current) => ({ ...current, [rowId]: mergeHistory(current[rowId] ?? [], [message], myId) }));
      setPinnedById((current) => current[row.conversationId]
        ? { ...current, [row.conversationId]: patchPinned(current[row.conversationId], message) } : current);
      refresh();
    } catch (failure) { setError(failure.message); }
  }

  async function submitPin(action, id, credentials) {
    const row = rows.find((item) => item.id === id);
    if (!row) return;
    const path = `/conversations/${row.conversationId}/pin`;
    if (action === 'unlock') {
      const thread = displayedThread.current;
      const result = await api(path + '/verify', { method: 'POST', body: credentials });
      if (thread?.id !== row.conversationId || displayedThread.current !== thread) return;
      const next = { ...currentUnlocks.current, [row.conversationId]: result };
      currentUnlocks.current = next;
      setUnlocks(next);
      sendPinState(row.conversationId, result.unlockToken);
    } else {
      const enable = action === 'set' || action === 'change';
      await api(enable ? path : path + '/disable', { method: enable ? 'PUT' : 'POST', body: credentials });
      lock(row.conversationId);
      setRows((current) => current.map((item) => item.id === id ? { ...item, isLocked: enable, preview: enable ? '' : item.preview } : item));
      refresh();
    }
  }

  const pinnedMessages = (pinnedById[conversationId] ?? [])
    .map((message) => messageViews(message, myId)[0])
    .filter((message) => !isHidden(hiddenThroughOf(activeRow), message.serverId))
    .map(withSenderNickname);

  /** Áp dụng tin vừa đổi (cảm xúc, ghim, thu hồi) vào lịch sử đang tải và danh sách ghim. */
  function applyMessage(message) {
    const row = rows.find((item) => item.conversationId === message.conversationId);
    if (!row) return;
    setHistory((current) => current[row.id] ? { ...current, [row.id]: patchHistory(current[row.id], message, myId) } : current);
    setPinnedById((current) => current[row.conversationId] ? { ...current, [row.conversationId]: patchPinned(current[row.conversationId], message) } : current);
  }

  async function changeMessage(id, request) {
    const entry = history.find((message) => message.id === id) ?? pinnedMessages.find((message) => message.id === id);
    if (!entry || entry.recalled || !activeRow) return;
    try {
      applyMessage(await api(`/messages/${entry.serverId}/${request.path}`, { ...request.options(entry), headers: headersFor(activeRow.conversationId) }));
    } catch (failure) { setError(failure.message); }
  }

  function deleteLocal(id, rowId = activeId) {
    const target = historyFor(rowId).find((message) => message.id === id);
    if (!target) return false;
    deletions.enqueue({ conversationId: target.conversationId, messageId: target.serverId });
    return true;
  }

  function clearHistory() {
    if (!active || !history.length) return false;
    const cutoff = history.reduce((last, message) => Math.max(last, message.serverId), 0);
    deletions.enqueue({ conversationId: active.conversationId, cutoff });
    return true;
  }

  async function commitDeletion({ conversationId: id, cutoff, messageId }) {
    const row = rows.find((item) => item.conversationId === id);
    const headers = headersFor(id);
    if (!loaded || (row?.isLocked && !headers)) return false;
    try {
      if (cutoff !== undefined) {
        const result = await api(`/conversations/${id}/clear-history`, { method: 'POST', headers, body: { throughMessageId: cutoff } });
        const clearedThrough = Number(result.clearedThroughMessageId);
        setRows((current) => current.map((item) => item.conversationId === id && item.clearedThrough < clearedThrough
          ? { ...item, clearedThrough, hasLastMessage: Number(item.lastMessageId) > clearedThrough } : item));
        refresh();
      } else {
        await api(`/messages/${messageId}`, { method: 'DELETE', headers });
        receiveHidden({ conversationId: id, messageId });
      }
      return true;
    } catch (failure) {
      if (failure instanceof TypeError || [401, 423, 429].includes(failure.status) || failure.status >= 500) return false;
      setError(failure.message);
      return true;
    }
  }

  function receiveRead({ conversationId: readId, userId, lastReadMessageId }) {
    const row = rows.find((item) => item.conversationId === readId);
    if (userId === myId) {
      setRows((current) => current.map((item) => item.conversationId === readId ? { ...item, unread: 0 } : item));
    } else if (row?.type === 'direct') {
      setReadByPeer((current) => ({ ...current, [row.id]: Math.max(current[row.id] ?? 0, Number(lastReadMessageId)) }));
    } else if (row?.type === 'group') {
      setGroupReads((current) => {
        const cursors = current[readId] ?? {};
        const next = Number(lastReadMessageId);
        if (next <= (cursors[userId] ?? 0)) return current;
        return { ...current, [readId]: { ...cursors, [userId]: next } };
      });
    }
  }

  function receiveMessage({ message, locked: redacted }) {
    const id = message.conversationId;
    const row = rows.find((item) => item.conversationId === id);
    const headers = headersFor(id);
    if (!row || redacted || (row.isLocked && !headers)) {
      refresh();
      if (visible && id === conversationId && token) refreshHistory();
      return;
    }
    const mine = (message.sender?.id ?? message.call?.callerId) === myId;
    const viewing = visible && activeId === row.id && !document.hidden;
    const lastMessageId = String(message.id);
    const checkpoint = checkpoints.current.get(id);
    const connectedHistory = checkpoint?.epoch === connectionEpoch.current;
    if (connectedHistory) checkpoint.through = Math.max(checkpoint.through, Number(lastMessageId));
    const latest = messageViews(message, myId).at(-1);
    setRows((current) => current.map((item) => item.conversationId !== id || Number(item.lastMessageId) >= Number(lastMessageId)
      ? item : {
        ...item, lastMessageId, hasLastMessage: true, preview: conversationPreview(latest), time: latest.time, sortAt: Date.parse(message.createdAt),
        unread: item.unread + (mine || viewing ? 0 : 1),
      }));
    setHistory((current) => {
      if (!viewing && !current[row.id]) return current;
      return { ...current, [row.id]: mergeHistory(current[row.id] ?? [], [message], myId) };
    });
    if (viewing && !mine) {
      const visit = openedThread.current;
      if (visit?.id === id && visit.ready && connectedHistory) markRead(id, Number(lastMessageId), headers);
      else if (visit?.id === id) visit.receivedThrough = Math.max(visit.receivedThrough, Number(lastMessageId));
    }
  }

  /** message.updated: cảm xúc / ghim thay đổi. */
  function receiveUpdate({ message, locked: redacted }) {
    if (!redacted) applyMessage(message);
  }

  /** message.hidden: tôi đã xóa tin này ở tab / thiết bị khác. */
  function receiveHidden({ conversationId: hiddenId, messageId }) {
    const row = rows.find((item) => item.conversationId === hiddenId);
    if (!row) return;
    const serverId = Number(messageId);
    setHistory((current) => ({ ...current, [row.id]: (current[row.id] ?? []).filter((message) => message.serverId !== serverId) }));
    setPinnedById((current) => current[hiddenId]
      ? { ...current, [hiddenId]: current[hiddenId].filter((message) => Number(message.id) !== serverId) } : current);
    if (String(serverId) === row.lastMessageId) refresh();
  }

  function receiveRecall({ conversationId: recalledId, messageId }) {
    const row = rows.find((item) => item.conversationId === recalledId);
    if (!row) return;
    setPinnedById((current) => current[recalledId]
      ? { ...current, [recalledId]: current[recalledId].filter((message) => Number(message.id) !== Number(messageId)) } : current);
    setHistory((current) => ({
      ...current,
      [row.id]: (current[row.id] ?? []).flatMap((message) => {
        if (message.serverId !== Number(messageId)) return [message];
        if (message.id !== String(messageId)) return [];
        const { id, serverId, mine, sender, senderId, senderAvatarUrl, createdAt, time } = message;
        return [{ id, serverId, mine, sender, senderId, senderAvatarUrl, createdAt, time, recalled: true }];
      }),
    }));
  }

  return {
    people, listedPeople, active, history, historyFor, draft, loading, historyError, unreadMessageId, groupReadCursors,
    error, searchRevision: revision, clearError: () => setError(''),
    selectConversation, setDraft, updateConversation, loadMembers, createGroup, leaveGroup, updateGroupAvatar, openDirect, searchConversations, ensureConversation,
    sendMessage, forwardMessage, recallMessage, refresh, resyncSocket, invalidateHistoryCheckpoints,
    submitPin, receivePinResponse, receiveRead, receiveMessage, receiveRecall, receiveUpdate, receiveHidden,
    searchHistory, searchMessages, revealMessage, getAttachmentUrl, pinnedMessages,
    lock: (id) => lock(rows.find((item) => item.id === id)?.conversationId),
    hasUnlock: (id) => Boolean(headersFor(rows.find((item) => item.id === id)?.conversationId)),
    unlockToken: (id) => headersFor(id)?.['X-Conversation-Unlock-Token'],
    canLoadOlder: Boolean(cursors[activeId]), loadOlder,
    reactToMessage: (id, emoji) => changeMessage(id, {
      path: 'reaction', options: (entry) => entry.reaction === emoji ? { method: 'DELETE' } : { method: 'PUT', body: { emoji } },
    }),
    pinMessage: (id) => changeMessage(id, { path: 'pin', options: (entry) => ({ method: entry.pinnedAt ? 'DELETE' : 'PUT' }) }),
    deleteMessage: deleteLocal, clearHistory, undoDeletion: deletions.undo, deletionNotices: deletions.undoable,
  };
}
