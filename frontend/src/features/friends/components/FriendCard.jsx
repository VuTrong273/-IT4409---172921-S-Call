import { Avatar } from '../../conversations/components/ChatPrimitives.jsx';
import FriendsRowMenu from './FriendsRowMenu.jsx';
import FriendIcon from './FriendIcon.jsx';


export default function FriendCard({ user, onMessage, onProfile, onRename, onSend, onAccept, onReject, onCancel, onUnblock }) {
  const received = user.relationship === 'request_received';
  const sent = user.relationship === 'request_sent';
  const friend = user.relationship === 'friend';

  return <article className="friends-card">
    <button type="button" className="friends-card-person" aria-label={friend ? `Nhắn tin với ${user.displayName}` : `Xem hồ sơ ${user.displayName}`}
      aria-haspopup={friend ? undefined : 'dialog'} onClick={() => (friend ? onMessage : onProfile)(user)}>
      <Avatar contact={user} showPresence={friend} />
      <span className="friends-card-copy">
        <strong>{user.nickname || user.displayName}</strong>
        {user.username && <span className="friends-card-username">@{user.username}</span>}
      </span>
    </button>
    <div className="friends-card-actions">
      {friend && <FriendsRowMenu name={user.displayName} actions={[
        ['person', 'Xem thông tin', () => onProfile(user)],
        ['pencil', 'Đổi biệt danh', () => onRename(user)],
        ['block', 'Chặn người này', () => onProfile(user, 'block')],
        ['trash', 'Xóa kết bạn', () => onProfile(user, 'remove')],
      ]} />}
      {received && <>
        <button type="button" className="friends-button friends-button-primary" onClick={() => onAccept(user)}><FriendIcon name="check" />Chấp nhận<span className="friends-sr-only"> lời mời từ {user.displayName}</span></button>
        <button type="button" className="friends-button friends-button-quiet" onClick={() => onReject(user)}>Từ chối<span className="friends-sr-only"> lời mời từ {user.displayName}</span></button>
      </>}
      {sent && <button type="button" className="friends-button friends-button-quiet" onClick={() => onCancel(user)}>Hủy lời mời<span className="friends-sr-only"> tới {user.displayName}</span></button>}
      {user.relationship === 'none' && <button type="button" className="friends-button friends-button-primary" onClick={() => onSend(user)}><FriendIcon name="plus" />Kết bạn<span className="friends-sr-only"> với {user.displayName}</span></button>}
      {user.relationship === 'blocked' && <button type="button" className="friends-button friends-button-quiet" onClick={onUnblock}>Bỏ chặn<span className="friends-sr-only"> {user.displayName}</span></button>}
    </div>
  </article>;
}
