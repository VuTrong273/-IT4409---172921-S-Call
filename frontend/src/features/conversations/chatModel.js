import { translateWorkspace as t, workspaceLocale } from './workspaceLanguage.js';
export const MESSAGE_CHARACTER_LIMIT = 5000;
export const MIN_GROUP_MEMBERS = 2;

export const GROUP_MEMBER_PERMISSIONS = {
  editProfile: false,
  pinMessages: false,
  sendMessages: true,
};

export function isGroupLeader(group, userId) {
  return group?.type === 'group' && !group.hasLeft && (group.leaderId ?? userId) === userId;
}

export function canUseGroupPermission(conversation, userId, permission) {
  return conversation?.type !== 'group' || (!conversation.hasLeft && (
    isGroupLeader(conversation, userId) || (conversation.memberPermissions?.[permission] ?? GROUP_MEMBER_PERMISSIONS[permission])
  ));
}

export function nextGroupLeader(group) {
  // Members are stored in the order they joined, excluding the current user.
  return group.members?.[0];
}

export function groupAvatarError(file) {
  if (!file.type.startsWith('image/')) return t("Vui lòng chọn tệp hình ảnh.");
  if (file.size > 5 * 1024 * 1024) return t("Ảnh nhóm có dung lượng tối đa 5 MB.");
  return '';
}

export function messageExcerpt(message) {
  if (!message) return t("Tin nhắn không còn hiển thị");
  if (message.recalled) return t("Tin nhắn đã được thu hồi");
  return message.text || message.name || t("Tin nhắn");
}

export function conversationPreview(message) {
  if (!message) return '';
  if (message.recalled) return message.mine ? t("Bạn đã thu hồi một tin nhắn") : t("Tin nhắn đã được thu hồi");
  if (message.kind === 'call') return messageExcerpt(message);

  const prefix = message.mine ? t("Bạn: ") : '';
  if (message.kind === 'image') return prefix + t("Đã gửi ảnh");
  if (message.kind === 'file') return prefix + t("Đã gửi tệp");
  if (message.kind === 'link' || sharedMessageLinks([message]).length) return prefix + t("Đã gửi liên kết");
  return prefix + messageExcerpt(message);
}

export function messageSender(message, conversation) {
  return message.mine ? t("Bạn") : message.sender || conversation.nickname || conversation.name;
}

export function getConversationSenders(conversation, profile, history) {
  const mine = { ...profile, key: 'mine', name: t("Bạn") };
  const other = { ...conversation, name: conversation.nickname || conversation.name, key: 'other' };
  const members = (conversation.members ?? []).map((member) => ({
    ...member, name: member.name || member.displayName, key: 'member:' + member.id,
  }));
  const isGroup = conversation.type === 'group';
  const known = isGroup ? [mine, ...members] : [mine, other];

  function getSender(message) {
    if (message.mine) return mine;
    if (!isGroup) return other;
    const member = members.find((person) => message.senderId ? person.id === message.senderId : person.name === message.sender);
    return member ?? { key: 'history:' + (message.senderId ?? message.sender ?? ''), name: message.sender || t("Thành viên") };
  }

  const options = new Map(known.map((person) => [person.key, person]));
  for (const message of history) {
    if (message.recalled) continue;
    const person = getSender(message);
    if (!options.has(person.key)) options.set(person.key, person);
  }
  return { options, getSender };
}

export function countMessageCharacters(text) {
  return Array.from(text).length;
}

export function sharedMessageLinks(history) {
  return history.flatMap((message) => {
    if (message.recalled) return [];
    const matches = message.text?.match(/https?:\/\/[^\s<>]+/gi) ?? [];
    return matches.flatMap((text, index) => {
      try {
        const url = new URL(text);
        return [{ id: `${message.id}-${index}`, href: url.href, hostname: url.hostname, text }];
      } catch {
        return [];
      }
    });
  });
}

export function formatFileSize(size = 0) {
  return size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.ceil(size / 1024))} KB`;
}

export function attachmentDetails({ name, size }) {
  const extension = name?.match(/\.([a-z0-9]{1,8})$/i)?.[1].toUpperCase();
  return [extension || t("Tệp"), Number.isFinite(size) ? formatFileSize(size) : ''].filter(Boolean).join(' · ');
}

export function filterConversations(people, { search = '', archived = false, unreadOnly = false, includeArchivedPinned = false } = {}) {
  const query = search.trim().toLocaleLowerCase();
  return people.filter((person) => (Boolean(person.archived) === archived || (!archived && includeArchivedPinned && person.pinned))
    && (!unreadOnly || person.unread > 0)
    && (person.name.toLocaleLowerCase().includes(query) || person.nickname?.toLocaleLowerCase().includes(query)));
}

export function sortConversationsByLatestMessage(people, messages) {
  const latestTimes = new Map(people.map(({ id }) => {
    const latestTime = (messages[id] ?? []).reduce((latest, message) => {
      if (message.pendingDeletion) return latest;
      return Math.max(latest, Date.parse(message.createdAt) || 0);
    }, 0);
    return [id, latestTime];
  }));

  return people.toSorted((a, b) => latestTimes.get(b.id) - latestTimes.get(a.id));
}

export function matchFriend(person, search) {
  return [person.name, person.username, person.email].some((value) => value?.toLocaleLowerCase().includes(search));
}

export function muteDeadline(hours, now = new Date()) {
  if (hours === null) return null;
  if (hours !== 24) return now.getTime() + hours * 60 * 60 * 1000;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setMinutes(0, 0, 0);
  return tomorrow.getTime();
}

export function muteOptions(now = new Date()) {
  const until24 = muteDeadline(24, now);
  const time = new Date(until24).toLocaleTimeString(workspaceLocale(), { hour: '2-digit', minute: '2-digit' });
  return [
    { hours: 1, label: t("1 giờ") },
    { hours: 5, label: t("5 giờ") },
    { hours: 24, label: t("24 giờ"), until: until24, detail: t("Đến {#} ngày mai", time) },
    { hours: null, label: t("Đến khi bật lại") },
  ];
}
export function messageMatches(message, query) {
  return !message.recalled && `${message.text || ''} ${message.name || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
export function createDemoChat() {
  const date = new Date().toISOString();
  return {
    people: [
      { id: 'demo-linh', name: 'Minh Linh', username: 'minhlinh', bio: 'Thích đọc sách và thiết kế giao diện.', isOnline: true, pinned: true, unread: 0, preview: 'Mình cùng trao đổi lúc 8 giờ nhé!', time: '10:42' },
      { id: 'demo-huy', name: 'Quang Huy', username: 'quanghuy', isOnline: false, unread: 2, preview: 'Cuối tuần mình đi cà phê nhé?', time: '09:15' },
      { id: 'demo-an', name: 'Hoài An', username: 'hoaian', isOnline: true, unread: 0, preview: 'Cảm ơn bạn nha!', time: 'Hôm qua' },
      { id: 'demo-group', name: 'Nhóm học tập', type: 'group', unread: 3, members: [{ id: 'demo-linh', name: 'Minh Linh' }, { id: 'demo-huy', name: 'Quang Huy' }], preview: 'Minh Linh: Hẹn cả nhóm tối nay', time: '08:30' },
    ],
    messages: {
      'demo-linh': [
        { id: 'demo-1', text: 'Chào bạn! Mình đã xem phần giao diện chat rồi.', mine: false, time: '10:38', createdAt: date },
        { id: 'demo-2', text: 'Bạn xem thử giúp mình phần gửi ảnh và tài liệu nhé.', mine: true, status: 'read', time: '10:40', createdAt: date },
        { id: 'demo-3', text: 'Mình cùng trao đổi lúc 8 giờ nhé!', mine: false, time: '10:42', createdAt: date },
      ],
      'demo-huy': [{ id: 'demo-4', text: 'Cuối tuần mình đi cà phê nhé?', mine: false, time: '09:15', createdAt: date }],
      'demo-group': [{ id: 'demo-5', text: 'Hẹn cả nhóm tối nay', sender: 'Minh Linh', mine: false, time: '08:30', createdAt: date }],
    },
  };
}
