import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useEffect, useId, useRef, useState } from 'react';
import ActionIcon from './ConversationActionIcon.jsx';
import { AttachmentDownload } from './ChatAttachments.jsx';

const reactions = [
  ['👍', 'Thích'], ['❤️', 'Yêu thích'], ['😂', 'Haha'],
  ['😮', 'Bất ngờ'], ['😢', 'Buồn'], ['😡', 'Giận'],
];

export function MessageMenu({ message, onAction, pinnedOnly = false, canPin = true, imageRef }) {
  const id = useId();
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => {
      const menu = menuRef.current;
      if (menu?.matches(':popover-open')) menu.hidePopover();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  function positionMenu(event) {
    const visible = event.newState === 'open';
    setOpen(visible);
    if (!visible) return;
    const menu = menuRef.current;
    const trigger = triggerRef.current.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const below = trigger.bottom + 6;
    const top = below + height <= window.innerHeight - 8 ? below : trigger.top - height - 6;
    menu.style.top = `${Math.max(8, top)}px`;
    const left = pinnedOnly ? trigger.right - width : trigger.left;
    menu.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
    menu.querySelector('button:not(:disabled), a[href]')?.focus({ preventScroll: true });
  }

  function choose(action, detail) {
    menuRef.current.hidePopover();
    onAction(action, message, detail);
  }

  const canChange = !message.recalled && message.kind !== 'call';
  const isImage = message.kind === 'image';
  const isAttachment = isImage || message.kind === 'file';
  const pinLabel = pinnedOnly ? t("Bỏ ghim") : message.pinnedAt ? t("Bỏ ghim tin nhắn") : t("Ghim tin nhắn");
  const menuLabel = pinnedOnly ? t("Tùy chọn tin nhắn ghim") : t("Tùy chọn tin nhắn");
  return <>
    <button ref={triggerRef} type="button" className="chat-message-action" popoverTarget={id} aria-label={menuLabel} title={menuLabel}>
      <ActionIcon name="more" />
    </button>
    <div id={id} ref={menuRef} popover="auto" className="chat-message-popover" onToggle={positionMenu}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        menuRef.current.hidePopover();
        triggerRef.current.focus();
      }}>
      {(pinnedOnly || !isAttachment) && <button type="button" disabled={!canChange || !message.text} onClick={() => choose('copy')}><ActionIcon name="copy" />{t("Sao chép tin nhắn")}</button>}
      {!pinnedOnly && canChange && isImage && message.url &&
        <button type="button" onClick={() => choose('copy-image', imageRef.current)}><ActionIcon name="copy" />{t("Sao chép ảnh")}</button>}
      {!pinnedOnly && canChange && isAttachment && message.url &&
        <AttachmentDownload className="chat-message-download" message={message} download={message.name || t("Tệp đính kèm")} onClick={() => menuRef.current.hidePopover()}>
          <ActionIcon name="download" />{t("Lưu về máy")}
        </AttachmentDownload>}
      {canChange && canPin && <button type="button" onClick={() => choose('pin')}><ActionIcon name={message.pinnedAt ? 'pinOff' : 'pin'} />{pinLabel}</button>}
      {!pinnedOnly && <>
        {canChange && message.mine && <button type="button" className="chat-details-danger" onClick={() => choose('recall')}><ActionIcon name="recall" />{t("Thu hồi")}</button>}
        <button type="button" className="chat-details-danger" onClick={() => choose('delete')}><ActionIcon name="trash" />{t("Chỉ xóa ở phía bạn")}</button>
      </>}
    </div>
  </>;
}

export function MessageReaction({ message, onAction, touchOpen }) {
  const pickerRef = useRef(null);
  const optionsRef = useRef(null);
  const reaction = reactions.find(([emoji]) => emoji === message.reaction);
  // Cảm xúc của mọi người (server gộp theo emoji); bản demo chỉ có cảm xúc của mình
  const summary = message.reactions ?? (message.reaction ? [{ emoji: message.reaction, userIds: [null] }] : []);
  const total = summary.reduce((count, { userIds }) => count + userIds.length, 0);
  const summaryLabel = summary.map(({ emoji, userIds }) => `${emoji} ${userIds.length}`).join(' · ');
  const actionLabel = reaction ? t("Gỡ cảm xúc {#}", t(reaction[1])) : t("Thích");

  function positionReactions() {
    const picker = pickerRef.current;
    const options = optionsRef.current;
    const log = picker?.closest('.chat-log');
    if (!log || !options) return;
    const bounds = log.getBoundingClientRect();
    const anchor = picker.getBoundingClientRect();
    const left = Math.max(bounds.left + 4, Math.min(anchor.left, bounds.right - options.offsetWidth - 4));
    const showAbove = anchor.top - options.offsetHeight >= bounds.top;
    options.style.left = `${left - anchor.left}px`;
    options.style.bottom = showAbove ? '100%' : 'auto';
    options.style.top = showAbove ? 'auto' : '100%';
  }

  useEffect(() => { if (touchOpen) positionReactions(); }, [touchOpen]);

  return <div ref={pickerRef} className="chat-reaction-picker" onPointerEnter={positionReactions} onFocus={positionReactions}>
      <button type="button" className={`chat-message-action chat-reaction-trigger ${total ? 'has-reactions' : ''}`} aria-pressed={Boolean(reaction)}
        aria-label={total ? `${actionLabel} (${summaryLabel})` : actionLabel} title={total ? `${summaryLabel}\n${actionLabel}` : actionLabel}
        onClick={() => onAction('reaction', message, reaction?.[0] ?? '👍')}>
        {total ? <>{summary.slice(0, 3).map(({ emoji }) => <span key={emoji} aria-hidden="true">{emoji}</span>)}
          {total > 1 && <small aria-hidden="true">{total}</small>}</> : <ActionIcon name="thumbsUp" />}
      </button>
      <div ref={optionsRef} className="chat-reaction-options" role="group" aria-label={t("Chọn cảm xúc")}>
        {reactions.map(([emoji, label]) => <button key={emoji} type="button" aria-label={t(label)} title={t(label)}
          aria-pressed={message.reaction === emoji} onClick={() => onAction('reaction', message, emoji)}>{emoji}</button>)}
      </div>
  </div>;
}

export default function MessageActions({ message, onAction, canReply, canPin, imageRef }) {
  const canInteract = !message.recalled && message.kind !== 'call';
  return <div className="chat-message-actions" role="group" aria-label={t("Thao tác tin nhắn")}>
    {canInteract && canReply && <button type="button" className="chat-message-action" title={t("Trả lời")} aria-label={t("Trả lời tin nhắn")} onClick={() => onAction('reply', message)}><ActionIcon name="reply" /></button>}
    {canInteract && <button type="button" className="chat-message-action" title={t("Chuyển tiếp")} aria-label={t("Chuyển tiếp tin nhắn")} onClick={() => onAction('forward', message)}><ActionIcon name="forward" /></button>}
    <MessageMenu message={message} onAction={onAction} canPin={canPin} imageRef={imageRef} />
  </div>;
}
