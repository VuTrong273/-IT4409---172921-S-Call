import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar, Icon, IconButton } from '../conversations/components/ChatPrimitives.jsx';
import { translateWorkspace as t } from '../conversations/workspaceLanguage.js';
import { callContactName, callResultLabel, callTypeLabel, formatCallDuration } from './callModel.js';
import useCallMedia from './useCallMedia.js';
import './CallWorkspace.css';

function CallAction({ children, tone, className = '', ...props }) {
  return <button type="button" className={`call-action ${tone ? 'call-' + tone : ''} ${className}`} {...props}>{children}</button>;
}

const controlPaths = {
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.6 3.1a2 2 0 0 1-.5 1.8L8 9.9a16 16 0 0 0 6.1 6.1l1.3-1.2a2 2 0 0 1 1.8-.5l3.1.6a2 2 0 0 1 1.7 2z',
  hangup: 'M3 16v-3a2 2 0 0 1 .7-1.5 13 13 0 0 1 16.6 0 2 2 0 0 1 .7 1.5v3h-5v-3a10 10 0 0 0-8 0v3z',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-3 0h6',
  camera: 'M3 6h12v12H3zM15 10l6-4v12l-6-4',
  share: 'M8 18H3V4h18v14h-5M12 21V9m-4 4 4-4 4 4',
  close: 'm6 6 12 12M18 6 6 18',
};

function CallControl({ icon, label, off = false, showLabel = false, ...props }) {
  return <CallAction {...props} aria-label={label} title={label}>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={controlPaths[icon]} />
      {off && <path d="m3 3 18 18" />}
    </svg>
    {showLabel && <span>{label}</span>}
  </CallAction>;
}

export function CallPopup({ call, container, dark, ...props }) {
  if (!call) return null;
  const theme = dark ? 'dark' : 'light';
  const mediaWindow = container?.ownerDocument.defaultView ?? window;
  const stage = <CallStage key={call.id} call={call} theme={theme} mediaWindow={mediaWindow} {...props} />;
  return container ? createPortal(stage, container) : <CallDialog call={call} theme={theme} onClose={props.onBack}>{stage}</CallDialog>;
}

function CallDialog({ call, theme, onClose, children }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    dialogRef.current.showModal();
  }, []);

  const incoming = call.phase === 'ringing' && call.direction === 'incoming';
  const outgoingVideo = call.type === 'video' && call.direction === 'outgoing';
  return <dialog ref={dialogRef} className={`call-popup${incoming ? ' call-popup-incoming' : ''}${outgoingVideo ? ' call-popup-outgoing-video' : ''}`} data-call-theme={theme}
    aria-label={incoming ? t("Cuộc gọi đến") : t("Cửa sổ cuộc gọi")}
    onCancel={(event) => {
      event.preventDefault();
      if (call.phase === 'ended') onClose();
    }}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}>
    {children}
  </dialog>;
}

function CallStage({ call, theme, profile, live, mediaWindow, onAccept, onFinish, onToggle, onBack, onRetry }) {
  const active = call.phase === 'active';
  const previewCaller = call.type === 'video' && call.direction === 'outgoing'
    && (call.phase === 'waiting' || call.phase === 'ringing');
  const shareNoteId = useId();
  const preview = useCallMedia(!live && (active || previewCaller), !live && previewCaller, mediaWindow);
  const { camera, screen, pending, error, toggle } = live ? {
    camera: call.camera, screen: call.screen, pending: call.mediaPending, error: call.mediaError, toggle: onToggle,
  } : preview;
  const canShareScreen = Boolean(screen) || typeof mediaWindow.navigator.mediaDevices?.getDisplayMedia === 'function';
  const shareUnavailable = active && !canShareScreen;
  const shareNote = shareUnavailable && t(mediaWindow.isSecureContext
    ? "Trình duyệt không hỗ trợ chia sẻ màn hình."
    : "Chia sẻ màn hình cần kết nối HTTPS.");
  const remoteVideo = call.peerVideo && call.remote?.video;
  const mainVideo = screen || remoteVideo;
  const showLocalPreview = Boolean(previewCaller && camera);
  const showPeerCamera = Boolean(active && remoteVideo && !screen && !call.peerScreen);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (call.phase !== 'active') return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [call.phase]);
  const ringing = call.phase === 'ringing';
  const waiting = call.phase === 'waiting';
  const incoming = ringing && call.direction === 'incoming';
  const video = call.type === 'video' || (active && Boolean(camera || remoteVideo));
  const duration = formatCallDuration(Math.max(0, Math.floor((now - call.connectedAt) / 1000)) || 0);
  if (incoming) return <section className="call-stage call-stage-incoming" data-call-theme={theme} aria-label={t("Cuộc gọi")}>
    <div className="call-incoming-person">
      <h1>{t("Cuộc gọi đến")}</h1>
      <Avatar contact={call.person} showPresence={false} />
      <h2>{callContactName(call.person)}</h2>
    </div>
    <div className="call-incoming-actions">
      <CallControl icon="hangup" label={t("Từ chối")} tone="danger" showLabel onClick={() => onFinish('declined')} />
      <CallControl icon="phone" label={t("Nghe máy")} tone="primary" showLabel onClick={() => onAccept()} />
    </div>
  </section>;

  return <section className="call-stage" data-call-theme={theme} aria-label={t("Cuộc gọi")}>
    {active && call.remote?.audio && <CallAudio stream={call.remote.audio} />}
    <div className={`call-stage-body ${(active && (video || mainVideo)) || showLocalPreview ? 'call-stage-video' : ''} ${active && mainVideo ? 'call-stage-sharing' : ''} ${showLocalPreview ? 'call-stage-preview' : ''} ${showPeerCamera ? 'call-stage-peer-video' : ''}`}>
      <div className="call-person">
        {!(active && mainVideo) && <Avatar contact={call.person} showPresence={false} />}
        <h2>{callContactName(call.person)}</h2>
        <p role="status">{waiting ? t("Đang kết nối…") : ringing ? t("Đang đổ chuông…") : active ? t("Đang gọi") : callResultLabel(call)}</p>
        {active && <time>{duration}</time>}
      </div>
      {active && mainVideo && <CallMediaVideo stream={mainVideo} className="call-shared-screen"
        label={!screen && remoteVideo && !call.peerScreen ? t("Camera đối phương") : t("Màn hình đang chia sẻ")} />}
      {video && (active || showLocalPreview) && <div className="call-self">
        {camera ? <CallMediaVideo stream={camera} className="call-camera-feed" label={t("Camera của bạn")} /> : <Avatar contact={profile} showPresence={false} />}
        <span>{camera ? t("Camera của bạn") : t("Camera đã tắt")}</span>
      </div>}
    </div>
    <footer className="call-stage-footer">
      {(waiting || ringing || active) && <div className="call-controls call-controls-live">
        <CallControl icon="share" className="call-share-control" label={screen ? t("Dừng chia sẻ") : t("Chia sẻ màn hình")}
          tone={screen ? 'primary' : undefined} disabled={!active || !canShareScreen || (pending && !screen)}
          aria-describedby={shareUnavailable ? shareNoteId : undefined} onClick={(event) => toggle('screen', event)} />
        <div className="call-actions call-controls-center">
          <CallControl icon="camera" off={!camera} label={camera ? t("Tắt camera") : t("Bật camera")} disabled={!active || (pending && !camera)} onClick={(event) => toggle('camera', event)} />
          <CallControl icon="hangup" label={active ? t("Kết thúc") : t("Hủy cuộc gọi")} tone="danger" onClick={() => onFinish(active ? 'completed' : 'cancelled')} />
          <CallControl icon="mic" off={!call.mic} label={call.mic ? t("Tắt mic") : t("Bật mic")} disabled={!active} onClick={(event) => onToggle('mic', event)} />
        </div>
      </div>}
      {call.phase === 'ended' && <div className="call-actions call-controls">
        <CallControl icon="close" label={t("Đóng cửa sổ cuộc gọi")} onClick={onBack} />
        <CallControl icon="phone" label={t("Gọi lại")} tone="primary" onClick={onRetry} />
      </div>}
      {shareUnavailable && <p id={shareNoteId} className="call-capability-note">{shareNote}</p>}
      {(active || previewCaller) && error && <p className="call-media-error" role="alert">{t(error)}</p>}
    </footer>
  </section>;
}

function CallMediaVideo({ stream, className, label }) {
  const videoRef = useRef(null);
  useEffect(() => {
    const video = videoRef.current;
    video.srcObject = stream;
    return () => { video.srcObject = null; };
  }, [stream]);
  return <video ref={videoRef} className={className} aria-label={label} autoPlay muted playsInline />;
}

function CallAudio({ stream }) {
  const ref = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const audio = ref.current;
    let active = true;
    audio.srcObject = stream;
    audio.play().catch(() => { if (active) setBlocked(true); });
    return () => { active = false; audio.srcObject = null; };
  }, [stream]);
  return <>
    <audio ref={ref} autoPlay />
    {blocked && <CallAction onClick={() => { ref.current.play().then(() => setBlocked(false), () => {}); }}>{t("Bật âm thanh cuộc gọi")}</CallAction>}
  </>;
}

export function CallHistory({ history, mobileAccount, onRetry }) {
  return <aside className="chat-list-panel call-history" aria-label="Lịch sử cuộc gọi">
    <header className="chat-list-heading"><h1>Cuộc gọi</h1>{mobileAccount}</header>
    <div className="chat-contact-scroll">
      {!history.length && <div className="chat-empty-list"><Icon name="phone" /><h2>Chưa có cuộc gọi</h2><p>Cuộc gọi đã kết thúc sẽ xuất hiện ở đây.</p></div>}
      {history.map((call) => <article key={call.id} className="call-history-row">
        <Avatar contact={call.person} showPresence={false} />
        <div>
          <strong>{callContactName(call.person)}</strong>
          <p>{callTypeLabel(call.type)} {call.direction === 'incoming' ? 'đến' : 'đi'} · {callResultLabel(call)}</p>
          <time dateTime={new Date(call.createdAt).toISOString()}>{new Date(call.createdAt).toLocaleString('vi-VN')}</time>
        </div>
        <IconButton name={call.type === 'video' ? 'video' : 'phone'} label={`Gọi lại ${callContactName(call.person)}`} onClick={() => onRetry(call)} />
      </article>)}
    </div>
  </aside>;
}

export function CallLauncher({ contacts, onCall }) {
  const [selected, setSelected] = useState('');
  const [type, setType] = useState('voice');
  const person = contacts.find((contact) => contact.id === selected) ?? contacts[0];
  return <div className="call-preview">
    <h2>Bắt đầu cuộc gọi</h2>
    <label>Người tham gia
      <select value={person?.id ?? ''} onChange={(event) => setSelected(event.target.value)}>
        {!contacts.length && <option value="">Chưa có bạn bè</option>}
        {contacts.map((contact) => <option key={contact.id} value={contact.id}>{callContactName(contact)}</option>)}
      </select>
    </label>
    <label>Loại cuộc gọi
      <select value={type} onChange={(event) => setType(event.target.value)}>
        <option value="voice">Gọi thoại</option><option value="video">Gọi video</option>
      </select>
    </label>
    <div className="call-actions">
      <CallAction tone="primary" disabled={!person} onClick={() => onCall(person, type)}>{callTypeLabel(type)}</CallAction>
    </div>
  </div>;
}
