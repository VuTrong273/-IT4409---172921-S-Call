import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getSession } from '../../../lib/session.js';
import { isDemoSession } from '../../auth/demoAccount.js';
import { canUseGroupPermission, conversationPreview, countMessageCharacters, createDemoChat, groupAvatarError, isGroupLeader, MESSAGE_CHARACTER_LIMIT, MIN_GROUP_MEMBERS, nextGroupLeader, sharedMessageLinks, sortConversationsByLatestMessage } from '../chatModel.js';
import { callMessageEntry } from '../../calls/callModel.js';
import useServerConversations from './useServerConversations.js';

let sequence = 0;

function restoreChat(friends, storageKey) {
  const initial = isDemoSession(getSession()) ? createDemoChat() : { people: [], messages: {} };
  let savedId;
  try { if (storageKey) savedId = sessionStorage.getItem(storageKey); } catch { /* Storage unavailable. */ }
  const active = initial.people.find((person) => person.id === savedId);
  if (active) {
    active.unread = 0;
    return { ...initial, activeId: active.id };
  }
  const friend = friends.find((person) => person.id === savedId);
  if (!friend) return initial;
  return { ...initial, activeId: friend.id, people: [...initial.people, { ...friend, preview: '', time: '', unread: 0 }] };
}

export default function useConversations(friends, visible, socket, nicknames) {
  const demo = isDemoSession(getSession());
  const local = useDemoConversations(friends, demo);
  const remote = useServerConversations(!demo, friends, visible, socket, nicknames);
  return demo ? local : remote;
}

function useDemoConversations(friends, enabled) {
  const userId = getSession()?.user?.id;
  const storageKey = enabled && userId ? 's-call-active-chat:' + userId : null;
  const [initial] = useState(() => restoreChat(friends, storageKey));
  const [people, setPeople] = useState(initial.people);
  const [activeId, setActiveId] = useState(initial.activeId ?? null);
  const [messages, setMessages] = useState(initial.messages);
  const [drafts, setDrafts] = useState({});
  const objectUrls = useRef([]);
  const orderedPeople = useMemo(() => sortConversationsByLatestMessage(people.filter((person) => !person.hasLeft), messages), [people, messages]);
  const active = people.find((person) => person.id === activeId && !person.hasLeft);
  const historyFor = (id) => (messages[id] ?? []).filter((message) => !message.pendingDeletion);
  const history = historyFor(activeId);
  const draft = drafts[activeId] ?? '';
  useEffect(() => {
    if (!storageKey) return;
    try {
      if (activeId) sessionStorage.setItem(storageKey, activeId);
      else sessionStorage.removeItem(storageKey);
    } catch { /* Storage unavailable. */ }
  }, [activeId, storageKey]);
  useEffect(() => () => { objectUrls.current.forEach(URL.revokeObjectURL); }, []);
  useEffect(() => {
    const deadlines = people.flatMap((person) => person.muted && person.mutedUntil ? [person.mutedUntil] : []);
    if (!deadlines.length) return;
    const timer = setTimeout(() => {
      const now = Date.now();
      setPeople((current) => current.map((person) => person.mutedUntil && person.mutedUntil <= now
        ? { ...person, muted: false, mutedUntil: null }
        : person));
    }, Math.max(0, Math.min(...deadlines) - Date.now()));
    return () => clearTimeout(timer);
  }, [people]);
  function selectConversation(person) {
    setActiveId(person.id);
    setPeople((current) => current.some((item) => item.id === person.id)
      ? current.map((item) => item.id === person.id ? { ...item, unread: 0 } : item)
      : [...current, { ...person, preview: '', time: '', unread: 0 }]);
  }
  function setDraft(value) {
    if (active) setDrafts((current) => ({ ...current, [activeId]: typeof value === 'function' ? value(current[activeId] ?? '') : value }));
  }
  function leaveGroup() {
    if (active?.type !== 'group') return;
    setPeople((current) => current.flatMap((group) => {
      if (group.id !== active.id) return [group];
      if (!group.members?.length) return [];
      const leaderId = isGroupLeader(group, userId) ? nextGroupLeader(group).id : group.leaderId;
      return [{ ...group, hasLeft: true, leaderId }];
    }));
    setActiveId(null);
  }
  function updateConversation(change, id = activeId) {
    setPeople((current) => current.map((person) => {
      if (person.id !== id || person.hasLeft) return person;
      if (person.type === 'group') {
        if (('members' in change || 'memberPermissions' in change) && !isGroupLeader(person, userId)) return person;
        if (('name' in change || 'avatarUrl' in change) && !canUseGroupPermission(person, userId, 'editProfile')) return person;
      }
      return { ...person, ...change };
    }));
  }
  function registerObjectUrl(file) {
    const url = URL.createObjectURL(file);
    objectUrls.current.push(url);
    return url;
  }
  function createFileMessage(file) {
    const url = registerObjectUrl(file);
    return { kind: file.type.startsWith('image/') ? 'image' : 'file', name: file.name, size: file.size, url, file };
  }
  function appendMessages(person, contents) {
    if (!contents.length) return false;
    const date = new Date();
    const createdAt = date.toISOString();
    const time = date.toLocaleTimeString(workspaceLocale(), { hour: '2-digit', minute: '2-digit' });
    const additions = contents.map((item) => ({ ...item, id: `local-${date.getTime()}-${++sequence}`, mine: true, status: 'local', time, createdAt }));
    setMessages((current) => ({ ...current, [person.id]: [...(current[person.id] ?? []), ...additions] }));
    const summary = { preview: conversationPreview(additions.at(-1)), time, archived: false };
    setPeople((current) => current.some((item) => item.id === person.id)
      ? current.map((item) => item.id === person.id ? { ...item, ...summary } : item)
      : [...current, { ...person, ...summary, unread: 0 }]);
    return true;
  }
  function sendMessage(files = [], replyToId) {
    const text = draft.trim();
    if (!active || (!text && !files.length) || countMessageCharacters(text) > MESSAGE_CHARACTER_LIMIT) return false;
    if (!canUseGroupPermission(active, userId, 'sendMessages')) return false;
    const contents = [];
    try {
      for (const file of files.filter((entry) => entry.size <= 20 * 1024 * 1024)) contents.push(createFileMessage(file));
    } catch (error) {
      contents.forEach(releaseMessageFile);
      throw error;
    }
    if (text) contents.push({ text });
    if (replyToId && history.some((message) => message.id === replyToId && !message.recalled)) {
      for (const item of contents) item.replyToId = replyToId;
    }
    const sent = appendMessages(active, contents);
    if (sent) setDraft('');
    return sent;
  }
  function forwardMessage(id, person, sourceId = activeId, sharedLink) {
    const message = historyFor(sourceId).find((entry) => entry.id === id);
    if (!message || message.recalled || message.kind === 'call') return false;
    if (sharedLink) {
      if (!sharedMessageLinks([message]).some((link) => link.href === sharedLink)) return false;
      return appendMessages(person, [{ text: sharedLink, forwarded: true }]);
    }
    const { text, kind, url, name, size, file } = message;
    const item = file ? createFileMessage(file) : { text, kind, url, name, size };
    return appendMessages(person, [{ ...item, forwarded: true }]);
  }
  function updateMessage(id, change, conversationId = activeId) {
    setMessages((current) => ({
      ...current,
      [conversationId]: (current[conversationId] ?? []).map((message) => message.id === id ? change(message) : message),
    }));
  }
  function reactToMessage(id, reaction) {
    updateMessage(id, (message) => message.recalled ? message : { ...message, reaction: message.reaction === reaction ? undefined : reaction });
  }
  function pinMessage(id) {
    if (!canUseGroupPermission(active, userId, 'pinMessages')) return;
    const now = Date.now();
    updateMessage(id, (message) => message.recalled ? message : { ...message, pinnedAt: message.pinnedAt ? undefined : now });
  }
  function releaseMessageFile(message) {
    const index = objectUrls.current.indexOf(message.url);
    if (index < 0) return;
    objectUrls.current.splice(index, 1);
    URL.revokeObjectURL(message.url);
  }
  function recallMessage(id, conversationId = activeId) {
    const source = historyFor(conversationId);
    const message = source.find((entry) => entry.id === id);
    if (!message?.mine || message.recalled || message.kind === 'call') return;
    releaseMessageFile(message);
    updateMessage(id, (entry) => ({ id: entry.id, mine: true, time: entry.time, createdAt: entry.createdAt, recalled: true }), conversationId);
    if (source.at(-1)?.id === id) updateConversation({ preview: conversationPreview({ ...message, recalled: true }) }, conversationId);
  }
  function deleteMessage(id, conversationId = activeId) {
    const source = historyFor(conversationId);
    const message = source.find((entry) => entry.id === id);
    if (!message) return;
    updateMessage(id, (entry) => ({ ...entry, pendingDeletion: true }), conversationId);
    if (source.at(-1)?.id === id) {
      const last = source.at(-2);
      updateConversation({ preview: conversationPreview(last), time: last?.time ?? '' }, conversationId);
    }
    return { id: conversationId, messageId: id, history: [message] };
  }
  function recordCall(call) {
    const { person } = call;
    const entry = callMessageEntry(call);
    const { text, time } = entry;
    setMessages((current) => {
      const history = current[person.id] ?? [];
      if (history.some((item) => item.id === entry.id)) return current;
      return { ...current, [person.id]: [...history, entry] };
    });
    setPeople((current) => current.some((item) => item.id === person.id)
      ? current.map((item) => item.id === person.id ? { ...item, preview: text, time } : item)
      : [...current, { ...person, preview: text, time, unread: 0 }]);
  }
  function createGroup(name, members, avatar) {
    const uniqueMembers = [...new Map(members.map((member) => [member.id, member])).values()];
    if (uniqueMembers.length < MIN_GROUP_MEMBERS || (avatar && groupAvatarError(avatar))) return;
    const memberNames = uniqueMembers.map((member) => member.name).filter(Boolean).join(', ');
    const groupName = name.trim() || Array.from(memberNames).slice(0, 100).join('') || t("Nhóm trò chuyện");
    const group = { id: `local-group-${Date.now()}-${++sequence}`, name: groupName, type: 'group', leaderId: userId, members: uniqueMembers, unread: 0, preview: t("Nhóm mới được tạo"), time: t("Vừa xong") };
    if (avatar) group.avatarUrl = registerObjectUrl(avatar);
    setPeople((current) => [...current, group]); setActiveId(group.id); return group;
  }
  function clearHistory() {
    if (!active || !history.length) return;
    const snapshot = { id: activeId, history, preview: active.preview, time: active.time };
    setMessages((current) => ({
      ...current, [activeId]: (current[activeId] ?? []).map((message) => (
        message.pendingDeletion ? message : { ...message, pendingDeletion: true }
      )),
    }));
    updateConversation({ preview: '', time: '', unread: 0 });
    return snapshot;
  }
  function restoreHistory(snapshot) {
    const ids = new Set(snapshot.history.map((message) => message.id));
    const latest = (messages[snapshot.id] ?? []).findLast((message) => !message.pendingDeletion || ids.has(message.id));
    setMessages((current) => ({
      ...current, [snapshot.id]: (current[snapshot.id] ?? []).map((message) => (
        ids.has(message.id) ? { ...message, pendingDeletion: false } : message
      )),
    }));
    if (latest && ids.has(latest.id)) {
      updateConversation({
        preview: snapshot.preview ?? conversationPreview(latest),
        time: snapshot.time ?? latest.time,
      }, snapshot.id);
    }
  }
  function discardHistory(snapshot) {
    const ids = new Set(snapshot.history.map((message) => message.id));
    setMessages((current) => ({
      ...current, [snapshot.id]: (current[snapshot.id] ?? []).filter((message) => !message.pendingDeletion || !ids.has(message.id)),
    }));
    const urls = new Set(snapshot.history.map((message) => message.url));
    objectUrls.current = objectUrls.current.filter((url) => {
      if (!urls.has(url)) return true;
      URL.revokeObjectURL(url);
      return false;
    });
  }
  function updateGroupAvatar(file, groupId = activeId) {
    const error = groupAvatarError(file);
    if (error) return error;
    updateConversation({ avatarUrl: registerObjectUrl(file) }, groupId);
    return '';
  }
  return { people: orderedPeople, active, history, historyFor, draft, selectConversation, setDraft, sendMessage, forwardMessage, reactToMessage, pinMessage, deleteMessage, updateConversation, recallMessage, recordCall, createGroup, leaveGroup, updateGroupAvatar, clearHistory, restoreHistory, discardHistory };
}
