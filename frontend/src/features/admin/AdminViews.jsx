import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import MenuSelect from '../../components/MenuSelect.jsx';
import { Avatar } from '../conversations/components/ChatPrimitives.jsx';
import ActionIcon from '../conversations/components/ConversationActionIcon.jsx';
import { emptyDateFilter, matchesDateFilter } from '../conversations/components/ConversationFilters.jsx';
import FriendsSearchBar from '../friends/components/FriendsSearchBar.jsx';
import FriendsRowMenu from '../friends/components/FriendsRowMenu.jsx';
import AccountStatus from './AccountStatus.jsx';
import AdminDateFilter, { formatCreationDate } from './AdminDateFilter.jsx';
import { adminLocale, auditActions, formatDate, formatStorageSize, requestError, statusName, tr } from './adminPresentation.js';

const pageSizes = [5, 10, 20];
const recentUserLimit = 5;

function useResource(load, version) {
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ load, version, attempt, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ load, version, attempt, error });
    });
    return () => controller.abort();
  }, [load, version, attempt]);
  const current = result.load === load && result.version === version && result.attempt === attempt;
  return { data: current ? result.data : null, error: current ? result.error : null, loading: !current, retry: () => setAttempt((value) => value + 1) };
}

function ResultState({ result }) {
  if (result.loading) return <p className="admin-empty" role="status">{tr('Đang tải dữ liệu…', 'Loading…')}</p>;
  if (!result.error) return null;
  return <div className="admin-empty" role="alert">
    <p>{requestError(result.error)}</p>
    <button type="button" className="settings-button settings-button-secondary" onClick={result.retry}>{tr('Thử lại', 'Try again')}</button>
  </div>;
}

function PageControls({ data, page, pageSize, setPage, setPageSize }) {
  const numbers = new Intl.NumberFormat(adminLocale());
  const total = data?.totalItems ?? 0;
  const totalPages = data?.totalPages ?? 0;
  const first = total && data?.items.length ? (page - 1) * pageSize + 1 : 0;
  const last = first ? Math.min(first + data.items.length - 1, total) : 0;
  const range = first ? `${numbers.format(first)}–${numbers.format(last)}` : '0';
  const backDisabled = !data || page <= 1 || !totalPages;
  const forwardDisabled = !data || page >= totalPages;
  const sizeOptions = pageSizes.map((value) => ({ value, label: `${value} ${tr('hàng', 'rows')}` }));

  return <nav className="admin-pagination" aria-label={tr('Phân trang', 'Pagination')}>
    <MenuSelect label={tr('Số hàng mỗi trang', 'Rows per page')} options={sizeOptions} value={pageSize} onChange={(value) => {
      setPageSize(value);
      setPage(1);
    }} />
    <div className="admin-page-buttons">
      <button type="button" className="chat-icon-button first" aria-label={tr('Trang đầu', 'First page')} disabled={backDisabled} onClick={() => setPage(1)}><ActionIcon name="pageLast" /></button>
      <button type="button" className="chat-icon-button prev" aria-label={tr('Trang trước', 'Previous page')} disabled={backDisabled} onClick={() => setPage(page - 1)}><ActionIcon name="chevron" /></button>
      <span className="admin-page-range" aria-live="polite">{data ? `${range} ${tr('của', 'of')} ${numbers.format(total)}` : '—'}</span>
      <button type="button" className="chat-icon-button next" aria-label={tr('Trang sau', 'Next page')} disabled={forwardDisabled} onClick={() => setPage(page + 1)}><ActionIcon name="chevron" /></button>
      <button type="button" className="chat-icon-button last" aria-label={tr('Trang cuối', 'Last page')} disabled={forwardDisabled} onClick={() => setPage(totalPages)}><ActionIcon name="pageLast" /></button>
    </div>
  </nav>;
}

async function loadAllAccounts(client, filters, signal) {
  const query = { ...filters, pageSize: 100 };
  const first = await client.users({ ...query, page: 1 }, signal);
  const accounts = new Map(first.items.map((account) => [account.id, account]));
  for (let page = 2; page <= first.totalPages; page++) {
    signal.throwIfAborted();
    const result = await client.users({ ...query, page }, signal);
    for (const account of result.items) accounts.set(account.id, account);
  }
  return [...accounts.values()];
}

async function loadAuditActors(client, signal) {
  const groups = await Promise.all(['admin', 'super_admin'].map((role) =>
    loadAllAccounts(client, { role, sort: 'username' }, signal)));
  return [...new Map(groups.flat().map((account) => [account.id, account])).values()];
}

function AccountIdentity({ user }) {
  return <div className="admin-identity">
    <Avatar contact={user} showPresence={false} />
    <div><strong>{user.displayName}</strong><small>{user.username ? '@' + user.username : '—'}</small></div>
  </div>;
}

function accountGivenName(user) {
  return user.displayName?.trim().split(/\s+/).at(-1) || user.username || '';
}

function accountActions(user, admins, onAction) {
  const details = ['person', tr('Xem chi tiết', 'View details'), () => onAction('details', user)];
  if (user.status === 'deleted') return [details];
  if (admins) return [
    details,
    ['lock', tr('Đổi mật khẩu', 'Reset password'), () => onAction('resetPassword', user)],
    ['trash', tr('Xóa Admin', 'Delete admin'), () => onAction('deleteAdmin', user)],
  ];
  return [
    details,
    user.status === 'banned'
      ? ['unlock', tr('Mở khóa', 'Unban'), () => onAction('unban', user)]
      : ['lock', tr('Khóa', 'Ban'), () => onAction('ban', user)],
    ['trash', tr('Xóa tài khoản', 'Delete account'), () => onAction('deleteUser', user)],
  ];
}

export function AdminOverview({ client, version, onAction }) {
  const load = useCallback((signal) => Promise.all([
    client.stats(signal), client.users({ role: 'user', sort: '-createdAt', page: 1, pageSize: recentUserLimit }, signal),
  ]), [client]);
  const result = useResource(load, version);
  if (!result.data) return <section className="admin-surface"><ResultState result={result} /></section>;
  const [stats, recent] = result.data;
  const numbers = new Intl.NumberFormat(adminLocale());
  const onlineShare = stats.totalUsers ? stats.onlineUsers / stats.totalUsers : 0;
  const onlinePercent = new Intl.NumberFormat(adminLocale(), { style: 'percent' }).format(onlineShare);
  const metrics = [
    ['users', tr('Người dùng', 'Users'), stats.totalUsers],
    ['person', tr('Đang trực tuyến', 'Online now'), `${numbers.format(stats.onlineUsers)}/${numbers.format(stats.totalUsers)}`,
      `${tr('người dùng', 'users')} · ${onlinePercent}`],
    ['group', tr('Nhóm trò chuyện', 'Chat groups'), stats.totalGroups],
    ['message', tr('Tin nhắn', 'Messages'), stats.totalMessages],
    ['file', tr('Tệp đã gửi', 'Shared files'), stats.totalFiles],
    ['archive', tr('Dung lượng lưu trữ', 'Storage used'), formatStorageSize(stats.storageBytes)],
  ];
  return <>
    <div className="admin-metrics">
      {metrics.map(([icon, label, value, description]) => <div className="admin-surface admin-metric" key={label}>
        <span className="admin-metric-icon"><ActionIcon name={icon} /></span>
        <div><h2>{label}</h2><div className="admin-metric-value">
          <strong>{typeof value === 'number' ? numbers.format(value) : value}</strong>
          {description && <span>{description}</span>}
        </div></div>
      </div>)}
    </div>
    <section className="admin-surface admin-recent-section">
      <header className="admin-section-heading"><h2>{tr('Người dùng mới', 'Recent users')}</h2><Link to="/admin/users">{tr('Xem danh sách', 'View users')}</Link></header>
      {recent.items.length ? <>
        <div className="admin-recent-columns" aria-hidden="true">
          <span>{tr('Tài khoản', 'Account')}</span><span>{tr('Ngày tạo', 'Created')}</span><span>{tr('Trạng thái', 'Status')}</span>
        </div>
        <ul className="admin-recent">
          {recent.items.map((user) => <li key={user.id}>
            <button type="button" className="admin-recent-account" onClick={() => onAction('details', user)}><AccountIdentity user={user} /></button>
            <div className="admin-recent-date">
              <span className="sr-only">{tr('Ngày tạo', 'Created')} </span>
              <span className="admin-recent-date-label" aria-hidden="true">{tr('Ngày tạo', 'Created')} </span>
              {user.createdAt ? <time dateTime={user.createdAt}>{formatDate(user.createdAt)}</time> : '—'}
            </div>
            <div className="admin-recent-status"><AccountStatus user={user} /></div>
          </li>)}
        </ul>
      </> : <p className="admin-empty">{tr('Chưa có người dùng.', 'No users yet.')}</p>}
    </section>
  </>;
}

export function AdminAccounts({ client, version, admins, onAction }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('-createdAt');
  const [dateFilter, setDateFilter] = useState(emptyDateFilter);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizes[0]);
  const deferredQuery = useDeferredValue(query);
  const byName = sort !== '-createdAt';
  const { from, to } = dateFilter;
  const hasDate = Boolean(from || to);
  const useLocalPaging = byName || hasDate;
  const requestPage = useLocalPaging ? 1 : page;
  const requestSize = useLocalPaging ? null : pageSize;
  const locale = adminLocale();
  const load = useCallback((signal) => {
    const filters = { q: deferredQuery.trim(), role: admins ? 'admin' : 'user', status, sort: '-createdAt' };
    // The API does not filter by creation date or sort by given name.
    return useLocalPaging ? loadAllAccounts(client, filters, signal) : client.users({ ...filters, page: requestPage, pageSize: requestSize }, signal);
  }, [admins, client, deferredQuery, requestPage, requestSize, status, useLocalPaging]);
  const result = useResource(load, version);
  const matchingAccounts = useMemo(() => {
    if (!useLocalPaging || !result.data) return null;
    const accounts = result.data.filter((account) => matchesDateFilter(account.createdAt, { from, to }));
    if (!byName) return accounts;
    const collator = new Intl.Collator(locale);
    const direction = sort === '-givenName' ? -1 : 1;
    return accounts.sort((first, second) => direction * (
      collator.compare(accountGivenName(first), accountGivenName(second)) ||
      collator.compare(first.displayName || '', second.displayName || '') ||
      collator.compare(first.username || '', second.username || '') || first.id.localeCompare(second.id)
    ));
  }, [byName, from, locale, result.data, sort, to, useLocalPaging]);
  const data = matchingAccounts ? {
    items: matchingAccounts.slice((page - 1) * pageSize, page * pageSize),
    totalItems: matchingAccounts.length,
    totalPages: Math.ceil(matchingAccounts.length / pageSize),
  } : result.data;
  const totalPages = data?.totalPages;
  useEffect(() => {
    if (totalPages != null && page > Math.max(1, totalPages)) setPage(Math.max(1, totalPages));
  }, [totalPages, page]);

  const statusOptions = [{ value: '', label: tr('Tất cả trạng thái', 'All statuses') },
    ...['active', 'deactivated', 'banned', 'deleted'].map((value) => ({ value, label: statusName(value, !admins) }))];
  const sortOptions = [
    { value: '-createdAt', label: tr('Mới nhất', 'Newest') },
    { value: 'givenName', label: 'A–Z' },
    { value: '-givenName', label: 'Z–A' },
  ];
  return <section className="admin-surface">
    <div className={`admin-table-tools admin-account-tools${admins ? '' : ' admin-user-tools'}`}>
      <FriendsSearchBar value={query} placeholder={tr('Tìm theo tên, tên đăng nhập hoặc email', 'Search by name, username, or email')}
        onChange={(value) => { setQuery(value); setPage(1); }} onClear={() => { setQuery(''); setPage(1); }} />
      <MenuSelect label={tr('Lọc theo trạng thái', 'Filter by status')} options={statusOptions} value={status}
        onChange={(value) => { setStatus(value); setPage(1); }} />
      <MenuSelect label={tr('Sắp xếp', 'Sort')} options={sortOptions} value={sort}
        onChange={(value) => { setSort(value); setPage(1); }} />
      {!admins && <AdminDateFilter value={dateFilter} onChange={(value) => { setDateFilter(value); setPage(1); }} />}
    </div>
    <ResultState result={result} />
    {data && (data.items.length ? <div className="admin-table-scroll" tabIndex={0} role="region" aria-label={admins ? tr('Danh sách Admin', 'Admin list') : tr('Danh sách người dùng', 'User list')}>
      <table className="admin-account-table" role="table">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">{tr('Tài khoản', 'Account')}</th><th role="columnheader" scope="col">Email</th>
          <th role="columnheader" scope="col">{admins ? tr('Trạng thái', 'Status') : tr('Trạng thái tài khoản', 'Account status')}</th><th role="columnheader" scope="col">{tr('Ngày tạo', 'Created')}</th>
          <th role="columnheader" scope="col" className="admin-action-column" aria-label={tr('Thao tác', 'Actions')} />
        </tr></thead>
        <tbody role="rowgroup">{data.items.map((user) => <tr key={user.id} role="row">
          <td role="cell"><button type="button" className="admin-account-link" onClick={() => onAction('details', user)}><AccountIdentity user={user} /></button></td>
          <td role="cell">{user.email || '—'}</td>
          <td role="cell"><AccountStatus user={user} short={!admins} /></td>
          <td role="cell">
            <span className="admin-mobile-label" aria-hidden="true">{tr('Ngày tạo', 'Created')}</span>
            {admins ? formatDate(user.createdAt) : formatCreationDate(user.createdAt)}
          </td>
          <td role="cell" className="admin-action-column">
            <FriendsRowMenu name={user.displayName || user.username} triggerClass="chat-icon-button admin-account-menu-toggle"
              actions={accountActions(user, admins, onAction)} />
          </td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="admin-empty">{tr('Không tìm thấy tài khoản phù hợp.', 'No matching accounts.')}</p>)}
    <PageControls data={data} page={page} pageSize={pageSize} setPage={setPage} setPageSize={setPageSize} />
  </section>;
}

export function AdminAudit({ client, version }) {
  const [action, setAction] = useState('');
  const [actorId, setActorId] = useState('');
  const [dateFilter, setDateFilter] = useState(emptyDateFilter);
  const { from, to } = dateFilter;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizes[0]);
  const actions = auditActions();
  const loadActors = useCallback((signal) => loadAuditActors(client, signal), [client]);
  const actors = useResource(loadActors, version);
  const load = useCallback((signal) => client.audit({
    action, actorId, page, pageSize,
    from: from ? new Date(`${from}T00:00:00`).toISOString() : '',
    to: to ? new Date(`${to}T23:59:59.999`).toISOString() : '',
  }, signal), [action, actorId, client, from, page, pageSize, to]);
  const result = useResource(load, version);
  const { data } = result;
  const actionOptions = [{ value: '', label: tr('Mọi thao tác', 'All actions') },
    ...Object.entries(actions).map(([value, label]) => ({ value, label }))];
  const actorOptions = [{ value: '', label: actors.loading ? tr('Đang tải…', 'Loading…') : tr('Tất cả người thực hiện', 'All actors') },
    ...(actors.data ?? []).map((account) => ({
      value: account.id,
      label: account.displayName && account.username ? `${account.displayName} (@${account.username})` : account.displayName || account.username || account.id,
    }))];
  return <section className="admin-surface">
    <div className="admin-table-tools admin-audit-tools">
      <MenuSelect label={tr('Lọc theo thao tác', 'Filter by action')} options={actionOptions} value={action}
        onChange={(value) => { setAction(value); setPage(1); }} />
      <MenuSelect label={tr('Người thực hiện', 'Actor')} options={actorOptions} value={actorId} disabled={actors.loading || Boolean(actors.error)}
        onChange={(value) => { setActorId(value); setPage(1); }} />
      <AdminDateFilter value={dateFilter} label={tr('Thời gian', 'Time')} dialogLabel={tr('Chọn thời gian', 'Choose time')} allowFuture
        onChange={(value) => { setDateFilter(value); setPage(1); }} />
    </div>
    {actors.error && <div className="admin-empty" role="alert">
      <p>{tr('Không tải được danh sách người thực hiện.', 'Could not load the actors.')}</p>
      <button type="button" className="settings-button settings-button-secondary" onClick={actors.retry}>{tr('Thử lại', 'Try again')}</button>
    </div>}
    <ResultState result={result} />
    {data && (data.items.length ? <div className="admin-table-scroll" tabIndex={0} role="region" aria-label={tr('Bảng nhật ký thao tác', 'Audit log table')}>
      <table className="admin-audit-table" role="table">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">{tr('Thao tác', 'Action')}</th><th role="columnheader" scope="col">{tr('Người thực hiện', 'Actor')}</th>
          <th role="columnheader" scope="col">{tr('Đối tượng', 'Target')}</th><th role="columnheader" scope="col">{tr('Thời gian', 'Time')}</th><th role="columnheader" scope="col">IP</th>
        </tr></thead>
        <tbody role="rowgroup">{data.items.map((log) => <tr key={log.id} role="row">
          <td role="cell"><strong>{actions[log.action] ?? log.action}</strong>{log.metadata?.reason && <small className="admin-audit-reason">{log.metadata.reason}</small>}</td>
          <td role="cell"><span className="admin-mobile-label" aria-hidden="true">{tr('Người thực hiện', 'Actor')}</span>{log.actor?.displayName || log.actor?.username || '—'}</td>
          <td role="cell"><span className="admin-mobile-label" aria-hidden="true">{tr('Đối tượng', 'Target')}</span>{log.target?.displayName || log.target?.username || '—'}</td>
          <td role="cell"><span className="admin-mobile-label" aria-hidden="true">{tr('Thời gian', 'Time')}</span>{formatDate(log.createdAt, true)}</td>
          <td role="cell"><span className="admin-mobile-label" aria-hidden="true">IP</span>{log.ipAddress || '—'}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="admin-empty">{tr('Chưa có thao tác phù hợp.', 'No matching activity.')}</p>)}
    <PageControls data={data} page={page} pageSize={pageSize} setPage={setPage} setPageSize={setPageSize} />
  </section>;
}
