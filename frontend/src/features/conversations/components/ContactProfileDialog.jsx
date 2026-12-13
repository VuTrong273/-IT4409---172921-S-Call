import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { AttachmentImage } from './ChatAttachments.jsx';
import { useId, useRef, useState } from 'react';
import { Avatar, Icon } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';
import ChatDialog from './ChatDialog.jsx';
import ProfileForm from '../../profile/components/ProfileForm.jsx';

const genderLabels = new Map([['male', 'Nam'], ['female', 'Nữ'], ['other', 'Khác'], ['nam', 'Nam'], ['nữ', 'Nữ'], ['khác', 'Khác']]);
const birthdayOptions = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' };

export default function ContactProfileDialog({ contact, images, groups, blocked, initialConfirmation, onConnect, onDeclineRequest, onCancelRequest, onCall, onMessage, onImage, onGroup, onToggleBlock, onRemove, onSaveProfile, onClose, feedback }) {
  const cancelRef = useRef(null);
  const responseMenuId = useId();
  const responseButton = useRef(null);
  const responseMenu = useRef(null);
  const [confirmation, setConfirmation] = useState(initialConfirmation ?? null);
  const [outgoing, setOutgoing] = useState(null);
  const trigger = useRef(null);
  const [editing, setEditing] = useState(false);
  const name = contact.displayName || contact.name;
  const hasBio = Boolean(contact.bio?.trim());
  const gender = genderLabels.get(String(contact.gender ?? '').toLocaleLowerCase('vi'));
  const birthday = new Date(contact.dateOfBirth || contact.birthDate || '');
  const birthdayLabel = Number.isNaN(birthday.getTime()) ? t("Chưa cập nhật") : birthday.toLocaleDateString(workspaceLocale(), birthdayOptions);
  const removing = confirmation === 'remove';
  const confirmationTitle = removing ? t("Xóa khỏi danh sách bạn bè?") : t("Chặn tin nhắn và cuộc gọi?");

  function navigate(next, event) {
    if (next) trigger.current = event.currentTarget;
    setOutgoing(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? null : editing);
    setEditing(next);
    if (!next) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function placeResponseMenu(event) {
    if (event.newState !== 'open') return;
    const { left, bottom, width } = responseButton.current.getBoundingClientRect();
    Object.assign(event.currentTarget.style, { left: `${left}px`, top: `${bottom + 4}px`, width: `${width}px` });
  }

  function respond(action) {
    responseMenu.current.hidePopover();
    responseButton.current.focus({ preventScroll: true });
    action();
  }

  const overview = confirmation ? <section className="chat-contact-profile-section">
      <p id="chat-contact-confirmation">{removing
        ? <>{t("Lịch sử trò chuyện với ")}<strong>{name}</strong>{t(" vẫn được giữ sau khi xóa bạn bè.")}</>
        : <>{t("Sau khi chặn ")}<strong>{name}</strong>{t(", hai bạn sẽ không thể nhắn tin hoặc gọi riêng cho nhau. Quan hệ bạn bè và lời mời đang chờ sẽ bị hủy. Lịch sử trò chuyện vẫn được giữ.")}</>}
      </p>
      <div className="chat-dialog-actions">
        <button ref={cancelRef} type="button" className="chat-dialog-cancel" onClick={initialConfirmation ? onClose : () => setConfirmation(null)}>{t("Hủy")}</button>
        <button type="button" className="chat-action-danger" onClick={removing ? onRemove : onToggleBlock}>{removing ? t("Xóa bạn bè") : t("Chặn")}</button>
      </div>
    </section> : <>
      <section className="chat-contact-profile-summary">
        <div className="chat-contact-identity">
          {onSaveProfile ? <div className="profile-avatar-wrap"><Avatar contact={contact} showPresence={false} /><button type="button" className="profile-camera" aria-label={t("Đổi ảnh đại diện")} onClick={(event) => navigate('avatar', event)}><ActionIcon name="camera" /></button></div> : <Avatar contact={contact} showPresence={false} />}
          <div><h3>{name}</h3>{!onSaveProfile && contact.username && <p>@{contact.username}</p>}</div>
          {onSaveProfile && <button type="button" className="profile-pencil" aria-label={t("Chỉnh sửa thông tin cá nhân")} onClick={(event) => navigate('details', event)}><ActionIcon name="pencil" /></button>}
        </div>
        {onMessage && <div className="chat-contact-profile-actions">
          {onCall ? <button type="button" className="chat-dialog-cancel" onClick={onCall}><Icon name="phone" />{t("Gọi điện")}</button>
            : <button ref={responseButton} type="button" className="chat-dialog-cancel"
              popoverTarget={onDeclineRequest ? responseMenuId : undefined} onClick={onDeclineRequest ? undefined : onCancelRequest || onConnect}>
              {onCancelRequest ? t("Hủy lời mời") : onDeclineRequest ? t("Phản hồi") : t("Kết bạn")}
            </button>}
          <button type="button" className="chat-contact-message" onClick={onMessage}><ActionIcon name="message" />{t("Nhắn tin")}</button>
        </div>}
        {onDeclineRequest && <div ref={responseMenu} id={responseMenuId} className="chat-message-popover chat-profile-response-menu"
          popover="auto" role="group" aria-label={t("Phản hồi")} onBeforeToggle={placeResponseMenu}>
          <button type="button" onClick={() => respond(onConnect)}>{t("Chấp nhận")}</button>
          <button type="button" onClick={() => respond(onDeclineRequest)}>{t("Từ chối")}</button>
        </div>}
      </section>
      <section className="chat-contact-profile-section">
        <h3>{t("Thông tin cá nhân")}</h3>
        <dl className="chat-contact-fields">
          <dt>{t("Giới tính")}</dt><dd>{gender ? t(gender) : t("Chưa cập nhật")}</dd>
          <dt>{t("Ngày sinh")}</dt><dd>{birthdayLabel}</dd>
          {onSaveProfile && <><dt>{t("Điện thoại")}</dt><dd>{contact.phoneNumber || contact.phone || t("Chưa cập nhật")}</dd></>}
          {onSaveProfile && contact.email && <><dt>Email</dt><dd>{contact.email}</dd></>}
        </dl>
        {hasBio && <div className="chat-contact-about"><h4>{t("Giới thiệu")}</h4><p className="chat-contact-bio">{contact.bio}</p></div>}
      </section>
      {onSaveProfile && <footer className="profile-own-footer"><button type="button" onClick={(event) => navigate('details', event)}><ActionIcon name="pencil" />{t("Cập nhật")}</button></footer>}
      {images && <section className="chat-contact-profile-section">
        <h3>{t("Ảnh đã chia sẻ")}</h3>
        {images.length ? <div className="chat-shared-images">
          {images.map((image) => <button type="button" key={image.id} aria-label={t("Xem ảnh {#}", image.name)} onClick={() => onImage(image)}>
            <AttachmentImage message={image} alt={image.name} loading="lazy" />
          </button>)}
        </div> : <p className="chat-contact-profile-empty">{t("Chưa có ảnh nào được chia sẻ.")}</p>}
      </section>}
      {groups && <section className="chat-contact-profile-section">
        <h3 className="chat-contact-mutual-heading"><ActionIcon name="users" />{t("Nhóm chung (")}{groups.length})</h3>
        {groups.length > 0 && <ul className="chat-contact-mutual-list">
          {groups.map((group) => <li key={group.id}><button type="button" className="chat-details-command" onClick={() => onGroup(group)}>
            <Avatar contact={group} showPresence={false} /><span>{group.nickname || group.name}</span>
          </button></li>)}
        </ul>}
      </section>}
      {onToggleBlock && <section className="chat-contact-profile-section chat-contact-account-actions" aria-label={t("Thao tác tài khoản")}>
        <button type="button" className={`chat-details-command ${blocked ? '' : 'chat-details-danger'}`} onClick={blocked ? onToggleBlock : () => setConfirmation('block')}>
          <ActionIcon name="block" />{blocked ? t("Bỏ chặn tin nhắn và cuộc gọi") : t("Chặn tin nhắn và cuộc gọi")}
        </button>
        {onRemove && <button type="button" className="chat-details-command chat-details-danger" onClick={() => setConfirmation('remove')}>
          <ActionIcon name="trash" />{t("Xóa khỏi danh sách bạn bè")}</button>}
      </section>}
    </>;

  return <ChatDialog title={confirmation ? confirmationTitle : editing === 'avatar' ? t("Cập nhật ảnh đại diện") : editing ? t("Cập nhật thông tin cá nhân") : t("Thông tin tài khoản")} className={`chat-contact-profile ${onSaveProfile ? 'profile-own' : ''}`}
    onBack={editing ? () => navigate(false) : undefined}
    onClose={onClose} initialFocus={confirmation ? cancelRef : undefined} describedBy={confirmation ? 'chat-contact-confirmation' : undefined}
    onCancel={(event) => {
      if (editing) { event.preventDefault(); navigate(false); return; }
      if (!confirmation || initialConfirmation) return;
      event.preventDefault();
      setConfirmation(null);
    }}>
    {onSaveProfile ? <div className="profile-slides">
      {[false, 'details', 'avatar'].filter((page) => !page || page === editing || page === outgoing).map((page) =>
        <div key={String(page)} data-page={page || 'overview'} inert={page !== editing} className={outgoing === null ? '' :
          `profile-slide ${page === editing ? 'enter' : 'leave'}-${editing ? 'forward' : 'back'}`}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget && page === editing) setOutgoing(null);
          }}>
          {page ? <ProfileForm avatarOnly={page === 'avatar'} profile={contact} onSave={onSaveProfile} onDone={() => navigate(false)} /> : overview}
        </div>)}
    </div> : overview}
    {feedback}
  </ChatDialog>;
}
