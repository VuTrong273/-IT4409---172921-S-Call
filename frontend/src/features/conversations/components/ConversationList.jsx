import { translateWorkspace as t } from '../workspaceLanguage.js';
import { Avatar, Icon } from './ChatPrimitives.jsx';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import ConversationActionIcon from './ConversationActionIcon.jsx';
import SidebarSearchResults, { sidebarSearchTabs } from './SidebarSearchResults.jsx';
import { filterConversations, muteDeadline, muteOptions } from '../chatModel.js';

function ConversationItem({ person, selected, friendsOnly, onSelect }) {
  const hasUnread = !friendsOnly && person.unread > 0;
  return <button type="button" className={`chat-person${selected ? ' is-selected' : ''}${hasUnread ? ' has-unread' : ''}`} onClick={() => onSelect(person)} aria-current={selected ? 'true' : undefined}>
    <Avatar contact={person} />
    <span className="chat-person-copy">
      <span className="chat-person-top">
        <strong>{person.nickname || person.name}</strong>
        <span className="chat-person-meta">
          <time>{t(person.time)}</time>
          {person.muted && <span className="chat-person-muted" role="img" aria-label={t("Đã tắt thông báo")} title={t("Đã tắt thông báo")}>
            <ConversationActionIcon name="bellOff" />
          </span>}
        </span>
      </span>
      <span className="chat-person-bottom">
        <span>{friendsOnly ? t("Đang hoạt động") : person.preview}</span>
        {hasUnread && <span className="chat-unread" aria-label={t("{#} tin chưa đọc", person.unread)}>{person.unread}</span>}
      </span>
    </span>
  </button>;
}

function ConversationMenu({ person, pinSet, onAction, onMute }) {
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const menuId = useId();
  const muteOptionsId = useId();
  const muteTrigger = useRef(null);
  const muteMenuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [muteChoices, setMuteChoices] = useState(null);
  function closeOnMove(event) {
    const menu = menuRef.current;
    const insideMenu = event.target instanceof Node && menu?.contains(event.target);
    if (menu?.matches(':popover-open') && !insideMenu) menu.hidePopover();
  }
  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', closeOnMove, true);
    window.addEventListener('resize', closeOnMove);
    return () => {
      window.removeEventListener('scroll', closeOnMove, true);
      window.removeEventListener('resize', closeOnMove);
    };
  }, [open]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!open || !menu || !trigger) return;
    const anchor = trigger.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const spacing = 8;
    let left = Math.max(spacing, Math.min(anchor.left + spacing, window.innerWidth - width - spacing));
    const top = Math.max(spacing, Math.min(anchor.top + anchor.height / 2, window.innerHeight - height - spacing));
    const submenu = muteMenuRef.current;
    const showSubmenu = muteChoices && submenu?.matches(':popover-open');
    let opensLeft = false;
    if (showSubmenu) {
      const overlap = 6;
      const rightLimit = window.innerWidth - spacing - submenu.offsetWidth;
      if (left + width - overlap > rightLimit) {
        opensLeft = left - submenu.offsetWidth + overlap >= spacing;
        if (!opensLeft) left = Math.max(spacing, rightLimit - width + overlap);
      }
      submenu.style.left = `${opensLeft ? left - submenu.offsetWidth + overlap : left + width - overlap}px`;
    }
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    if (showSubmenu) {
      const row = muteTrigger.current.getBoundingClientRect();
      submenu.style.top = `${Math.max(spacing, Math.min(row.top, window.innerHeight - submenu.offsetHeight - spacing))}px`;
      submenu.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [open, muteChoices]);

  function handleToggle(event) {
    if (event.target !== event.currentTarget) return;
    const menu = menuRef.current;
    const visible = menu.matches(':popover-open');
    setOpen(visible);
    if (visible) menu.querySelector('button').focus({ preventScroll: true });
    else setMuteChoices(null);
  }

  function closeMenu() {
    menuRef.current.hidePopover();
    triggerRef.current.focus({ preventScroll: true });
  }

  function choose(action) {
    closeMenu();
    onAction(action, person);
  }

  return <>
    <button ref={triggerRef} type="button" className="chat-icon-button chat-row-trigger" aria-controls={menuId}
      aria-expanded={open} aria-label={t("Tùy chọn hội thoại ") + (person.nickname || person.name)} popoverTarget={menuId}>
      <ConversationActionIcon name="more" />
    </button>
    <div ref={menuRef} id={menuId} popover="auto" className="chat-popover chat-row-popover" onToggle={handleToggle}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (muteMenuRef.current?.matches(':popover-open')) {
          muteMenuRef.current.hidePopover();
          muteTrigger.current?.focus({ preventScroll: true });
        } else closeMenu();
      }}>
      <button type="button" onClick={() => choose('pin')}>
        {person.pinned ? t("Bỏ ghim hội thoại") : t("Ghim hội thoại")}
      </button>
      <hr />
      <button ref={muteTrigger} type="button" aria-expanded={person.muted ? undefined : Boolean(muteChoices)}
        aria-controls={person.muted ? undefined : muteOptionsId}
        popoverTarget={person.muted ? undefined : muteOptionsId}
        onClick={person.muted ? () => choose('mute') : undefined}>
        {person.muted ? t("Bật thông báo") : t("Tắt thông báo")}
        {!person.muted && <ConversationActionIcon name="chevron" />}
      </button>
      {!person.muted && <div ref={muteMenuRef} id={muteOptionsId} popover="auto" className="chat-popover chat-row-mute-choices"
        aria-label={t("Thời gian tắt thông báo")} onToggle={(event) => setMuteChoices(event.newState === 'open' ? muteOptions() : null)}>
        {muteChoices?.map((option) => <button key={option.label} type="button" onClick={() => {
          closeMenu();
          onMute(person, option.until ?? muteDeadline(option.hours));
        }}>
          <span>{option.label}</span>{option.detail && <small>{option.detail}</small>}
        </button>)}
      </div>}
      <hr />
      <button type="button" aria-haspopup="dialog" onClick={() => choose('lock')}>
        {pinSet ? t("Tắt khóa PIN") : t("Đặt khóa PIN")}
      </button>
      <button type="button" onClick={() => choose('archive')}>
        {person.archived ? t("Bỏ lưu trữ cuộc trò chuyện") : t("Lưu trữ cuộc trò chuyện")}
      </button>
    </div>
  </>;
}

export default function ConversationList({ people, contacts, pins, activeId, tab, filter, archived, onSelect, profileId, mobileAccount, historyFor, onAction, onMute, onNewGroup, onFilterChange, onToggleArchive, searchContacts, searchConversations, searchMessages, searchRevisions }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [category, setCategory] = useState('all');
  const searchInput = useRef(null);
  const recentKey = profileId ? `scall-sidebar-recent:${profileId}` : null;
  const [recentIds, setRecentIds] = useState(() => {
    if (!recentKey) return [];
    try {
      const saved = JSON.parse(localStorage.getItem(recentKey));
      return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });

  function closeSearch() {
    setSearching(false);
    setCategory('all');
    onFilterChange('');
  }

  function openSearchResult(person, messageId) {
    if (!messageId && person.type !== 'group') {
      const next = [person.id, ...recentIds.filter((id) => id !== person.id)].slice(0, 12);
      setRecentIds(next);
      try { if (recentKey) localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* Storage unavailable. */ }
    }
    onSelect(person, messageId);
  }
  function selectFilter(next) {
    const showArchived = next === 'archived';
    setUnreadOnly(next === 'unread');
    if (showArchived !== archived) {
      onFilterChange('');
      onToggleArchive();
    }
  }

  const friendsOnly = tab === 'friends';
  const searchActionLabel = searching ? t("Đóng tìm kiếm") : t("Tạo nhóm trò chuyện");
  const search = filter.trim().toLocaleLowerCase();
  const visiblePeople = filterConversations(people, {
    archived,
    unreadOnly: !archived && unreadOnly,
    includeArchivedPinned: tab === 'chat' && !archived && !unreadOnly,
  });
  const unreadCount = people.filter((person) => !person.archived && person.unread > 0).length;
  const pinned = tab === 'chat' && !archived ? visiblePeople.filter((person) => person.pinned) : [];
  const remaining = visiblePeople.filter((person) => friendsOnly || archived || !person.pinned);

  function renderPerson(person) {
    return <div className="chat-person-row" key={person.id}>
      <ConversationItem person={person} selected={person.id === activeId && tab === 'chat'} friendsOnly={friendsOnly} onSelect={onSelect} />
      {tab === 'chat' && <ConversationMenu person={person} pinSet={!!pins[person.id]} onAction={onAction} onMute={onMute} />}
    </div>;
  }

  return <aside className="chat-list-panel" aria-label={t("Danh sách hội thoại")} onKeyDown={(event) => {
    if (searching && event.key === 'Escape') {
      event.stopPropagation();
      closeSearch();
    }
  }}>
    <header className="chat-list-heading">
      <h1>{friendsOnly ? t("Bạn bè") : tab === 'calls' ? t("Cuộc gọi") : t("Tin nhắn")}</h1>
      {mobileAccount}
    </header>
    <div className="chat-sidebar-search-row">
      <div className="chat-search chat-panel-search-field" role="search">
        <ConversationActionIcon name="search" />
        <input ref={searchInput} aria-label={t("Tìm trong Tin nhắn")} placeholder={t("Nhập từ khóa để tìm kiếm")} value={filter} maxLength={100}
          onFocus={() => setSearching(true)} onClick={() => setSearching(true)} onChange={(event) => {
            setSearching(true);
            onFilterChange(event.target.value);
            if (!event.target.value.trim()) setCategory('all');
          }} />
        {filter && <button type="button" aria-label={t("Xóa từ khóa")} onClick={() => {
          onFilterChange('');
          setCategory('all');
          searchInput.current?.focus();
        }}>×</button>}
      </div>
      {tab === 'chat' && <button type="button" className={searching ? 'chat-create-trigger chat-sidebar-search-dismiss' : 'chat-create-trigger'}
        aria-label={searchActionLabel} title={searchActionLabel}
        aria-haspopup={searching ? undefined : 'dialog'} onClick={searching ? closeSearch : onNewGroup}>
        {searching ? t("Đóng") : <ConversationActionIcon name="group" />}
      </button>}
    </div>
    {searching && search && <div className="chat-list-filters chat-sidebar-search-tabs" role="group" aria-label={t("Loại kết quả tìm kiếm")}>
      {sidebarSearchTabs.map(([value, label]) => <button key={value} type="button" aria-pressed={category === value}
        onClick={() => setCategory(value)}>{t(label)}</button>)}
    </div>}
    {tab === 'chat' && !searching && <div className="chat-list-filters" role="group" aria-label={t("Lọc hội thoại")}>
      <button type="button" aria-pressed={!archived && !unreadOnly} onClick={() => selectFilter('all')}>{t("Tất cả")}</button>
      <button type="button" aria-pressed={!archived && unreadOnly} onClick={() => selectFilter('unread')}>{t("Chưa đọc ")}{unreadCount > 0 && <span>{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
      <button type="button" aria-pressed={archived} onClick={() => selectFilter('archived')}>{t("Đã lưu trữ")}</button>
    </div>}
    <div className="chat-contact-scroll">
      {searching ? <SidebarSearchResults query={search} category={category} people={people} contacts={contacts}
        recentIds={recentIds} historyFor={historyFor} onOpen={openSearchResult}
        searchContacts={searchContacts} searchConversations={searchConversations} searchMessages={searchMessages} searchRevisions={searchRevisions} />
        : tab === 'calls' ? <div className="chat-empty-list"><Icon name="phone" /><h2>{t("Chưa có cuộc gọi")}</h2><p>{t("Lịch sử cuộc gọi sẽ xuất hiện ở đây.")}</p></div> : <>
        {pinned.length > 0 && <section>
          <h2 className="chat-list-label">{t("Đã ghim")}</h2>
          <div className="chat-person-group">{pinned.map(renderPerson)}</div>
        </section>}
        <section>
          <h2 className="chat-list-label">{friendsOnly ? t("Bạn bè của bạn") : archived ? t("Hội thoại đã lưu trữ") : t("Tất cả tin nhắn")}</h2>
          <div className="chat-person-group">{remaining.map(renderPerson)}</div>
        </section>
        {!visiblePeople.length && <p className="chat-empty-list">{t("Chưa có hội thoại trong mục này.")}</p>}
      </>}
    </div>
  </aside>;
}
