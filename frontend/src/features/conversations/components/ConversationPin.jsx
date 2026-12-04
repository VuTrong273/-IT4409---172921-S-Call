import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useId, useRef, useState } from 'react';
import ChatDialog from './ChatDialog.jsx';

const titles = { set: 'Đặt mã PIN', disable: 'Tắt khóa PIN', unlock: 'Mở khóa hội thoại' };
const submitLabels = { set: 'Lưu', disable: 'Tắt khóa PIN', unlock: 'Mở khóa' };

export default function ConversationPin({ action, onClose, onSubmit }) {
  const inputRef = useRef(null);
  const inputId = useId();
  const errorId = useId();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  function submit(event) {
    event.preventDefault();
    if (pin.length !== 4) return;
    const result = onSubmit(pin);
    if (result) {
      setError(result);
      setPin('');
      inputRef.current.focus();
    }
  }

  return <ChatDialog title={t(titles[action])} onClose={onClose} initialFocus={inputRef}>
    <form className="chat-pin-form" onSubmit={submit}>
      <div className="chat-pin-field">
        <label htmlFor={inputId}>{t("Nhập 4 chữ số")}</label>
        <div className="chat-pin-entry">
          <input id={inputId} ref={inputRef} className="chat-pin-input" type="password" inputMode="numeric" autoComplete="off"
            value={pin} aria-describedby={error ? errorId : undefined} aria-invalid={Boolean(error)}
            onChange={(event) => { setPin(event.target.value.replace(/\D/g, '').slice(0, 4)); setError(''); }}
            pattern="[0-9]{4}" required />
          <div className="chat-pin-slots" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => <span key={index} className={index === Math.min(pin.length, 3) ? 'is-current' : undefined}>
              {pin[index] ? '●' : ''}
            </span>)}
          </div>
        </div>
      </div>
      {error && <p id={errorId} className="chat-pin-error" role="alert">{error}</p>}
      <div className="chat-dialog-actions">
        <button type="button" className="chat-dialog-cancel" onClick={onClose}>{t("Hủy")}</button>
        <button type="submit" className="chat-action-primary" disabled={pin.length !== 4}>{t(submitLabels[action])}</button>
      </div>
    </form>
  </ChatDialog>;
}
