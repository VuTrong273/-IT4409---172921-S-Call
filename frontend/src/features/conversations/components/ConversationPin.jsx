import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import ChatDialog from './ChatDialog.jsx';

const titles = { set: 'Đặt mã PIN', change: 'Đổi mã PIN', disable: 'Tắt khóa PIN', unlock: 'Mở khóa hội thoại' };
const submitLabels = { set: 'Lưu', change: 'Lưu', disable: 'Tắt khóa PIN', unlock: 'Mở khóa' };

function PinInput({ label, value, onChange, inputRef, errorId }) {
  const id = useId();
  return <div className="chat-pin-field">
    <label htmlFor={id}>{t(label)}</label>
    <div className="chat-pin-entry">
      <input id={id} ref={inputRef} className="chat-pin-input" type="password" inputMode="numeric" autoComplete="off"
        value={value} aria-describedby={errorId} aria-invalid={Boolean(errorId)}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 4))} pattern="[0-9]{4}" required />
      <div className="chat-pin-slots" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => <span key={index} className={index === Math.min(value.length, 3) ? 'is-current' : undefined}>
          {value[index] ? '●' : ''}
        </span>)}
      </div>
    </div>
  </div>;
}

export default function ConversationPin({ action, allowPassword, onClose, onSubmit }) {
  const inputRef = useRef(null);
  const passwordId = useId();
  const errorId = useId();
  const [pin, setPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [password, setPassword] = useState('');
  const [usePassword, setUsePassword] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const changing = action === 'change';
  const mode = usePassword ? 'disable' : action;
  const canSwitch = allowPassword && (action === 'unlock' || action === 'disable');
  const valid = usePassword ? password.length > 0 : pin.length === 4 && (!changing || currentPin.length === 4);
  function switchCredential() {
    // Commit the replacement field before the tap ends so mobile can focus it directly.
    flushSync(() => {
      setUsePassword((current) => !current);
      setPin('');
      setPassword('');
      setError('');
    });
    inputRef.current?.focus({ preventScroll: true });
  }

  async function submit(event) {
    event.preventDefault();
    if (!valid || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await onSubmit(usePassword ? { password } : changing ? { currentPin, pin } : { pin });
      if (result) {
        setError(result);
        if (usePassword) setPassword('');
        else if (changing) setCurrentPin('');
        else setPin('');
        inputRef.current?.focus({ preventScroll: true });
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <ChatDialog title={t(titles[mode])} onClose={onClose} initialFocus={inputRef}>
    <form className="chat-pin-form" onSubmit={submit} onChange={() => setError('')}>
      {usePassword ? <div className="chat-pin-field">
        <label htmlFor={passwordId}>{t("Mật khẩu tài khoản")}</label>
        <input id={passwordId} ref={inputRef} className="chat-pin-password" type="password" autoComplete="current-password"
          value={password} onChange={(event) => setPassword(event.target.value)} required
          aria-describedby={error ? errorId : undefined} aria-invalid={Boolean(error)} />
      </div> : <>
        {changing && <PinInput label="Mã PIN hiện tại" value={currentPin} onChange={setCurrentPin}
          inputRef={inputRef} errorId={error ? errorId : undefined} />}
        <PinInput label={changing ? "Mã PIN mới" : "Nhập 4 chữ số"} value={pin} onChange={setPin}
          inputRef={changing ? undefined : inputRef} errorId={!changing && error ? errorId : undefined} />
      </>}
      {canSwitch && <button type="button" className="chat-pin-switch" disabled={busy} onClick={switchCredential}>
        {t(usePassword ? "Dùng mã PIN" : "Quên mã PIN?")}
      </button>}
      {error && <p id={errorId} className="chat-pin-error" role="alert">{error}</p>}
      <div className="chat-dialog-actions">
        <button type="button" className="chat-dialog-cancel" onClick={onClose}>{t("Hủy")}</button>
        <button type="submit" className="chat-action-primary" disabled={busy || !valid}>{t(submitLabels[mode])}</button>
      </div>
    </form>
  </ChatDialog>;
}
