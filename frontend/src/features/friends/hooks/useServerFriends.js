import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { listApi } from '../../../lib/listApi.js';

const empty = { friends: [], incoming: [], outgoing: [], blocked: [] };

function requestContact(request, direction) {
  const incoming = direction === 'incoming';
  return {
    ...(incoming ? request.sender : request.receiver),
    friendRequestId: request.id,
    relationship: incoming ? 'request_received' : 'request_sent',
  };
}

export default function useServerFriends(enabled) {
  const [lists, setLists] = useState(empty);
  const [known, setKnown] = useState({});
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(enabled);
  // Biệt danh tôi đặt cho người khác (chỉ tôi thấy): userId -> nickname
  const [nicknames, setNicknames] = useState({});
  const pending = useRef(new Set());
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      ...['/friends', '/friend-requests?direction=incoming', '/friend-requests?direction=outgoing', '/blocks'].map((path) => listApi(path, signal)),
      api('/users/me/nicknames', { signal }),
    ])
      .then(([friends, incoming, outgoing, blocked, saved]) => {
        if (signal.aborted) return;
        setNicknames(Object.fromEntries(saved.items.map(({ userId, nickname }) => [userId, nickname])));
        setLists({
          friends: friends.map((user) => ({ ...user, relationship: 'friend' })),
          incoming: incoming.map((request) => requestContact(request, 'incoming')),
          outgoing: outgoing.map((request) => requestContact(request, 'outgoing')),
          blocked: blocked.map(({ user }) => ({ ...user, relationship: 'blocked' })),
        });
      })
      .catch((failure) => { if (!signal.aborted) setError(failure.message); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [enabled, revision]);

  useEffect(() => {
    if (!enabled) return;
    const revalidate = () => { if (!document.hidden) setRevision((value) => value + 1); };
    document.addEventListener('visibilitychange', revalidate);
    return () => document.removeEventListener('visibilitychange', revalidate);
  }, [enabled]);

  function receiveNickname({ userId, nickname }) {
    setNicknames((current) => {
      const next = { ...current };
      if (nickname) next[userId] = nickname;
      else delete next[userId];
      return next;
    });
  }

  /** Chuỗi rỗng: xóa biệt danh. Lỗi thì khôi phục giá trị cũ. */
  async function setNickname(id, nickname) {
    const value = nickname?.trim() ?? '';
    const previous = nicknames[id];
    receiveNickname({ userId: id, nickname: value });
    try {
      await api(`/users/${id}/nickname`, value ? { method: 'PUT', body: { nickname: value } } : { method: 'DELETE' });
      return true;
    } catch (failure) {
      receiveNickname({ userId: id, nickname: previous });
      setError(failure.message);
      return false;
    }
  }

  const withNickname = (user) => user && { ...user, nickname: nicknames[user.id] || '' };
  const directory = new Map(Object.values(lists).flat().map((user) => [user.id, user]));
  const getUser = (id) => {
    const contact = directory.get(id);
    if (contact) return withNickname({ ...known[id], ...contact });
    if (known[id]) return withNickname({ ...known[id], relationship: 'none', friendRequestId: undefined });
  };
  function remember(users) {
    setKnown((current) => ({ ...current, ...Object.fromEntries(users.map((user) => [user.id, user])) }));
  }

  function revalidateRelationships(users) {
    if (users.some((user) => !pending.current.has(user.id)
      && (directory.get(user.id)?.relationship ?? 'none') !== user.relationship)) refresh();
  }

  async function searchUsers(query, signal) {
    const keyword = query.trim().replace(/^@/, '');
    if (keyword.length < 3 || keyword.length > 100) return [];
    const { items } = await api(`/users/search?q=${encodeURIComponent(keyword)}`, { signal });
    if (!signal?.aborted) {
      remember(items);
      revalidateRelationships(items);
    }
    return items.map(withNickname);
  }

  async function searchFriends(query, signal) {
    const items = await listApi(`/friends?${new URLSearchParams({ q: query })}`, signal);
    return items.map((user) => withNickname({ ...user, relationship: 'friend' }));
  }

  async function loadUsers(ids, signal) {
    const missing = ids.filter((id) => !getUser(id));
    const users = await Promise.allSettled(missing.map((id) => api(`/users/${id}`, { signal })));
    if (!signal?.aborted) remember(users.flatMap((item) => item.status === 'fulfilled' ? [item.value] : []));
  }

  async function loadProfile(id, signal) {
    try {
      const user = await api(`/users/${id}`, { signal });
      if (signal?.aborted) return;
      remember([user]);
      revalidateRelationships([user]);
      return user;
    } catch (failure) {
      if (!signal?.aborted && failure.status !== 404) setError(failure.message);
    }
  }

  async function mutate(id, path, method, body, relationship, person) {
    if (!path || pending.current.has(id)) return false;
    pending.current.add(id);
    try {
      const response = await api(path, { method, body });
      const user = { ...(person ?? getUser(id)), id, relationship };
      if (relationship === 'request_sent') user.friendRequestId = response.id;
      else delete user.friendRequestId;
      if (relationship === 'friend') Object.assign(user, response.friend, { conversationId: response.conversationId });
      remember([user]);
      const key = { friend: 'friends', request_sent: 'outgoing', blocked: 'blocked' }[relationship];
      setLists((current) => Object.fromEntries(Object.entries(current).map(([list, users]) => [
        list, [...users.filter((item) => item.id !== id), ...(list === key ? [user] : [])],
      ])));
      refresh();
      return true;
    } catch (failure) {
      if (failure.status === 409 || failure.status === 404) refresh();
      setError(failure.message);
      return false;
    } finally {
      pending.current.delete(id);
    }
  }

  function respond(id, action) {
    const requestId = getUser(id)?.friendRequestId;
    if (!requestId) return false;
    const path = `/friend-requests/${requestId}`;
    if (action === 'cancel') return mutate(id, path, 'DELETE', undefined, 'none');
    return mutate(id, `${path}/${action}`, 'POST', undefined, action === 'accept' ? 'friend' : 'none');
  }

  function receivePresence({ userId, isOnline, lastSeenAt }) {
    setLists((current) => ({ ...current, friends: current.friends.map((user) => user.id === userId
      ? { ...user, isOnline, lastSeenAt: lastSeenAt ?? user.lastSeenAt } : user) }));
  }

  return {
    ...Object.fromEntries(Object.entries(lists).map(([key, users]) => [key, users.map(withNickname)])),
    remote: true, loading, error, searchRevision: revision, clearError: () => setError(''), refresh, receivePresence, searchUsers, searchFriends, getUser, loadUsers, loadProfile,
    nicknames, setNickname, receiveNickname,
    isBlocked: (id) => directory.get(id)?.relationship === 'blocked',
    sendRequest: (person) => mutate(person.id, '/friend-requests', 'POST', { receiverId: person.id }, 'request_sent',
      { ...person, displayName: person.displayName || person.name }),
    acceptRequest: (id) => respond(id, 'accept'),
    rejectRequest: (id) => respond(id, 'reject'),
    cancelRequest: (id) => respond(id, 'cancel'),
    removeFriend: (id) => mutate(id, `/friends/${id}`, 'DELETE', undefined, 'none'),
    blockUser: (person) => mutate(person.id, `/blocks/${person.id}`, 'PUT', undefined, 'blocked',
      { ...person, displayName: person.displayName || person.name }),
    unblockUser: (id) => mutate(id, `/blocks/${id}`, 'DELETE', undefined, 'none'),
  };
}
