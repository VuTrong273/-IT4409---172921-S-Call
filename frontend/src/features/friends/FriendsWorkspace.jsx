import { translateWorkspace as t, workspaceLocale } from '../conversations/workspaceLanguage.js';
import FriendsSearchBar from './components/FriendsSearchBar.jsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { WORKSPACE_PATHS } from '../../app/workspaceRoutes.js';
import FriendCard from './components/FriendCard.jsx';
import FriendsRowMenu from './components/FriendsRowMenu.jsx';
import FriendIcon from './components/FriendIcon.jsx';
import ConversationNameDialog from '../conversations/components/ConversationNameDialog.jsx';
import { Avatar } from '../conversations/components/ChatPrimitives.jsx';
import ActionIcon from '../conversations/components/ConversationActionIcon.jsx';
import useLiveSearch from '../../lib/useLiveSearch.js';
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

export default function FriendsWorkspace({ model, profileId, mobileAccount, groups, searchGroups, groupSearchRevision, query, onQueryChange: setQuery, onOpenGroup, onGroupProfile, onMessage, onNotice, onProfile, onRename }) {
  const [params, setParams] = useSearchParams();
  const selectedView = views.find((item) => item.id === params.get('section'));
  const view = selectedView?.id ?? 'all';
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
  const serverKeyword = keyword.replace(/^@/, '');
  const normalizedQuery = normalizeName(keyword).replace(/^@/, '');
  const recentUsers = idleSearch ? recentIds.map(model.getUser).filter((user) => user && user.relationship !== 'blocked') : [];
  const remoteView = model.remote && (isSearch ? serverKeyword.length >= 3 : canSort);
  const serverResults = useLiveSearch(remoteView ? view : null, serverKeyword, (value, signal) => {
    if (isSearch) return model.searchUsers(value, signal);
    return isGroups ? searchGroups(value, signal, 'group') : model.searchFriends(value, signal);
  }, isGroups ? groupSearchRevision : view === 'all' ? model.searchRevision : undefined);
  const searchPending = serverResults.pending;
  const localItems = collections[view] ?? [];
  const catalog = remoteView && serverKeyword ? new Map(serverResults.items.map((item) => [item.id, item])) : null;
  const matchedList = localItems.filter((user) =>
    normalizeName(`${user.nickname ?? ''} ${user.displayName ?? user.name} ${user.username ?? ''}`).includes(normalizedQuery));
  if (catalog) {
    for (const user of matchedList) {
      if (catalog.has(user.id)) continue;
      const fields = [user.displayName ?? user.name, user.username];
      // Nicknames are local, and the server's ILIKE search is accent-sensitive.
      if ((user.nickname && normalizeName(user.nickname).includes(normalizedQuery))
        || fields.some((value) => value && normalizeName(value).includes(normalizedQuery)
          && !value.toLocaleLowerCase('vi').includes(serverKeyword.toLocaleLowerCase('vi')))) catalog.set(user.id, user);
    }
  }
  const matches = isSearch ? (idleSearch ? recentUsers : model.remote
    ? serverResults.items.map((user) => model.getUser(user.id) ?? user).filter((user) => user.relationship !== 'blocked')
    : model.searchUsers(keyword)) : (catalog ? [...catalog.values()] : matchedList).sort((a, b) => {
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
    if (view === 'search') searchRef.current?.focus({ preventScroll: true });
  }, [view]);

  const { loadUsers } = model;
  const recentRequest = useRef(loadUsers);
  useEffect(() => { recentRequest.current = loadUsers; }, [loadUsers]);
  useEffect(() => {
    if (!idleSearch || !model.remote || !recentIds.length) return;
    const controller = new AbortController();
    recentRequest.current(recentIds, controller.signal);
    return () => controller.abort();
  }, [idleSearch, model.remote, recentIds]);

  function changeView(next) {
    if (selectedView?.id !== next) setParams({ section: next });
    setQuery('');
    if (next === 'incoming' || next === 'outgoing') model.refresh?.();
  }

  function rememberUser(user) {
    if (!isSearch) return;
    const next = [user.id, ...recentIds.filter((id) => id !== user.id)].slice(0, 12);
    setRecentIds(next);
    try { if (recentKey) localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* Storage unavailable. */ }
  }

  async function send(user) {
    if (await model.sendRequest(user) === false) return;
    onNotice(t("Đã gửi lời mời kết bạn đến {#}.", user.displayName), 'userPlus');
  }
  async function accept(user) {
    if (await model.acceptRequest(user.id) === false) return;
    onNotice(t("Bạn và {#} đã là bạn bè.", user.displayName), 'check');
  }
  async function reject(user) {
    if (await model.rejectRequest(user.id) === false) return;
    onNotice(t("Đã từ chối lời mời từ {#}.", user.displayName), 'person');
  }
  async function cancel(user) {
    if (await model.cancelRequest(user.id) === false) return;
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

  return <section className="friends-workspace compact-directory" data-section-open={Boolean(selectedView)} aria-label={t("Quản lý bạn bè")}>
    <aside className="friends-navigation compact-index">
      <header className="friends-navigation-heading"><h1>{t("Bạn bè")}</h1>{mobileAccount}</header>
      <div className="friends-navigation-body">
        <nav className="friends-tabs" aria-label={t("Các mục bạn bè")}>
          {views.map((item) => <button type="button" key={item.id} aria-current={view === item.id ? 'page' : undefined} className={`friends-tab ${view === item.id ? 'is-selected' : ''}`} onClick={() => changeView(item.id)}>
            <FriendIcon name={item.icon} /><span>{t(item.label)}</span>
            {counts[item.id] !== undefined && <span className="friends-tab-count">{counts[item.id]}</span>}
          </button>)}
        </nav>
      </div>
    </aside>
    <main className="friends-main compact-content" aria-labelledby="friends-title">
      <header className="friends-main-header">
        <Link to={WORKSPACE_PATHS.friends} replace className="workspace-back chat-icon-button" aria-label={t("Quay lại các mục bạn bè")} onClick={() => setQuery('')}><ActionIcon name="chevron" /></Link>
        <h2 id="friends-title">{title}</h2>
      </header>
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
          {!idleSearch && <p className="friends-results-count" role="status">{searchPending || (model.loading && !isSearch && !isGroups) ? t("Đang tải…")
            : <>{matches.length} {isSearch ? t("kết quả") : isGroups ? t("nhóm") : view === 'all' ? t("bạn bè") : view === 'blocked' ? t("tài khoản đã chặn") : t("lời mời")}{isSearch && <> {t("cho “{#}”", keyword)}</>}</>}</p>}
          {matches.length > 0 ? [...sections].map(([label, users]) => <section className="friends-user-section" key={label}>
            {label && <h3>{label}</h3>}
            <div className="friends-user-list">
              {users.map((user) => isGroups ? <article key={user.id} className="friends-card">
                <button type="button" className="friends-card-person" onClick={() => onOpenGroup(user)}>
                  <Avatar contact={user} showPresence={false} />
                  <span className="friends-card-copy">
                    <strong>{user.nickname || user.name}</strong>
                    <span className="friends-card-username">{user.memberCount ?? (user.members?.length ?? 0) + 1}{t(" thành viên")}</span>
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
          </section>) : !idleSearch && !searchPending && !serverResults?.error && !(model.loading && !isSearch && !isGroups) && <div className="friends-empty-state">
            <span className="friends-empty-icon"><FriendIcon name={isSearch ? 'search' : view === 'all' ? 'users' : view} /></span>
            <h3>{t(emptyTitle)}</h3><p>{t(emptyDescription)}</p>
            {view === 'all' && !query && <button type="button" className="friends-button friends-button-primary" onClick={() => changeView('search')}>{t("Tìm bạn")}</button>}
          </div>}
          {serverResults.error && <p className="friends-recent-empty" role="alert">{serverResults.error}</p>}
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
