import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useState } from 'react';
import { muteDeadline, muteOptions } from '../chatModel.js';
import ChatDialog from './ChatDialog.jsx';

export default function MuteConversationDialog({ onClose, onMute }) {
  const [choices] = useState(muteOptions);
  const [selected, setSelected] = useState(null);

  return <ChatDialog title={t("Tắt thông báo")} onClose={onClose}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (selected) onMute(selected.until ?? muteDeadline(selected.hours));
    }}>
      <fieldset className="chat-mute-radio-options">
        <legend>{t("Chọn thời gian tắt thông báo")}</legend>
        {choices.map((option) => <label key={option.label}>
          <input type="radio" className="chat-circle-control" name="mute-duration" checked={selected === option} onChange={() => setSelected(option)} />
          <span>{option.label}{option.detail && <small>{option.detail}</small>}</span>
        </label>)}
      </fieldset>
      <div className="chat-dialog-actions">
        <button type="button" className="chat-dialog-cancel" onClick={onClose}>{t("Hủy")}</button>
        <button type="submit" className="chat-action-primary" disabled={!selected}>{t("Xác nhận")}</button>
      </div>
    </form>
  </ChatDialog>;
}

