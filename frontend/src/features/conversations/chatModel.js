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
  if (message.kind === 'call' || message.kind === 'system') return messageExcerpt(message);

  const prefix = message.mine ? t("Bạn: ") : '';
  if (message.kind === 'image') return prefix + t("Đã gửi ảnh");
  if (message.kind === 'file') return prefix + t("Đã gửi tệp");
  if (message.kind === 'link' || sharedMessageLinks([message]).length) return prefix + t("Đã gửi liên kết");
  return prefix + messageExcerpt(message);
}

export function messageSender(message, conversation) {
  if (message.mine) return t("Bạn");
  return message.senderNickname || (conversation.type !== 'group' && conversation.nickname) || message.sender || conversation.name;
}

export function getConversationSenders(conversation, profile, history) {
  const mine = { ...profile, key: 'mine', name: t("Bạn") };
  const other = { ...conversation, name: conversation.nickname || conversation.name, key: 'other' };
  const members = (conversation.members ?? []).map((member) => ({
    ...member, name: member.nickname || member.name || member.displayName, key: 'member:' + member.id,
  }));
  const isGroup = conversation.type === 'group';
  const known = isGroup ? [mine, ...members] : [mine, other];

  function getSender(message) {
    if (message.mine) return mine;
    if (!isGroup) return other;
    const member = members.find((person) => message.senderId ? person.id === message.senderId : person.name === message.sender);
    return member ?? { key: 'history:' + (message.senderId ?? message.sender ?? ''), name: message.senderNickname || message.sender || t("Thành viên") };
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
    if (message.recalled || message.kind === 'system') return [];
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
  return !message.recalled && message.kind !== 'system'
    && `${message.text || ''} ${message.name || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
