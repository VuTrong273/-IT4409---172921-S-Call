import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useEffect, useEffectEvent, useRef } from 'react';
import { Avatar } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';
import { matchFriend } from '../chatModel.js';
import useLiveSearch from '../../../lib/useLiveSearch.js';

export const sidebarSearchTabs = [
  ['all', 'Tất cả'], ['contacts', 'Liên hệ'], ['messages', 'Tin nhắn'], ['files', 'File'],
];

const sectionTitles = { contacts: 'Liên hệ', groups: 'Nhóm chat', messages: 'Tin nhắn', files: 'File' };

function displayName(person) {
  return person.nickname || person.name;
}

function matchPerson(person, query) {
  return person.nickname?.toLocaleLowerCase().includes(query) || matchFriend(person, query);
}

const messageKinds = { all: undefined, messages: 'text', files: 'file' };

export default function SidebarSearchResults({ query, category, people, contacts, recentIds, historyFor, onOpen, searchContacts, searchConversations, searchMessages, searchRevisions }) {
  const usernameQuery = query.replace(/^@(?=.)/, '');
  const showsContacts = category === 'all' || category === 'contacts';
  const showsMessages = category in messageKinds;
  const remoteContacts = useLiveSearch(searchContacts && showsContacts ? 'contacts' : null, usernameQuery, searchContacts, searchRevisions?.contacts);
  const remoteConversations = useLiveSearch(searchConversations && category === 'all' ? 'conversations' : null, usernameQuery, searchConversations, searchRevisions?.conversations);
  const remoteMessages = useLiveSearch(searchMessages && showsMessages ? `messages:${category}` : null, query,
    (value, signal, before) => searchMessages(value, signal, messageKinds[category], before), searchRevisions?.conversations);
  const pageEnd = useRef(null);
  const loadNextPage = useEffectEvent(remoteMessages.loadMore);
  useEffect(() => {
    const marker = pageEnd.current;
    if (!marker || !remoteMessages.hasMore || remoteMessages.loadingMore || remoteMessages.pageError) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) loadNextPage();
    }, { root: marker.closest('.chat-contact-scroll'), rootMargin: '0px 0px 80px 0px' });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [category, query, remoteMessages.hasMore, remoteMessages.loadingMore, remoteMessages.pageError, remoteMessages.items.length]);
  const pending = remoteContacts.pending || remoteConversations.pending || remoteMessages.pending;
  const error = remoteContacts.error || remoteConversations.error || remoteMessages.error;
  const directory = new Map(contacts.map((person) => [person.id, person]));
  for (const person of people) {
    directory.set(person.id, { ...directory.get(person.id), ...person });
  }

  function personResult(person) {
    return <button type="button" className="chat-person chat-sidebar-search-person" key={person.id} onClick={() => onOpen(person)}>
      <Avatar contact={person} showPresence={false} />
      <strong>{displayName(person)}</strong>
    </button>;
  }

  if (!query) {
    const recentPeople = recentIds.map((id) => directory.get(id)).filter((person) => person && person.type !== 'group');
    return <section>
      <h2 className="chat-list-label">{t("Tìm kiếm gần đây")}</h2>
      {recentPeople.length ? recentPeople.map(personResult) : <p className="chat-empty-list">{t("Chưa có tìm kiếm gần đây.")}</p>}
    </section>;
  }

  const results = { contacts: [], groups: [], messages: [], files: [] };
  if (showsContacts) {
    const source = category === 'contacts' ? contacts.map(({ id }) => directory.get(id)) : directory.values();
    const remote = Boolean(searchContacts);
    const found = new Map();
    for (const person of [...remoteContacts.items, ...remoteConversations.items]) {
      const cached = directory.get(person.id);
      found.set(person.id, { ...cached, ...person, name: person.name || person.displayName || cached?.name,
        conversationId: person.conversationId ?? cached?.conversationId });
    }
    for (const person of source) {
      const matches = remote ? [person.nickname, person.email].some((value) => value?.toLocaleLowerCase().includes(usernameQuery))
        : matchPerson(person, usernameQuery);
      if (matches && !found.has(person.id)) found.set(person.id, person);
    }
    for (const person of found.values()) {
      results[person.type === 'group' ? 'groups' : 'contacts'].push(person);
    }
  }
  if (showsMessages && searchMessages) {
    const conversations = new Map(people.map((person) => [person.id, person]));
    const uniqueMessages = new Map(remoteMessages.items.map((entry) => [`${entry.conversationId}:${entry.message.id}`, entry]));
    for (const { conversationId, message } of uniqueMessages.values()) {
      const conversation = conversations.get(conversationId);
      if (conversation) results[message.kind === 'file' || message.kind === 'image' ? 'files' : 'messages'].push({ conversation, message });
    }
  } else if (showsMessages) {
    for (const conversation of people) {
      for (const message of historyFor(conversation.id).toReversed()) {
        if (message.recalled || message.kind === 'call') continue;
        if (message.kind === 'file') {
          if (category !== 'messages' && message.name?.toLocaleLowerCase().includes(query)) {
            results.files.push({ conversation, message });
          }
        } else if (category !== 'files' && message.text?.toLocaleLowerCase().includes(query)) {
          results.messages.push({ conversation, message });
        }
      }
    }
    for (const section of ['messages', 'files']) {
      results[section].sort((first, second) => (Date.parse(second.message.createdAt) || 0) - (Date.parse(first.message.createdAt) || 0));
    }
  }

  const sections = Object.entries(results).filter(([, items]) => items.length);
  if (!sections.length && !error && !remoteMessages.hasMore) return <p className="chat-empty-list" role="status">{t(pending ? "Đang tải…" : "Không tìm thấy kết quả phù hợp.")}</p>;

  const content = sections.map(([section, items]) => <section key={section}>
    <h2 className="chat-list-label">{t(sectionTitles[section])}</h2>
    {section === 'contacts' || section === 'groups' ? items.map(personResult) : items.map(({ conversation, message }) => {
      const date = Date.parse(message.createdAt);
      const file = section === 'files';
      return <button type="button" className="chat-search-result chat-sidebar-search-result" key={`${conversation.id}:${message.id}`}
        onClick={() => onOpen(conversation, message.id)}>
        <ActionIcon name={file ? 'file' : 'message'} />
        <span className="chat-search-result-content">
          <span className="chat-search-result-heading">
            <strong>{displayName(conversation)}</strong>
            {Number.isFinite(date) && <time dateTime={message.createdAt}>{new Date(date).toLocaleDateString(workspaceLocale())}</time>}
          </span>
          <span className="chat-search-result-excerpt">{file ? message.name : message.text}</span>
        </span>
      </button>;
    })}
  </section>);
  return <>
    {error && <p className="chat-empty-list" role="alert">{error}</p>}
    {content}
    {remoteMessages.loadingMore && <p className="chat-empty-list" role="status">{t("Đang tải…")}</p>}
    {remoteMessages.pageError && <div className="chat-empty-list">
      <p role="alert">{remoteMessages.pageError}</p>
      <button type="button" className="chat-dialog-cancel" onClick={remoteMessages.loadMore}>{t("Thử lại")}</button>
    </div>}
    {remoteMessages.hasMore && <div ref={pageEnd} className="h-px" aria-hidden="true" />}
  </>;
}
