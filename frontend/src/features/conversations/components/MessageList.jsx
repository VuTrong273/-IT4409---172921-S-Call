import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Avatar, Icon } from './ChatPrimitives.jsx';
import { attachmentDetails, messageExcerpt, messageSender } from '../chatModel.js';
import ActionIcon from './ConversationActionIcon.jsx';
import MessageActions, { MessageReaction } from './MessageActions.jsx';
import { callDirectionLabel, callResultLabel, formatCallElapsed, formatCallTime } from '../../calls/callModel.js';

function MessageContent({ message, onImage, onCallAgain, time, imageRef }) {
  if (message.recalled) return <p className="chat-bubble chat-recalled">{t("Tin nhắn đã được thu hồi")}{time}</p>;
  if (message.kind === 'call') {
    const duration = message.callResult === 'completed'
      ? formatCallElapsed(message.callDuration)
      : message.callResult && callResultLabel({ result: message.callResult, direction: message.callDirection });
    return <div className="chat-bubble chat-call-event" data-direction={message.callDirection}>
      <div className="chat-call-event-summary">
        <span className="chat-call-event-icon" aria-hidden="true">
          <Icon name={message.callType === 'video' ? 'video' : 'phone'} />
          {message.callDirection && <ActionIcon name={message.callDirection === 'incoming' ? 'callIncoming' : 'callOutgoing'} />}
        </span>
        <div className="chat-call-event-detail">
          <strong>{message.callDirection ? callDirectionLabel(message.callType, message.callDirection) : message.text}</strong>
          {duration && <span>{duration}</span>}
        </div>
      </div>
      {onCallAgain && <div className="chat-call-event-footer">
        <button type="button" className="chat-call-event-retry"
          onClick={() => onCallAgain(message.callType ?? 'voice')}>{t("Gọi lại")}</button>
      </div>}
    </div>;
  }
  if (message.kind === 'file') {
    const name = message.name || t("Tệp đính kèm");
    return <a className="chat-file" href={message.url} download={name} aria-label={t("Tải xuống {#}", name)} title={name}>
      <span className="chat-file-icon"><ActionIcon name="file" /></span>
      <span className="chat-file-info"><strong>{name}</strong><small>{attachmentDetails(message)}</small></span>
      <span className="chat-download"><ActionIcon name="download" /></span>
    </a>;
  }
  if (message.kind === 'image') return <button type="button" className="chat-uploaded-image" onClick={() => onImage(message)} aria-label={t("Xem ảnh {#}", message.name)}><img ref={imageRef} src={message.url} alt={message.name} /></button>;
  return <p className="chat-bubble">{message.text}{time}</p>;
}

function MessageRow({ active, message, reply, onImage, onAction, onJump, onCallAgain, canReply, canPin, highlighted, showTime }) {
  const rowRef = useRef(null);
  const imageRef = useRef(null);
  const press = useRef(null);
  const suppressClick = useRef(false);
  const [touchOpen, setTouchOpen] = useState(false);
  const status = message.mine && !message.recalled && { read: t("Đã xem"), sent: t("Đã gửi") }[message.status];
  const timeInBubble = message.recalled || !['call', 'file', 'image'].includes(message.kind);
  const time = showTime && <time dateTime={message.createdAt}
    title={message.callStartedAt ? t("Bắt đầu {#} · Kết thúc {#}", formatCallTime(message.callStartedAt), message.time) : undefined}>{message.time}</time>;
  const timeBelowBubble = timeInBubble ? null : time;

  function stopPress() {
    clearTimeout(press.current?.timer);
    press.current = null;
  }
  useEffect(() => () => { clearTimeout(press.current?.timer); }, []);
  useEffect(() => {
    if (!touchOpen) return;
    const dismiss = (event) => {
      if (!rowRef.current?.contains(event.target)) setTouchOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [touchOpen]);

  return <div id={`message-${message.id}`} ref={rowRef} className={`chat-message-block ${highlighted ? 'chat-jump-target' : ''}`}
    onPointerDown={(event) => {
      suppressClick.current = false;
      if (event.pointerType !== 'touch' || event.target.closest('.chat-message-actions, .chat-reaction-picker')) return;
      stopPress();
      press.current = { x: event.clientX, y: event.clientY, timer: setTimeout(() => {
        suppressClick.current = true;
        setTouchOpen(true);
      }, 500) };
    }}
    onPointerMove={(event) => {
      if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 12) stopPress();
    }}
    onPointerUp={stopPress} onPointerCancel={stopPress}
    onContextMenu={(event) => { if (touchOpen || press.current) event.preventDefault(); }}
    onClickCapture={(event) => {
      if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; }
    }}>
    <div className={`chat-message ${message.mine || message.callDirection === 'outgoing' ? 'is-mine' : ''} ${touchOpen ? 'is-touch-active' : ''}`}>
      <div className="chat-message-content">
        {message.sender && !message.mine && <small className="chat-sender">{message.sender}</small>}
        {message.forwarded && <small className="chat-forwarded-tag"><ActionIcon name="forward" />{t("Tin nhắn chuyển tiếp")}</small>}
        {message.replyToId && (reply
          ? <button type="button" className="chat-message-quote" onClick={() => onJump(reply.id)}><strong>{messageSender(reply, active)}</strong><span>{messageExcerpt(reply)}</span></button>
          : <span className="chat-message-quote">{messageExcerpt()}</span>)}
        <div className="chat-message-line">
          <div className="chat-message-bubble-wrap">
            <MessageContent message={message} onImage={onImage} onCallAgain={onCallAgain} time={timeInBubble ? time : null} imageRef={imageRef} />
            {!message.recalled && message.kind !== 'call' && <MessageReaction message={message} onAction={onAction} touchOpen={touchOpen} />}
          </div>
          <MessageActions message={message} onAction={onAction} canReply={canReply} canPin={canPin} imageRef={imageRef} />
        </div>
      </div>
      {(timeBelowBubble || status) && <div className="chat-message-meta">
        {timeBelowBubble}
        {status && <span>{status}</span>}
      </div>}
    </div>
  </div>;
}

export default function MessageList({ active, history, searchOpen, jumpTarget, onAction, onJump, onImage, onProfile, onCallAgain, canReply, canPin }) {
  const logRef = useRef(null);
  const previous = useRef(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const scrollToLatest = useEffectEvent(() => {
    const log = logRef.current;
    if (log && !searchOpen) log.scrollTop = log.scrollHeight;
  });
  useEffect(() => {
    const last = previous.current;
    if (last?.id !== active.id || history.length > last.length) scrollToLatest();
    previous.current = { id: active.id, length: history.length };
  }, [active.id, history.length]);
  useEffect(() => {
    const log = logRef.current;
    const target = jumpTarget && document.getElementById(`message-${jumpTarget.id}`);
    if (!target || !log?.contains(target)) { setHighlightedId(null); return; }
    const message = target.getBoundingClientRect();
    log.scrollTop += message.top - log.getBoundingClientRect().top + (message.height - log.clientHeight) / 2;
    setHighlightedId(jumpTarget.id);
    const timeout = setTimeout(() => setHighlightedId(null), 2200);
    return () => clearTimeout(timeout);
  }, [jumpTarget]);
  const messagesById = new Map(history.map((message) => [message.id, message]));
  const day = (message) => message.createdAt ? new Date(message.createdAt).toLocaleDateString(workspaceLocale()) : t("Hôm nay");
  return <div className="chat-message-area">
    <div className="chat-log" ref={logRef} role="log" aria-label={t("Tin nhắn")} aria-live="polite" aria-relevant="additions">
      {history.length === 0 && <div className="chat-conversation-start">
        {onProfile && active.type !== 'group'
          ? <button type="button" className="chat-profile-avatar-button" aria-label={t("Xem hồ sơ {#}", active.nickname || active.name)} aria-haspopup="dialog" onClick={() => onProfile(active)}><Avatar contact={active} /></button>
          : <Avatar contact={active} />}
        <h2>{active.nickname || active.name}</h2><p>{t("Bắt đầu bằng một lời chào.")}</p>
      </div>}
      {history.map((message, index) => {
        const next = history[index + 1];
        const messageDay = day(message);
        const sameSender = next && Boolean(next.mine) === Boolean(message.mine)
          && (message.mine || ((active.type !== 'group' || message.sender) && next.sender === message.sender));
        const continuesGroup = sameSender && message.kind !== 'call' && next.kind !== 'call'
          && next.time === message.time && day(next) === messageDay;

        return <Fragment key={message.id}>
          {(index === 0 || day(history[index - 1]) !== messageDay) && <div className="chat-date-separator"><span>{messageDay}</span></div>}
          <MessageRow active={active} message={message} reply={messagesById.get(message.replyToId)}
            onImage={onImage} onAction={onAction} onJump={onJump} onCallAgain={onCallAgain} canReply={canReply} canPin={canPin}
            highlighted={highlightedId === message.id} showTime={!continuesGroup} />
        </Fragment>;
      })}
    </div>
  </div>;
}
