import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useEffect, useId, useRef } from 'react';
import ActionIcon from './ConversationActionIcon.jsx';

export default function ChatDialog({ title, className = '', onClose, onCancel, onBack, initialFocus, describedBy, closeDisabled = false, children }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
    (initialFocus?.current ?? closeRef.current)?.focus({ preventScroll: true });
  }, [initialFocus]);

  return <dialog ref={dialogRef} className={`chat-dialog ${className}`} aria-labelledby={titleId}
    aria-describedby={describedBy} onClose={onClose} onCancel={onCancel}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}>
    <header className="chat-dialog-heading">
      {onBack && <button type="button" className="profile-back" aria-label={t("Quay lại hồ sơ")} onClick={onBack}><ActionIcon name="chevron" /></button>}
      <h2 id={titleId}>{title}</h2>
      <button ref={closeRef} type="button" disabled={closeDisabled} aria-label={t("Đóng hộp thoại")} onClick={() => dialogRef.current.close()}>×</button>
    </header>
    {children}
  </dialog>;
}
