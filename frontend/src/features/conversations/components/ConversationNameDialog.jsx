import { useRef, useState } from 'react';
import ChatDialog from './ChatDialog.jsx';

export default function ConversationNameDialog({ name, nickname = '', isGroup = false, onSave, onClose }) {
  const input = useRef(null);
  const [value, setValue] = useState(isGroup ? name : nickname);
  const title = isGroup ? 'Tên nhóm' : 'Biệt danh';

  return <ChatDialog title={title} onClose={onClose} initialFocus={input}>
    <form className="chat-group-form" onSubmit={(event) => {
      event.preventDefault();
      const trimmed = value.trim();
      if (!isGroup || trimmed) onSave(trimmed);
    }}>
      <input ref={input} aria-label={title} value={value} onChange={(event) => setValue(event.target.value)}
        maxLength={100} placeholder={name} />
      <div className="chat-dialog-actions">
        <button type="button" className="chat-dialog-cancel" onClick={onClose}>Hủy</button>
        <button type="submit" className="chat-action-primary" disabled={isGroup && !value.trim()}>Lưu</button>
      </div>
    </form>
  </ChatDialog>;
}
