import { useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate, NavLink, useLocation } from 'react-router';
import { ADMIN_PATH } from '../../app/workspaceRoutes.js';
import { useLanguage } from '../../app/useLanguage.js';
import LanguageSelect from '../../components/LanguageSelect.jsx';
import useScrollIndicator from '../../components/useScrollIndicator.js';
import { logoutSession } from '../../lib/api.js';
import { isDemoSession } from '../auth/demoAccount.js';
import { Avatar } from '../conversations/components/ChatPrimitives.jsx';
import ChatDialog from '../conversations/components/ChatDialog.jsx';
import ActionIcon from '../conversations/components/ConversationActionIcon.jsx';
import WorkspaceNotices from '../conversations/components/WorkspaceNotices.jsx';
import useWorkspaceSocket from '../conversations/hooks/useWorkspaceSocket.js';
import ChangePasswordForm from '../settings/components/ChangePasswordForm.jsx';
import { ThemeSettings } from '../settings/components/AppearanceSettings.jsx';
import GeneralSettings from '../settings/components/GeneralSettings.jsx';
import SettingsSection from '../settings/components/SettingsSection.jsx';
import SettingsIcon from '../settings/components/SettingsIcon.jsx';
import useAppearance from '../settings/hooks/useAppearance.js';
import AdminDialog from './AdminDialog.jsx';
import { AdminAccounts, AdminAudit, AdminOverview } from './AdminViews.jsx';
import { adminApi } from './adminApi.js';
import { createDemoAdminApi } from './adminDemo.js';
import { roleName, tr } from './adminPresentation.js';
import './AdminWorkspace.css';

const noticeDuration = 4500;

export default function AdminWorkspace({ section, session }) {
  const { language, setLanguage } = useLanguage();
  const { key: locationKey } = useLocation();
  const { theme, dark, setTheme } = useAppearance();
  const showScrollbar = useScrollIndicator();
  const accountMenuId = useId();
  const accountButton = useRef(null);
  const demo = isDemoSession(session);
  const superAdmin = session.user.role === 'super_admin';
  const canChangePassword = !superAdmin && !demo;
  useWorkspaceSocket(!demo);
  const [client] = useState(() => demo ? createDemoAdminApi(session.user) : adminApi);
  const [version, setVersion] = useState(0);
  const [action, setAction] = useState(null);
  const [notice, setNotice] = useState(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const navigation = [
    { key: 'overview', href: ADMIN_PATH, label: tr('Tổng quan', 'Overview'), icon: 'dashboard' },
    { key: 'users', href: `${ADMIN_PATH}/users`, label: tr('Người dùng', 'Users'), icon: 'users' },
    ...(superAdmin ? [
      { key: 'accounts', href: `${ADMIN_PATH}/accounts`, label: tr('Quản lý Admin', 'Admin accounts'), icon: 'shieldCheck' },
      { key: 'audit', href: `${ADMIN_PATH}/audit`, label: tr('Nhật ký thao tác', 'Audit log'), icon: 'file' },
    ] : []),
    { key: 'settings', href: `${ADMIN_PATH}/settings`, label: tr('Cài đặt', 'Settings'), icon: 'settings' },
  ];
  const view = navigation.find((item) => item.key === (section || 'overview'));
  const currentAction = locationKey === action?.locationKey ? action : null;

  useEffect(() => { setAction(null); }, [locationKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), noticeDuration);
    return () => clearTimeout(timer);
  }, [notice]);

  function openAction(kind, user) { setAction({ kind, user, locationKey }); }

  function finishAction(kind) {
    const messages = {
      ban: tr('Đã khóa tài khoản.', 'Account banned.'),
      unban: tr('Đã mở khóa tài khoản.', 'Account unbanned.'),
      deleteUser: tr('Đã xóa tài khoản.', 'Account deleted.'),
      createAdmin: tr('Đã tạo tài khoản Admin.', 'Admin account created.'),
      resetPassword: tr('Đã đổi mật khẩu Admin.', 'Admin password changed.'),
      changeOwnPassword: tr('Đã đổi mật khẩu. Các phiên đăng nhập khác đã kết thúc.', 'Password changed. Other sessions have ended.'),
      deleteAdmin: tr('Đã xóa tài khoản Admin.', 'Admin account deleted.'),
    };
    setAction(null);
    setVersion((value) => value + 1);
    setNotice({ id: kind, text: messages[kind], icon: 'check', duration: noticeDuration, expiresAt: Date.now() + noticeDuration });
  }

  async function signOut() {
    setSigningOut(true);
    try { await logoutSession(); }
    catch { /* The local session is cleared when the request fails. */ }
  }

  function toggleTheme() { setTheme(dark ? 'light' : 'dark'); }

  if (!view) return <Navigate to={ADMIN_PATH} replace />;
  return <div className={`chat-workspace settings-active admin-workspace${dark ? ' chat-dark' : ''}`} lang={language} onScrollCapture={showScrollbar}>
    <aside className="chat-rail admin-rail" aria-label={tr('S-Call và tài khoản', 'S-Call and account')}>
      <Link className="chat-brand" to={ADMIN_PATH} aria-label={tr('S-Call · Tổng quan', 'S-Call · Overview')}>
        <img src="/favicon.svg" alt="" width="44" height="44" />
      </Link>
      <nav className="chat-rail-links" aria-label={tr('Điều hướng quản trị', 'Admin navigation')}>
        {navigation.map((item) => <NavLink key={item.key} to={item.href} end aria-label={item.label} title={item.label}
          className={({ isActive }) => `chat-icon-button chat-rail-link${isActive ? ' is-active' : ''}`}>
          <ActionIcon name={item.icon} />
        </NavLink>)}
      </nav>
    </aside>
    <main className="settings-main" aria-labelledby="admin-title">
      <header className="settings-header admin-page-heading">
        <h1 id="admin-title" className="settings-workspace-title">{view.label}</h1>
        <div className="admin-header-actions">
          {view.key === 'accounts' && <button type="button" className="settings-button settings-button-primary" onClick={() => openAction('createAdmin')}>
            {tr('Tạo tài khoản Admin', 'Create admin account')}</button>}
          <WorkspaceNotices items={notice ? [notice] : []} />
        </div>
        <div className="chat-rail-bottom admin-rail-account">
          <button type="button" className="chat-icon-button chat-theme-switch" role="switch" aria-checked={dark}
            aria-label={tr('Giao diện tối', 'Dark mode')} onClick={toggleTheme}>
            <span className="chat-theme-icon" aria-hidden="true"><SettingsIcon name="appearance" /><SettingsIcon name="moon" /></span>
          </button>
          <button ref={accountButton} type="button" className="chat-profile" popoverTarget={accountMenuId}
            aria-label={tr('Tùy chọn tài khoản', 'Account options')} title={tr('Tùy chọn tài khoản', 'Account options')}>
            <Avatar contact={session.user} showPresence={false} />
          </button>
          <div id={accountMenuId} className="chat-message-popover chat-profile-menu admin-profile-menu" popover="auto"
            onBeforeToggle={(event) => {
              const open = event.newState === 'open';
              setAccountMenuOpen(open);
              if (!open) return;
              const { right, bottom } = accountButton.current.getBoundingClientRect();
              const { style } = event.currentTarget;
              style.setProperty('--profile-menu-left', `${right + 8}px`);
              style.setProperty('--profile-menu-bottom', `${window.innerHeight - bottom}px`);
              style.setProperty('--admin-profile-top', `${bottom + 8}px`);
              style.setProperty('--admin-profile-right', `${Math.max(8, window.innerWidth - right)}px`);
            }}>
            <div className="admin-profile-summary"><strong>{session.user.displayName || session.user.username}</strong><small>{roleName(session.user.role)}</small></div>
            {accountMenuOpen && <div className="admin-profile-language">
              <LanguageSelect label={tr('Ngôn ngữ', 'Language')} value={language} onChange={setLanguage} showLabel />
            </div>}
            <button type="button" className="admin-profile-theme" onClick={toggleTheme}>
              <SettingsIcon name={dark ? 'appearance' : 'moon'} />
              {dark ? tr('Chuyển sang giao diện sáng', 'Switch to light mode') : tr('Chuyển sang giao diện tối', 'Switch to dark mode')}
            </button>
            {canChangePassword && <button type="button" onClick={(event) => {
              event.currentTarget.closest('[popover]')?.hidePopover();
              openAction('changeOwnPassword');
            }}><ActionIcon name="lock" />{tr('Đổi mật khẩu', 'Change password')}</button>}
            <button type="button" onClick={signOut} disabled={signingOut}><ActionIcon name="leave" />
              {signingOut ? tr('Đang đăng xuất…', 'Signing out…') : tr('Đăng xuất', 'Sign out')}
            </button>
          </div>
        </div>
      </header>
      <div className="settings-scroll admin-scroll" key={view.key}>
        {view.key === 'overview' && <AdminOverview client={client} version={version} onAction={openAction} />}
        {(view.key === 'users' || view.key === 'accounts') && <AdminAccounts client={client} version={version} admins={view.key === 'accounts'} onAction={openAction} />}
        {view.key === 'audit' && <AdminAudit client={client} version={version} />}
        {view.key === 'settings' && <div className="settings-content settings-sections">
          <GeneralSettings />
          <ThemeSettings theme={theme} onThemeChange={setTheme} />
          {canChangePassword && <SettingsSection id="admin-security-heading" title={tr('Tài khoản và bảo mật', 'Account and security')}>
            <div className="settings-preference-row settings-row-first">
              <h3>{tr('Mật khẩu', 'Password')}</h3>
              <button type="button" className="settings-button settings-button-secondary" onClick={() => openAction('changeOwnPassword')}>
                {tr('Đổi mật khẩu', 'Change password')}
              </button>
            </div>
          </SettingsSection>}
        </div>}
      </div>
    </main>
    {currentAction?.kind === 'changeOwnPassword'
      ? <ChatDialog title={tr('Đổi mật khẩu', 'Change password')} onClose={() => setAction(null)}>
        <ChangePasswordForm onCancel={() => setAction(null)} onSuccess={() => finishAction('changeOwnPassword')} />
      </ChatDialog>
      : currentAction && <AdminDialog {...currentAction} client={client} onClose={() => setAction(null)} onSuccess={finishAction} />}
  </div>;
}
