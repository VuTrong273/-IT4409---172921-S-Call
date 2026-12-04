import { translateWorkspace as t, workspaceLocale } from '../conversations/workspaceLanguage.js';
import FriendsSearchBar from './components/FriendsSearchBar.jsx';
import { useEffect, useRef, useState } from 'react';
import FriendCard from './components/FriendCard.jsx';
import FriendsRowMenu from './components/FriendsRowMenu.jsx';
import FriendIcon from './components/FriendIcon.jsx';
import ConversationNameDialog from '../conversations/components/ConversationNameDialog.jsx';
import { Avatar } from '../conversations/components/ChatPrimitives.jsx';
import './FriendsWorkspace.css';

const views = [
  { id: 'search', label: 'Tìm bạn', icon: 'search' },
  { id: 'all', label: 'Tất cả bạn bè', icon: 'users' },
  { id: 'groups', label: 'Danh sách nhóm', icon: 'groups' },
  { id: 'incoming', label: 'Lời mời kết bạn', icon: 'incoming' },
  { id: 'outgoing', label: 'Lời mời đã gửi', icon: 'outgoing' },
  { id: 'blocked', label: 'Đã chặn', icon: 'block' },
];
const headings = {
  all: 'Danh sách bạn bè',
  groups: 'Danh sách nhóm',
  incoming: 'Lời mời kết bạn',
  outgoing: 'Lời mời đã gửi',
  search: 'Tìm bạn',
  blocked: 'Tài khoản đã chặn',
};
const emptyStates = {
  all: ['Chưa có bạn bè', 'Tìm một người bạn và bắt đầu kết nối.'],
  groups: ['Chưa có nhóm', 'Các nhóm bạn tham gia sẽ xuất hiện ở đây.'],
  incoming: ['Chưa có lời mời mới', 'Lời mời kết bạn bạn nhận được sẽ xuất hiện ở đây.'],
  outgoing: ['Chưa có lời mời đang chờ', 'Những lời mời bạn gửi sẽ xuất hiện ở đây.'],
  blocked: ['Chưa chặn tài khoản nào', 'Các tài khoản bạn chặn sẽ xuất hiện ở đây.'],
};

function normalizeName(value = '') {
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}

export default function FriendsWorkspace({ model, profileId, groups, onOpenGroup, onGroupProfile, onMessage, onNotice, onProfile, onRename }) {
  const [view, setView] = useState('all');
  const [query, setQuery] = useState('');
  const [sortOrders, setSortOrders] = useState({ all: 'asc', groups: 'asc' });
  const recentKey = profileId ? `scall-friends-recent:${profileId}` : null;
  const [recentIds, setRecentIds] = useState(() => {
    if (!recentKey) return [];
    try {
      const saved = JSON.parse(localStorage.getItem(recentKey));
      return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string').slice(0, 12) : [];
    } catch {
      return [];
    }
  });
  const [renaming, setRenaming] = useState(null);
  const searchRef = useRef(null);
  const isSearch = view === 'search';
  const isGroups = view === 'groups';
  const canSort = view === 'all' || isGroups;
  const sortOrder = sortOrders[view] ?? 'asc';
  const title = t(headings[view]);
  const collections = { all: model.friends, groups, incoming: model.incoming, outgoing: model.outgoing, blocked: model.blocked };
  const keyword = query.trim();
  const idleSearch = isSearch && !keyword;
  const normalizedQuery = normalizeName(keyword).replace(/^@/, '');
  const recentUsers = idleSearch ? recentIds.map(model.getUser).filter((user) => user && user.relationship !== 'blocked') : [];
  const matches = isSearch ? (idleSearch ? recentUsers : model.searchUsers(keyword)) : collections[view].filter((user) => (
    normalizeName(`${user.nickname ?? ''} ${user.displayName ?? user.name} ${user.username ?? ''}`).includes(normalizedQuery)
  )).sort((a, b) => {
    const first = a.nickname || a.displayName || a.name;
    const second = b.nickname || b.displayName || b.name;
    return sortOrder === 'desc' ? second.localeCompare(first, workspaceLocale()) : first.localeCompare(second, workspaceLocale());
  });
  const sections = new Map();
  for (const user of matches) {
    const initial = normalizeName((user.nickname || user.displayName || user.name).trim())[0]?.toUpperCase();
    const label = view === 'all' ? (/^[A-Z]$/.test(initial) ? initial : '#') : '';
    if (!sections.has(label)) sections.set(label, []);
    sections.get(label).push(user);
  }
  const counts = Object.fromEntries(Object.entries(collections).map(([key, items]) => [key, items.length]));

  useEffect(() => {
    if (view === 'search') searchRef.current?.focus();
  }, [view]);

  function changeView(next) {
    setView(next);
    setQuery('');
  }

  function rememberUser(user) {
    if (!isSearch) return;
    const next = [user.id, ...recentIds.filter((id) => id !== user.id)].slice(0, 12);
    setRecentIds(next);
    try { if (recentKey) localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* Storage unavailable. */ }
  }

  function send(user) {
    model.sendRequest(user);
    onNotice(t("Đã gửi lời mời kết bạn đến {#}.", user.displayName), 'userPlus');
  }
  function accept(user) {
    model.acceptRequest(user.id);
    onNotice(t("Bạn và {#} đã là bạn bè.", user.displayName), 'check');
  }
  function reject(user) {
    model.rejectRequest(user.id);
    onNotice(t("Đã từ chối lời mời từ {#}.", user.displayName), 'person');
  }
  function cancel(user) {
    model.cancelRequest(user.id);
    onNotice(t("Đã hủy lời mời gửi đến {#}.", user.displayName), 'recall');
  }

  let emptyTitle;
  let emptyDescription;
  if (isSearch) {
    emptyTitle = t("Không tìm thấy người dùng");
    emptyDescription = t("Thử tên đăng nhập hoặc email khác.");
  } else if (query) {
    emptyTitle = t("Không tìm thấy kết quả phù hợp");
    emptyDescription = t("Thử một tên khác hoặc xóa nội dung tìm kiếm.");
  } else {
    [emptyTitle, emptyDescription] = emptyStates[view];
  }

  return <section className="friends-workspace" aria-label={t("Quản lý bạn bè")}>
    <aside className="friends-navigation">
      <header className="friends-navigation-heading"><h1>{t("Bạn bè")}</h1></header>
      <div className="friends-navigation-body">
        <nav className="friends-tabs" aria-label={t("Các mục bạn bè")}>
          {views.map((item) => <button type="button" key={item.id} aria-current={view === item.id ? 'page' : undefined} className={`friends-tab ${view === item.id ? 'is-selected' : ''}`} onClick={() => changeView(item.id)}>
            <FriendIcon name={item.icon} /><span>{t(item.label)}</span>
            {counts[item.id] !== undefined && <span className="friends-tab-count">{counts[item.id]}</span>}
          </button>)}
        </nav>
      </div>
    </aside>
    <main className="friends-main" aria-labelledby="friends-title">
      <header className="friends-main-header"><h2 id="friends-title">{title}</h2></header>
      <div className="friends-main-scroll">
        <div className="friends-content">
          <div className="friends-list-toolbar">
            <FriendsSearchBar
              value={query} inputRef={searchRef} discover={isSearch} placeholder={isGroups ? t("Tìm theo tên nhóm") : undefined}
              onChange={setQuery}
              onClear={() => { setQuery(''); searchRef.current?.focus(); }}
            />
            {canSort && <FriendsRowMenu triggerClass="friends-sort-control" triggerLabel={sortOrder === 'asc' ? t("Sắp xếp A–Z") : t("Sắp xếp Z–A")}
              actions={[
                [null, 'A–Z', () => setSortOrders((current) => ({ ...current, [view]: 'asc' })), sortOrder === 'asc'],
                [null, 'Z–A', () => setSortOrders((current) => ({ ...current, [view]: 'desc' })), sortOrder === 'desc'],
              ]}>
              <FriendIcon name="sort" />
              <span aria-hidden="true">{sortOrder === 'asc' ? 'A–Z' : 'Z–A'}</span>
            </FriendsRowMenu>}
          </div>
          {idleSearch && <h3 className="friends-results-count">{t("Tìm kiếm gần đây")}</h3>}
          {idleSearch && matches.length === 0 && <p className="friends-recent-empty">{t("Chưa có tìm kiếm gần đây.")}</p>}
          {!idleSearch && <p className="friends-results-count" role="status">{matches.length} {isSearch ? t("kết quả") : isGroups ? t("nhóm") : view === 'all' ? t("bạn bè") : view === 'blocked' ? t("tài khoản đã chặn") : t("lời mời")}{isSearch && <> {t("cho “{#}”", keyword)}</>}</p>}
          {matches.length > 0 ? [...sections].map(([label, users]) => <section className="friends-user-section" key={label}>
            {label && <h3>{label}</h3>}
            <div className="friends-user-list">
              {users.map((user) => isGroups ? <article key={user.id} className="friends-card">
                <button type="button" className="friends-card-person" onClick={() => onOpenGroup(user)}>
                  <Avatar contact={user} showPresence={false} />
                  <span className="friends-card-copy">
                    <strong>{user.nickname || user.name}</strong>
                    <span className="friends-card-username">{(user.members?.length ?? 0) + 1}{t(" thành viên")}</span>
                  </span>
                </button>
                <div className="friends-card-actions">
                  <FriendsRowMenu name={user.nickname || user.name} actions={[
                    ['users', t("Xem thông tin nhóm"), () => onGroupProfile(user)],
                  ]} />
                </div>
              </article> : <FriendCard key={user.id} user={user} onMessage={(person) => { rememberUser(person); onMessage(person); }}
                onProfile={(person, confirmation) => { if (!confirmation) rememberUser(person); onProfile(person, confirmation); }} onRename={setRenaming}
                onSend={send} onAccept={accept} onReject={reject} onCancel={cancel} onUnblock={() => model.unblockUser(user.id)} />)}
            </div>
          </section>) : !idleSearch && <div className="friends-empty-state">
            <span className="friends-empty-icon"><FriendIcon name={isSearch ? 'search' : view === 'all' ? 'users' : view} /></span>
            <h3>{t(emptyTitle)}</h3><p>{t(emptyDescription)}</p>
            {view === 'all' && !query && <button type="button" className="friends-button friends-button-primary" onClick={() => changeView('search')}>{t("Tìm bạn")}</button>}
          </div>}
        </div>
      </div>
    </main>
    {renaming && <ConversationNameDialog name={renaming.displayName} nickname={renaming.nickname}
      onClose={() => setRenaming(null)} onSave={(nickname) => {
        onRename(renaming, nickname);
        setRenaming(null);
      }} />}
  </section>;
}
