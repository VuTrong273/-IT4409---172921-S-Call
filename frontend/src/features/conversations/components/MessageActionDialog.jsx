import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useRef, useState } from 'react';
import { matchFriend, messageExcerpt } from '../chatModel.js';
import { Avatar } from './ChatPrimitives.jsx';
import { AttachmentImage } from './ChatAttachments.jsx';
import ChatDialog from './ChatDialog.jsx';

export default function MessageActionDialog({ message, contacts, onConfirm, onClose }) {
  const initialFocus = useRef(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = contacts.filter((contact) => matchFriend(contact, normalizedQuery));
  const recipient = contacts.find((contact) => contact.id === selected);
  return <ChatDialog title={t("Chuyển tiếp tin nhắn")} className="chat-message-action-dialog" onClose={onClose} initialFocus={initialFocus}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (recipient) onConfirm(recipient);
    }}>
      <section className="chat-message-forward-preview" aria-label={t("Tin nhắn chuyển tiếp")}>
        {message.kind === 'image'
          ? (message.url ? <AttachmentImage message={message} alt={t("Ảnh đính kèm")} /> : t("Ảnh đính kèm"))
          : messageExcerpt(message)}
      </section>
      <label className="chat-forward-search">{t("Tìm bạn bè")}<input ref={initialFocus} placeholder={t("Nhập tên hoặc tên đăng nhập")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <fieldset className="chat-forward-contacts">
        <legend>{t("Chọn người nhận")}</legend>
        {matches.map((contact) => <label key={contact.id}>
          <input type="radio" name="forward-recipient" checked={selected === contact.id} onChange={() => setSelected(contact.id)} />
          <Avatar contact={contact} showPresence={false} /><span>{contact.name}</span>
        </label>)}
        {!matches.length && <p role="status">{contacts.length ? t("Không tìm thấy bạn bè phù hợp.") : t("Chưa có bạn bè để chuyển tiếp.")}</p>}
      </fieldset>
      {recipient && <p className="chat-forward-recipient">{t("Gửi tới ")}<strong>{recipient.name}</strong></p>}
      <div className="chat-dialog-actions">
        <button type="button" onClick={onClose}>{t("Hủy")}</button>
        <button type="submit" className="chat-action-primary" disabled={!recipient}>{t("Chuyển tiếp")}</button>
      </div>
    </form>
  </ChatDialog>;
}
