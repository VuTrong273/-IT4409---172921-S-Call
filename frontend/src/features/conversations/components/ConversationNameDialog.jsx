import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useRef, useState } from 'react';
import ChatDialog from './ChatDialog.jsx';

export default function ConversationNameDialog({ name, nickname = '', isGroup = false, onSave, onClose }) {
  const input = useRef(null);
  const original = (isGroup ? name : nickname) ?? '';
  const [value, setValue] = useState(original);
  const trimmed = value.trim();
  const canSave = trimmed !== original.trim() && (!isGroup || Boolean(trimmed));
  const title = isGroup ? t("Tên nhóm") : t("Biệt danh");

  return <ChatDialog title={title} onClose={onClose} initialFocus={input}>
    <form className="chat-group-form" onSubmit={(event) => {
      event.preventDefault();
      if (canSave) onSave(trimmed);
    }}>
      <input ref={input} aria-label={title} value={value} onChange={(event) => setValue(event.target.value)}
        maxLength={100} placeholder={name} />
      <div className="chat-dialog-actions">
        <button type="button" className="chat-dialog-cancel" onClick={onClose}>{t("Hủy")}</button>
        <button type="submit" className="chat-action-primary" disabled={!canSave}>{t("Lưu")}</button>
      </div>
    </form>
  </ChatDialog>;
}
