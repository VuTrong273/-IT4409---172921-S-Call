import { useLayoutEffect, useRef, useState } from 'react';
import { useSettingsLanguage } from '../settingsLanguage.js';
import { Avatar } from '../../conversations/components/ChatPrimitives.jsx';
import ActionIcon from '../../conversations/components/ConversationActionIcon.jsx';
import SettingsSection from './SettingsSection.jsx';

export default function PrivacySettings({ blockedUsers, onUnblock }) {
  const { t } = useSettingsLanguage();
  const [showBlocked, setShowBlocked] = useState(false);
  const listButton = useRef(null);
  const backButton = useRef(null);
  const focusAfterNavigation = useRef(false);

  useLayoutEffect(() => {
    if (!focusAfterNavigation.current) return;
    focusAfterNavigation.current = false;
    const target = showBlocked ? backButton : listButton;
    target.current?.focus({ preventScroll: true });
  }, [showBlocked]);

  function openBlockedList(open) {
    focusAfterNavigation.current = true;
    setShowBlocked(open);
  }

  return <div className="settings-slider" data-detail-open={showBlocked}>
    <div className="settings-slide-track">
      <div className="settings-slide-pane" inert={showBlocked}>
        <div className="settings-scroll">
          <div className="settings-content settings-sections">
            <section className="settings-option-group" aria-labelledby="privacy-heading">
              <h2 id="privacy-heading">{t("Chặn tin nhắn")}</h2>
              <button ref={listButton} type="button" className="settings-option-link" onClick={() => openBlockedList(true)}>
                {t("Danh sách chặn")}<ActionIcon name="chevron" />
              </button>
            </section>
            <SettingsSection id="presence-heading" title={t("Trạng thái hoạt động")}>
              <p className="settings-option-description">{t("Trạng thái được cập nhật theo kết nối của bạn. Hiện chưa hỗ trợ tùy chọn ẩn trạng thái hoạt động.")}</p>
            </SettingsSection>
          </div>
        </div>
      </div>
      <section className="settings-slide-pane" aria-labelledby="blocked-list-heading" inert={!showBlocked}>
        <div className="settings-scroll">
          <div className="settings-content">
            <header className="settings-subpage-header">
              <button ref={backButton} type="button" className="chat-icon-button" aria-label={t("Quay lại quyền riêng tư")} onClick={() => openBlockedList(false)}>
                <ActionIcon name="chevron" />
              </button>
              <h3 id="blocked-list-heading">{t("Danh sách chặn")}</h3>
            </header>
            {blockedUsers.length ? <ul className="settings-blocked-list">
              {blockedUsers.map((user) => <li key={user.id}>
                <Avatar contact={user} showPresence={false} />
                <span className="settings-blocked-name"><strong>{user.displayName}</strong>{user.username && <small>@{user.username}</small>}</span>
                <button type="button" className="settings-button settings-button-secondary" aria-label={`${t("Bỏ chặn")} ${user.displayName}`} onClick={() => onUnblock(user.id)}>{t("Bỏ chặn")}</button>
              </li>)}
            </ul> : <div className="settings-editor">
              <p className="settings-help settings-blocked-empty">{t("Chưa có người đã chặn trong danh sách.")}</p>
            </div>}
          </div>
        </div>
      </section>
    </div>
  </div>;
}
