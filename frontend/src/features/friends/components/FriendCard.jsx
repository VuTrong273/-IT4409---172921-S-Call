import { translateWorkspace as t } from '../../conversations/workspaceLanguage.js';
import { Avatar } from '../../conversations/components/ChatPrimitives.jsx';
import FriendsRowMenu from './FriendsRowMenu.jsx';


export default function FriendCard({ user, onMessage, onProfile, onRename, onSend, onAccept, onReject, onCancel, onUnblock }) {
  const received = user.relationship === 'request_received';
  const sent = user.relationship === 'request_sent';
  const friend = user.relationship === 'friend';

  return <article className="friends-card">
    <button type="button" className="friends-card-person" aria-label={friend ? t("Nhắn tin với {#}", user.displayName) : t("Xem hồ sơ {#}", user.displayName)}
      aria-haspopup={friend ? undefined : 'dialog'} onClick={() => (friend ? onMessage : onProfile)(user)}>
      <Avatar contact={user} showPresence={friend} />
      <span className="friends-card-copy">
        <strong>{user.nickname || user.displayName}</strong>
        {user.username && <span className="friends-card-username">@{user.username}</span>}
      </span>
    </button>
    <div className={received ? 'friends-card-actions friends-request-actions' : 'friends-card-actions'}>
      {friend && <FriendsRowMenu name={user.displayName} actions={[
        ['person', t("Xem thông tin"), () => onProfile(user)],
        ['pencil', t("Đổi biệt danh"), () => onRename(user)],
        ['block', t("Chặn người này"), () => onProfile(user, 'block')],
        ['trash', t("Xóa kết bạn"), () => onProfile(user, 'remove')],
      ]} />}
      {received && <>
        <button type="button" className="friends-button friends-button-primary" onClick={() => onAccept(user)}>{t("Chấp nhận")}<span className="friends-sr-only">{t(" lời mời từ ")}{user.displayName}</span></button>
        <button type="button" className="friends-button friends-button-quiet" onClick={() => onReject(user)}>{t("Từ chối")}<span className="friends-sr-only">{t(" lời mời từ ")}{user.displayName}</span></button>
      </>}
      {sent && <button type="button" className="friends-button friends-button-quiet" onClick={() => onCancel(user)}>{t("Hủy lời mời")}<span className="friends-sr-only">{t(" tới ")}{user.displayName}</span></button>}
      {user.relationship === 'none' && <button type="button" className="friends-button friends-button-primary" onClick={() => onSend(user)}>{t("Kết bạn")}<span className="friends-sr-only">{t(" với ")}{user.displayName}</span></button>}
      {user.relationship === 'blocked' && <button type="button" className="friends-button friends-button-quiet" onClick={onUnblock}>{t("Bỏ chặn")}<span className="friends-sr-only"> {user.displayName}</span></button>}
    </div>
  </article>;
}
