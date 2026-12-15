import { useEffect, useRef, useState } from 'react';
import { isValidNewPassword, isValidUsername, usernamePattern } from '../../lib/authValidation.js';
import ChatDialog from '../conversations/components/ChatDialog.jsx';
import { Avatar } from '../conversations/components/ChatPrimitives.jsx';
import AccountStatus from './AccountStatus.jsx';
import { adminLocale, formatDate, requestError, roleName, tr } from './adminPresentation.js';

function AccountDetails({ user, client }) {
  const [details, setDetails] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    client.user(user.id, controller.signal).then((data) => {
      if (!controller.signal.aborted) setDetails(data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [client, user.id]);
  const account = details ?? user;
  const bio = account.bio?.trim();
  const banReason = account.banReason?.trim();
  const gender = { male: tr('Nam', 'Male'), female: tr('Nữ', 'Female'), other: tr('Khác', 'Other') }[account.gender];
  const birthday = account.dateOfBirth && new Date(account.dateOfBirth).toLocaleDateString(adminLocale(), { dateStyle: 'medium', timeZone: 'UTC' });
  return <>
    <div className="admin-account-summary">
      <Avatar contact={account} showPresence={false} />
      <div className="admin-account-summary-text">
        <strong>{account.displayName || account.username || tr('Tài khoản', 'Account')}</strong>
        {account.username && <span>@{account.username}</span>}
      </div>
      <AccountStatus user={account} short />
    </div>
    <section className="admin-account-section">
      <h3>{tr('Thông tin chung', 'General information')}</h3>
      <dl className="admin-detail-grid">
        <div><dt>Email</dt><dd>{account.email || '—'}</dd></div>
        <div><dt>{tr('Vai trò', 'Role')}</dt><dd>{roleName(account.role) || '—'}</dd></div>
        <div><dt>{tr('Ngày tạo', 'Created')}</dt><dd>{account.createdAt ? <time dateTime={account.createdAt}>{formatDate(account.createdAt)}</time> : '—'}</dd></div>
        <div><dt>{tr('Giới tính', 'Gender')}</dt><dd>{gender || '—'}</dd></div>
        <div><dt>{tr('Ngày sinh', 'Date of birth')}</dt><dd>{birthday || '—'}</dd></div>
        <div><dt>{tr('Số điện thoại', 'Phone number')}</dt><dd>{account.phoneNumber || '—'}</dd></div>
        {bio && <div><dt>{tr('Giới thiệu', 'Bio')}</dt><dd className="admin-account-note">{bio}</dd></div>}
      </dl>
    </section>
    <section className="admin-account-section">
      <h3>{tr('Hoạt động gần đây', 'Recent activity')}</h3>
      {account.isOnline ? <p className="admin-account-online"><i aria-hidden="true" />{tr('Đang trực tuyến', 'Online now')}</p> : <dl className="admin-detail-grid">
        <div><dt>{tr('Truy cập lần cuối', 'Last seen')}</dt><dd>{account.lastSeenAt ? <time dateTime={account.lastSeenAt}>{formatDate(account.lastSeenAt, true)}</time> : '—'}</dd></div>
      </dl>}
    </section>
    {(account.bannedAt || banReason || account.deletedAt) && <section className="admin-account-section">
      <h3>{tr('Thông tin khóa và xóa', 'Ban and deletion details')}</h3>
      <dl className="admin-detail-grid">
        {account.bannedAt && <div><dt>{tr('Thời điểm khóa', 'Banned at')}</dt><dd><time dateTime={account.bannedAt}>{formatDate(account.bannedAt, true)}</time></dd></div>}
        {banReason && <div><dt>{tr('Lý do khóa', 'Ban reason')}</dt><dd className="admin-account-note">{banReason}</dd></div>}
        {account.deletedAt && <div><dt>{tr('Thời điểm xóa', 'Deleted at')}</dt><dd><time dateTime={account.deletedAt}>{formatDate(account.deletedAt, true)}</time></dd></div>}
      </dl>
    </section>}
    {error && <p role="alert" className="admin-form-error">{requestError(error)}</p>}
  </>;
}

export default function AdminDialog({ kind, user, client, onClose, onSuccess }) {
  const initialFocus = useRef(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const details = kind === 'details';
  const creating = kind === 'createAdmin';
  const resetting = kind === 'resetPassword';
  const removing = kind === 'deleteUser' || kind === 'deleteAdmin';
  const titles = {
    details: tr('Thông tin tài khoản', 'Account details'),
    createAdmin: tr('Tạo tài khoản Admin', 'Create admin account'),
    resetPassword: tr('Đổi mật khẩu Admin', 'Reset admin password'),
    ban: tr('Khóa tài khoản', 'Ban account'),
    unban: tr('Mở khóa tài khoản', 'Unban account'),
    deleteUser: tr('Xóa tài khoản', 'Delete account'),
    deleteAdmin: tr('Xóa tài khoản Admin', 'Delete admin account'),
  };

  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (creating) {
      body.displayName = body.displayName.trim();
      body.email = body.email.trim();
      body.username = body.username.trim();
      if (!body.displayName || !isValidUsername(body.username)) {
        setError(tr('Kiểm tra lại họ tên và tên đăng nhập.', 'Check the full name and username.'));
        return;
      }
    }
    if ((creating || resetting) && !isValidNewPassword(body.password)) {
      setError(tr('Mật khẩu cần 8–72 ký tự, gồm ít nhất một chữ cái và một chữ số.', 'Use 8–72 characters, including a letter and a digit.'));
      return;
    }
    if (resetting && body.password !== body.confirmPassword) {
      setError(tr('Mật khẩu nhập lại chưa khớp.', 'Passwords do not match.'));
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await client[kind](user?.id, resetting ? { newPassword: body.password } : body);
      onSuccess(kind);
    } catch (failure) {
      setError(requestError(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const description = removing ? tr('Tài khoản sẽ bị xóa và không thể đăng nhập lại.', 'The account will be deleted and can no longer sign in.') :
    kind === 'ban' ? tr('Tài khoản sẽ bị đăng xuất và không thể đăng nhập trong thời gian bị khóa.', 'Active sessions will be ended and sign-in will be blocked.') :
    kind === 'unban' ? tr('Tài khoản sẽ có thể đăng nhập lại.', 'The account will be able to sign in again.') :
    resetting ? tr('Các phiên đăng nhập của Admin này sẽ kết thúc sau khi đổi mật khẩu.', 'This admin’s sessions will end when the password changes.') : '';

  return <ChatDialog title={titles[kind]} className="admin-dialog" onClose={onClose} initialFocus={initialFocus}
    closeDisabled={busy} onCancel={(event) => { if (pending.current) event.preventDefault(); }}>
    {details ? <div className="admin-dialog-body admin-account-details"><AccountDetails user={user} client={client} /></div> :
      <form onSubmit={submit}>
        <div className="admin-dialog-body">
          {user && <p className="admin-dialog-target"><strong>{user.displayName}</strong><span>{user.email}</span></p>}
          {description && <p className="admin-muted">{description}</p>}
          <fieldset className="admin-fields" disabled={busy}>
            {creating && <>
              <label>{tr('Họ và tên', 'Full name')}<input ref={initialFocus} name="displayName" maxLength={100} required /></label>
              <label>{tr('Tên đăng nhập', 'Username')}<input name="username" pattern={usernamePattern} required autoCapitalize="none" /></label>
              <label>Email<input name="email" type="email" maxLength={254} required /></label>
            </>}
            {(creating || resetting) && <label>{resetting ? tr('Mật khẩu mới', 'New password') : tr('Mật khẩu', 'Password')}
              <input ref={resetting ? initialFocus : undefined} name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></label>}
            {resetting && <label>{tr('Nhập lại mật khẩu', 'Confirm password')}<input name="confirmPassword" type="password" autoComplete="new-password" maxLength={72} required /></label>}
            {kind === 'ban' && <label>{tr('Lý do khóa (không bắt buộc)', 'Reason (optional)')}<textarea ref={initialFocus} name="reason" rows={3} maxLength={500} /></label>}
          </fieldset>
          {error && <p role="alert" className="admin-form-error">{error}</p>}
        </div>
        <footer className="admin-dialog-actions">
          <button type="button" className="settings-button settings-button-secondary" disabled={busy} onClick={onClose}>{tr('Hủy', 'Cancel')}</button>
          <button type="submit" className={`settings-button ${removing || kind === 'ban' ? 'settings-button-danger' : 'settings-button-primary'}`} disabled={busy}>
            {busy ? tr('Đang xử lý…', 'Working…') : creating ? tr('Tạo tài khoản', 'Create account') : resetting ? tr('Lưu mật khẩu', 'Save password') : titles[kind]}
          </button>
        </footer>
      </form>}
  </ChatDialog>;
}
