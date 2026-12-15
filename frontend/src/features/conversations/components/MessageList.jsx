import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Avatar, Icon } from './ChatPrimitives.jsx';
import { AttachmentDownload, AttachmentImage } from './ChatAttachments.jsx';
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
    return <div className="chat-bubble chat-call-event" data-direction={message.callDirection} data-result={message.callResult}>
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
    return <AttachmentDownload className="chat-file" message={message} download={name} aria-label={t("Tải xuống {#}", name)} title={name}>
      <span className="chat-file-icon"><ActionIcon name="file" /></span>
      <span className="chat-file-info"><strong>{name}</strong><small>{attachmentDetails(message)}</small></span>
      <span className="chat-download"><ActionIcon name="download" /></span>
    </AttachmentDownload>;
  }
  if (message.kind === 'image') return <button type="button" className="chat-uploaded-image" onClick={() => onImage(message)} aria-label={t("Xem ảnh {#}", message.name)}><AttachmentImage ref={imageRef} message={message} alt={message.name} /></button>;
  return <p className="chat-bubble">{message.text}{time}</p>;
}

function MessageRow({ active, message, reply, lastPart, avatarContact, onProfile, onImage, onAction, onJump, onCallAgain, canReply, canPin, highlighted, showTime, readers }) {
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
  const mine = message.mine || message.callDirection === 'outgoing';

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
      if (event.pointerType !== 'touch' || event.target.closest('.chat-message-actions, .chat-reaction-picker, .chat-message-avatar')) return;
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
    <div className={`chat-message ${mine ? 'is-mine' : 'is-received'} ${touchOpen ? 'is-touch-active' : ''}`}>
      {avatarContact && (avatarContact.id && onProfile
        ? <button type="button" className="chat-message-avatar chat-profile-avatar-button" aria-haspopup="dialog"
          aria-label={t("Xem hồ sơ {#}", avatarContact.nickname || avatarContact.name || avatarContact.displayName)}
          onClick={() => onProfile(avatarContact)}><Avatar contact={avatarContact} showPresence={false} /></button>
        : <span className="chat-message-avatar"><Avatar contact={avatarContact} showPresence={false} /></span>)}
      <div className="chat-message-content">
        {(message.senderNickname || message.sender) && !message.mine && <small className="chat-sender">{messageSender(message, active)}</small>}
        {message.forwarded && <small className="chat-forwarded-tag"><ActionIcon name="forward" />{t("Tin nhắn chuyển tiếp")}</small>}
        {message.replyToId && (reply
          ? <button type="button" className="chat-message-quote" onClick={() => onJump(reply.id)}><strong>{messageSender(reply, active)}</strong><span>{messageExcerpt(reply)}</span></button>
          : <span className="chat-message-quote">{messageExcerpt()}</span>)}
        <div className="chat-message-line">
          <div className="chat-message-bubble-wrap">
            <MessageContent message={message} onImage={onImage} onCallAgain={onCallAgain} time={timeInBubble ? time : null} imageRef={imageRef} />
            {!message.recalled && message.kind !== 'call' && lastPart && <MessageReaction message={message} onAction={onAction} touchOpen={touchOpen} />}
          </div>
          <MessageActions message={message} onAction={onAction} canReply={canReply} canPin={canPin} imageRef={imageRef} />
        </div>
      </div>
      {(timeBelowBubble || status || readers.length > 0) && <div className="chat-message-meta">
        {timeBelowBubble}
        {readers.length > 0 ? <details className="chat-group-read">
          <summary>{t("{#} người đã xem", readers.length)}</summary>
          <ul>{readers.map((reader) => <li key={reader.id}>{reader.nickname || reader.name}</li>)}</ul>
        </details> : status && <span>{status}</span>}
      </div>}
    </div>
  </div>;
}

export default function MessageList({ active, history, searchOpen, jumpTarget, onJumpComplete, onAction, onJump, onImage, onProfile,
  onCallAgain, canReply, canPin, loadOlder, historyError, typingLabel, typingContacts, unreadMessageId, groupReadCursors }) {
  const logRef = useRef(null);
  const typingRef = useRef(null);
  const unreadDivider = useRef(null);
  const placedUnread = useRef(false);
  const followLatest = useRef(true);
  const previous = useRef(null);
  const [highlight, setHighlight] = useState(null);
  const completeJump = useEffectEvent((target) => onJumpComplete(target));
  const targetLoaded = Boolean(jumpTarget && history.some((message) => message.id === jumpTarget.id));
  const scrollToLatest = useEffectEvent((force = false) => {
    const log = logRef.current;
    if (log && (force || !searchOpen)) log.scrollTop = log.scrollHeight;
  });
  const showTyping = Boolean(typingLabel);
  useEffect(() => {
    const log = logRef.current;
    const indicator = typingRef.current;
    if (showTyping && log && indicator && log.scrollHeight - log.clientHeight - log.scrollTop <= indicator.offsetHeight + 2) {
      scrollToLatest();
    }
  }, [showTyping]);
  useEffect(() => {
    const last = previous.current;
    const log = logRef.current;
    const first = history[0]?.id;
    const latest = history.at(-1)?.id;
    const switching = last?.id !== active.id;
    const appended = latest !== last?.latest && history.length > (last?.length ?? 0);
    const sentMessage = !switching && appended && history.at(-1)?.mine;
    if (switching || !unreadMessageId) placedUnread.current = false;
    if (sentMessage) scrollToLatest(true);
    else if (log && unreadDivider.current && !placedUnread.current) {
      placedUnread.current = true;
      if (!jumpTarget && !searchOpen) {
        log.scrollTop += unreadDivider.current.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
      }
    } else if (switching || (appended && (!last?.latest || followLatest.current))) scrollToLatest();
    else if (log && first !== last.first && history.length > last.length) log.scrollTop += log.scrollHeight - last.height;
    if (log) followLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    previous.current = { id: active.id, length: history.length, first, latest, height: log?.scrollHeight ?? 0 };
  }, [active.id, history.length, unreadMessageId]);
  useEffect(() => {
    if (!jumpTarget || !targetLoaded) return;
    const log = logRef.current;
    const target = document.getElementById(`message-${jumpTarget.id}`);
    if (!target || !log?.contains(target)) return;
    const message = target.getBoundingClientRect();
    log.scrollTop += message.top - log.getBoundingClientRect().top + (message.height - log.clientHeight) / 2;
    setHighlight({ conversationId: active.id, id: jumpTarget.id });
    completeJump(jumpTarget);
  }, [active.id, jumpTarget, targetLoaded]);
  useEffect(() => {
    if (!highlight) return;
    const timeout = setTimeout(() => setHighlight(null), 2200);
    return () => clearTimeout(timeout);
  }, [highlight]);
  const messagesById = new Map(history.map((message) => [message.id, message]));
  const day = (message) => message.createdAt ? new Date(message.createdAt).toLocaleDateString(workspaceLocale()) : t("Hôm nay");
  function sameGroup(first, second) {
    if (!first || !second || [first.kind, second.kind].some((kind) => kind === 'call' || kind === 'system')) return false;
    if (Boolean(first.mine) !== Boolean(second.mine) || first.time !== second.time || day(first) !== day(second)) return false;
    return first.mine || active.type !== 'group' ||
      (first.senderId && second.senderId ? first.senderId === second.senderId : Boolean(first.sender && first.sender === second.sender));
  }
  function senderContact(message) {
    if (active.type !== 'group') return active;
    const member = active.members?.find((person) => message.senderId ? person.id === message.senderId : person.name === message.sender);
    return member ?? { id: message.senderId, name: message.sender || t("Thành viên"), nickname: message.senderNickname, avatarUrl: message.senderAvatarUrl };
  }
  return <div className="chat-message-area">
    <div className="chat-log" ref={logRef} role="log" aria-label={t("Tin nhắn")} aria-live="polite" aria-relevant="additions"
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        followLatest.current = scrollHeight - scrollTop - clientHeight < 48;
        if (scrollTop < 48) loadOlder?.();
      }}>
      {historyError && <p role="alert" className="chat-compose-error">{historyError}</p>}
      {!historyError && history.length === 0 && <div className="chat-conversation-start">
        {onProfile && active.type !== 'group'
          ? <button type="button" className="chat-profile-avatar-button" aria-label={t("Xem hồ sơ {#}", active.nickname || active.name)} aria-haspopup="dialog" onClick={() => onProfile(active)}><Avatar contact={active} /></button>
          : <Avatar contact={active} />}
        <h2>{active.nickname || active.name}</h2><p>{t("Bắt đầu bằng một lời chào.")}</p>
      </div>}
      {history.map((message, index) => {
        const messageDay = day(message);
        const startsGroup = !sameGroup(history[index - 1], message);
        const continuesGroup = sameGroup(message, history[index + 1]);
        const lastPart = history[index + 1]?.serverId !== message.serverId;
        const readers = message.mine && !message.recalled && message.kind !== 'call' && lastPart && groupReadCursors
          ? (active.members ?? []).filter((member) => groupReadCursors[member.id] >= message.serverId
            && (!member.joinedAt || Date.parse(member.joinedAt) <= Date.parse(message.createdAt)))
          : [];

        return <Fragment key={message.id}>
          {(index === 0 || day(history[index - 1]) !== messageDay) && <div className="chat-date-separator"><span>{messageDay}</span></div>}
          {message.id === unreadMessageId && <div className="chat-unread-divider" ref={unreadDivider}><span>{t("Tin nhắn chưa đọc")}</span></div>}
          {message.kind === 'system' ? <div id={`message-${message.id}`} className="chat-date-separator chat-group-event">
            <span>{message.text}</span>
          </div> : <MessageRow active={active} message={message} reply={messagesById.get(message.replyToId) ?? message.reply} lastPart={message.serverId == null || lastPart}
            avatarContact={startsGroup && !message.mine && message.callDirection !== 'outgoing' ? senderContact(message) : undefined} onProfile={onProfile}
            onImage={onImage} onAction={onAction} onJump={onJump} onCallAgain={onCallAgain} canReply={canReply} canPin={canPin}
            highlighted={highlight?.conversationId === active.id && highlight.id === message.id} showTime={!continuesGroup} readers={readers} />}
        </Fragment>;
      })}
    </div>
    <div className="chat-typing-status" ref={typingRef} role="status">
      {showTyping && <>
        <span className="sr-only">{typingLabel}</span>
        <span className="chat-typing-visual" aria-hidden="true">
          <span className="chat-typing-avatars">
            {typingContacts.map((contact) => <Avatar key={contact.id} contact={contact} showPresence={false} />)}
          </span>
          <span className="chat-typing-bubble"><i /><i /><i /></span>
        </span>
      </>}
    </div>
  </div>;
}
