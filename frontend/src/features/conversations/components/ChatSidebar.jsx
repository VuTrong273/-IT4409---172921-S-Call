import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useId, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { WORKSPACE_PATHS } from '../../../app/workspaceRoutes.js';
import { logoutSession } from '../../../lib/api.js';
import { asset } from '../chatAssets.js';
import { Avatar, Icon } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';
import SettingsIcon from '../../settings/components/SettingsIcon.jsx';

const navigation = [['chat', 'Tin nhắn', 'tin nhắn chưa đọc'], ['friends', 'Bạn bè', 'lời mời kết bạn đang chờ']];

export default function ChatSidebar({ tab, dark, onTabChange, onToggleTheme, onOpenProfile, profile, unreadMessages, pendingFriendRequests }) {
  const menuId = useId();
  const profileButton = useRef(null);
  const profileMenu = useRef(null);
  const [signingOut, setSigningOut] = useState(false);
  const counts = { chat: unreadMessages, friends: pendingFriendRequests };

  function placeProfileMenu(event) {
    if (event.newState !== 'open') return;
    const { right, bottom } = profileButton.current.getBoundingClientRect();
    event.currentTarget.style.left = `${right + 8}px`;
    event.currentTarget.style.bottom = `${window.innerHeight - bottom}px`;
  }

  async function signOut() {
    setSigningOut(true);
    try { await logoutSession(); }
    catch { /* logoutSession clears the local session even if the request fails. */ }
  }
  return <nav className="chat-rail" aria-label={t("Điều hướng ứng dụng")}>
    <Link className="chat-brand" to="/" aria-label={t("S-Call — Trang chủ")}><img src="/favicon.svg" alt="S-Call" width="44" height="44" /></Link>
    <div className="chat-rail-links">
      {navigation.map(([name, label, countLabel]) => {
        const count = counts[name];
        const accessibleLabel = count > 0 ? `${t(label)}, ${count} ${t(countLabel)}` : t(label);
        return <NavLink
          key={name} to={WORKSPACE_PATHS[name]} title={accessibleLabel} aria-label={accessibleLabel}
          className={`chat-icon-button chat-rail-link ${tab === name ? 'is-active' : ''}`}
          onClick={(event) => { if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) onTabChange(); }}
        >
          <Icon name={name} />
          {count > 0 && <span className="chat-rail-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
        </NavLink>;
      })}
      <img src={asset('31ae3.svg')} alt="" className="chat-rail-divider" />
      <NavLink to={WORKSPACE_PATHS.settings} className={`chat-icon-button ${tab === 'settings' ? 'is-active' : ''}`}
        aria-label={t("Cài đặt")} title={t("Cài đặt")} onClick={onTabChange}><Icon name="settings" /></NavLink>
    </div>
    <div className="chat-rail-bottom" onKeyDown={(event) => {
      if (event.key === 'Escape' && profileMenu.current?.matches(':popover-open')) event.stopPropagation();
    }}>
      <button type="button" className="chat-icon-button chat-theme-switch" role="switch" aria-checked={dark}
        aria-label={t("Giao diện tối")} title={dark ? t("Chuyển sang giao diện sáng") : t("Chuyển sang giao diện tối")} onClick={onToggleTheme}>
        <span className="chat-theme-icon" aria-hidden="true">
          <SettingsIcon name="moon" />
          <SettingsIcon name="appearance" />
        </span>
      </button>
      <button ref={profileButton} type="button" className="chat-profile" aria-label={t("Tùy chọn tài khoản")}
        title={t("Tùy chọn tài khoản")} popoverTarget={menuId}>
        <Avatar contact={profile} />
      </button>
      <div ref={profileMenu} id={menuId} className="chat-message-popover chat-profile-menu"
        popover="auto" role="group" aria-label={t("Tùy chọn tài khoản")} onBeforeToggle={placeProfileMenu}>
        <button type="button" aria-haspopup="dialog" onClick={() => {
          profileMenu.current.hidePopover();
          onOpenProfile();
        }}><ActionIcon name="person" />{t("Hồ sơ của bạn")}</button>
        <button type="button" disabled={signingOut} onClick={signOut}>
          <ActionIcon name="leave" />{signingOut ? t("Đang đăng xuất…") : t("Đăng xuất")}
        </button>
      </div>
    </div>
  </nav>;
}
