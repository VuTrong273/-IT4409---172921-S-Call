import { translateWorkspace as t } from '../workspaceLanguage.js';
import { Avatar, IconButton } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';

export default function ChatHeader({ active, detailsOpen, searchOpen, onBack, backToFriends, onToggleDetails, onToggleSearch, onCall, onProfile }) {
  const name = active.nickname || active.name;
  const isGroup = active.type === 'group';
  const avatarAction = onProfile;
  const searchLabel = t("Tìm trong cuộc trò chuyện");
  return <header className="chat-header">
    <button type="button" className="chat-back chat-icon-button" aria-label={t(backToFriends ? "Quay lại mục bạn bè vừa xem" : "Quay lại danh sách")} onClick={onBack}>
      <ActionIcon name="chevron" />
    </button>
    <div className="chat-recipient">
      {avatarAction ? <button type="button" className="chat-profile-avatar-button" onClick={avatarAction}
        aria-label={isGroup ? t("Thông tin {#}", name) : t("Xem hồ sơ {#}", name)}
        aria-haspopup="dialog">
        <Avatar contact={active} />
      </button> : <Avatar contact={active} />}
      <span><strong>{name}</strong><small>{isGroup ? t("{#} thành viên", active.memberCount ?? (active.members?.length || 0) + 1) : active.isOnline ? t("Đang hoạt động") : t("Ngoại tuyến")}</small></span>
    </div>
    <div className="chat-header-actions">
      {onCall && !isGroup && <><IconButton name="phone" label={t("Gọi thoại")} onClick={() => onCall('voice')} />
      <IconButton name="video" label={t("Gọi video")} onClick={() => onCall('video')} /></>}
      <button type="button" className="chat-icon-button" title={searchLabel} aria-label={searchLabel}
        aria-expanded={searchOpen} onClick={onToggleSearch}><ActionIcon name="search" /></button>
      <button type="button" className="chat-icon-button chat-info-toggle" aria-label={t("Thông tin hội thoại")} aria-expanded={detailsOpen} onClick={onToggleDetails}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg></button>
    </div>
  </header>;
}
