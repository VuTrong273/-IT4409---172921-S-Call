import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useRef, useState } from 'react';
import { canUseGroupPermission, isGroupLeader } from '../chatModel.js';
import ChatDialog from './ChatDialog.jsx';
import { Avatar } from './ChatPrimitives.jsx';
import { AttachmentImage } from './ChatAttachments.jsx';
import ActionIcon from './ConversationActionIcon.jsx';

export default function GroupProfileDialog({ group, profile, history, onClose, onMessage, onPanelAction, onAvatar, onMemberProfile, onImage }) {
  const fileInput = useRef(null);
  const [avatarError, setAvatarError] = useState('');
  const name = group.nickname || group.name;
  const members = group.members ?? [];
  const images = history.filter((message) => message.kind === 'image' && message.url && !message.recalled).slice(-3).reverse();
  const canEdit = canUseGroupPermission(group, profile?.id, 'editProfile');
  const isLeader = isGroupLeader(group, profile?.id);

  async function changeAvatar(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) setAvatarError(await onAvatar(file));
  }

  return <ChatDialog title={t("Thông tin nhóm")} className="chat-contact-profile chat-group-profile-dialog" onClose={onClose}>
    <section className="chat-contact-profile-summary">
      <div className="chat-contact-identity">
        <div className="chat-group-profile-avatar">
          <Avatar contact={group} showPresence={false} />
          {canEdit && <>
            <button type="button" className="chat-group-profile-camera" aria-label={t("Đổi ảnh nhóm")} onClick={() => fileInput.current?.click()}>
              <ActionIcon name="camera" />
            </button>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={changeAvatar} />
          </>}
        </div>
        <h3>{name}</h3>
        {canEdit && <button type="button" className="chat-icon-button" aria-label={t("Đổi tên nhóm")} onClick={() => onPanelAction('name')}>
          <ActionIcon name="pencil" />
        </button>}
      </div>
      {avatarError && <p className="chat-compose-error" role="alert">{avatarError}</p>}
      <div className="chat-contact-profile-actions">
        <button type="button" className="chat-contact-message" onClick={onMessage}><ActionIcon name="message" />{t("Nhắn tin")}</button>
      </div>
    </section>
    <section className="chat-contact-profile-section">
      <h3>{t("Thành viên (")}{group.memberCount ?? members.length + 1})</h3>
      <div className="chat-group-profile-members">
        {profile?.id && <button type="button" className="chat-profile-avatar-button" aria-label={t("Xem hồ sơ của tôi")} onClick={() => onMemberProfile(profile)}>
          <Avatar contact={profile} showPresence={false} />
        </button>}
        {members.slice(0, 4).map((member) => <button key={member.id} type="button" className="chat-profile-avatar-button"
          aria-label={t("Xem hồ sơ {#}", member.name)} onClick={() => onMemberProfile(member)}>
          <Avatar contact={member} showPresence={false} />
        </button>)}
        <button type="button" className="chat-group-profile-link" onClick={() => onPanelAction('members')}>{t("Xem tất cả")}</button>
      </div>
    </section>
    <section className="chat-contact-profile-section">
      <h3>{t("Ảnh đã chia sẻ")}</h3>
      {images.length ? <>
        <div className="chat-shared-images">
          {images.map((message) => <button type="button" key={message.id} aria-label={message.name ? t("Xem ảnh {#}", message.name) : t("Xem ảnh")} onClick={() => onImage(message)}>
            <AttachmentImage message={message} alt="" />
          </button>)}
        </div>
        <button type="button" className="chat-group-profile-link" onClick={() => onPanelAction('images')}>{t("Xem tất cả ảnh")}</button>
      </> : <p className="chat-contact-profile-empty">{t("Chưa có ảnh nào được chia sẻ.")}</p>}
    </section>
    <div className="chat-contact-profile-section">
      {isLeader && <button type="button" className="chat-details-command" onClick={() => onPanelAction('manage')}><ActionIcon name="settings" />{t("Quản lý nhóm")}</button>}
      <button type="button" className="chat-details-command chat-details-danger" onClick={() => onPanelAction('leave')}><ActionIcon name="leave" />{t("Rời nhóm")}</button>
    </div>
  </ChatDialog>;
}
