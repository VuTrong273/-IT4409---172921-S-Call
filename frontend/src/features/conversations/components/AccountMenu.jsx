import { useId, useRef, useState } from 'react';
import { logoutSession } from '../../../lib/api.js';
import SettingsIcon from '../../settings/components/SettingsIcon.jsx';
import { translateWorkspace as t } from '../workspaceLanguage.js';
import { Avatar } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';

export default function AccountMenu({ profile, onOpenProfile, mobile = false, dark, onToggleTheme }) {
  const menuId = useId();
  const profileButton = useRef(null);
  const profileMenu = useRef(null);
  const [signingOut, setSigningOut] = useState(false);

  function placeProfileMenu(event) {
    if (event.newState !== 'open') return;
    const { right, bottom } = profileButton.current.getBoundingClientRect();
    const { style } = event.currentTarget;
    if (mobile) {
      style.setProperty('--profile-menu-top', `${bottom + 8}px`);
      style.setProperty('--profile-menu-right', `${document.documentElement.clientWidth - right}px`);
    } else {
      style.setProperty('--profile-menu-left', `${right + 8}px`);
      style.setProperty('--profile-menu-bottom', `${window.innerHeight - bottom}px`);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try { await logoutSession(); }
    catch { /* logoutSession clears the local session even if the request fails. */ }
  }

  return <div className={mobile ? 'chat-account chat-account-mobile' : 'chat-account'} onKeyDown={(event) => {
    if (event.key === 'Escape' && profileMenu.current?.matches(':popover-open')) event.stopPropagation();
  }}>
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
      {mobile && <button type="button" onClick={onToggleTheme}>
        <SettingsIcon name={dark ? 'appearance' : 'moon'} />
        {t(dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối")}
      </button>}
      <button type="button" disabled={signingOut} onClick={signOut}>
        <ActionIcon name="leave" />{signingOut ? t("Đang đăng xuất…") : t("Đăng xuất")}
      </button>
    </div>
  </div>;
}
