import { Avatar, IconButton } from './ChatPrimitives.jsx';

export default function ChatHeader({ active, detailsOpen, searchOpen, onBack, onToggleDetails, onToggleSearch, onCall, onProfile }) {
  const name = active.nickname || active.name;
  const isGroup = active.type === 'group';
  const avatarAction = onProfile;
  return <header className="chat-header">
    <button type="button" className="chat-back chat-icon-button" aria-label="Quay lại danh sách" onClick={onBack}>←</button>
    <div className="chat-recipient">
      {avatarAction ? <button type="button" className="chat-profile-avatar-button" onClick={avatarAction}
        aria-label={isGroup ? `Thông tin ${name}` : `Xem hồ sơ ${name}`}
        aria-haspopup="dialog">
        <Avatar contact={active} />
      </button> : <Avatar contact={active} />}
      <span><strong>{name}</strong><small>{isGroup ? `${(active.members?.length || 0) + 1} thành viên` : active.isOnline ? 'Đang hoạt động' : 'Ngoại tuyến'}</small></span>
    </div>
    <div className="chat-header-actions">
      {onCall && !isGroup && <><IconButton name="phone" label="Gọi thoại" onClick={() => onCall('voice')} />
      <IconButton name="video" label="Gọi video" onClick={() => onCall('video')} /></>}
      <IconButton name="search" label="Tìm trong cuộc trò chuyện" aria-expanded={searchOpen} onClick={onToggleSearch} />
      <button type="button" className={`chat-icon-button chat-info-toggle ${detailsOpen ? 'is-active' : ''}`} aria-label="Thông tin hội thoại" aria-expanded={detailsOpen} onClick={onToggleDetails}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg></button>
    </div>
  </header>;
}
