import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { messageSender } from '../chatModel.js';
import { Avatar } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';
import { AttachmentDownload, AttachmentImage } from './ChatAttachments.jsx';
import { copyImageToClipboard } from '../chatClipboard.js';

const timeOptions = { hour: '2-digit', minute: '2-digit' };
const dateOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const MAX_ZOOM = 3;

function dateLabel(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  if (date.toDateString() === new Date().toDateString()) return t("Hôm nay");
  return date.toLocaleDateString(workspaceLocale(), dateOptions);
}

function ImageControl({ icon, label, ...props }) {
  return <button type="button" className="chat-image-control" aria-label={label} title={label} {...props}><ActionIcon name={icon} /></button>;
}

export default function ImageViewer({ image, conversation, gallery, profile, onSelect, onClose, onShare, onJump, onRecall, onDelete }) {
  const dialog = useRef(null);
  const stage = useRef(null);
  const stageImage = useRef(null);
  const renderedZoom = useRef(1);
  const pendingZoom = useRef(null);
  const thumbnail = useRef(null);
  const more = useRef(null);
  const menu = useRef(null);
  const menuId = useId();
  const titleId = useId();
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [feedback, setFeedback] = useState('');
  const index = gallery.findIndex((photo) => photo.id === image.id);
  const title = conversation?.nickname || conversation?.name || t("Xem ảnh");
  const senderName = image.id && conversation ? messageSender(image, conversation) : '';
  const senderContact = image.mine ? profile :
    conversation?.type === 'group' ? conversation.members?.find((member) => member.id === image.senderId || member.name === image.sender) :
    conversation;
  const sentDay = dateLabel(image.createdAt);
  const sentTime = sentDay ? new Date(image.createdAt).toLocaleTimeString(workspaceLocale(), timeOptions) : '';
  const downloadName = image.name || 'image';

  useEffect(() => {
    const viewer = dialog.current;
    if (!viewer.open) viewer.showModal();
  }, []);

  useEffect(() => { thumbnail.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [image.id]);

  const changeZoom = useCallback((update, point) => {
    const viewport = stage.current;
    const current = pendingZoom.current?.scale ?? renderedZoom.current;
    const scale = Math.max(1, Math.min(MAX_ZOOM, update(current)));
    if (scale === current) return;
    if (scale === renderedZoom.current) {
      pendingZoom.current = null;
      setZoom(scale);
      return;
    }
    const bounds = viewport.getBoundingClientRect();
    pendingZoom.current = {
      scale,
      x: point ? point.clientX - bounds.left : viewport.clientWidth / 2,
      y: point ? point.clientY - bounds.top : viewport.clientHeight / 2,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    setZoom(scale);
  }, []);

  useLayoutEffect(() => {
    const anchor = pendingZoom.current;
    if (anchor) {
      // Keep the point under the cursor steady as the canvas changes size.
      const ratio = zoom / renderedZoom.current;
      stage.current.scrollLeft = (anchor.left + anchor.x) * ratio - anchor.x;
      stage.current.scrollTop = (anchor.top + anchor.y) * ratio - anchor.y;
      pendingZoom.current = null;
    }
    renderedZoom.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const viewport = stage.current;
    function wheelZoom(event) {
      if (event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      changeZoom((scale) => scale * Math.exp(-event.deltaY * unit * .0015), event);
    }
    viewport.addEventListener('wheel', wheelZoom, { passive: false });
    return () => viewport.removeEventListener('wheel', wheelZoom);
  }, [changeZoom]);

  function select(photo) {
    if (!photo || photo.id === image.id) return;
    pendingZoom.current = null;
    stage.current.scrollTo(0, 0);
    setZoom(1);
    setRotation(0);
    setFeedback('');
    onSelect(photo);
  }

  function placeMenu(event) {
    if (event.newState !== 'open') return;
    const { right, top } = more.current.getBoundingClientRect();
    Object.assign(event.currentTarget.style, { right: `${window.innerWidth - right}px`, bottom: `${window.innerHeight - top + 6}px` });
  }

  async function copyImage() {
    menu.current.hidePopover();
    const copied = await copyImageToClipboard(stageImage.current);
    setFeedback(copied ? t("Đã sao chép ảnh.") : t("Không sao chép được ảnh."));
  }

  function runMenuAction(action) {
    menu.current.hidePopover();
    action();
  }

  return <dialog ref={dialog} className="chat-image-viewer" onClose={onClose} aria-labelledby={titleId}
    onKeyDown={(event) => {
      if (event.key === 'Escape') event.stopPropagation();
      if (menu.current?.matches(':popover-open')) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (index < 0) return;
      event.preventDefault();
      select(gallery[index + (event.key === 'ArrowLeft' ? -1 : 1)]);
    }}>
    <header className="chat-image-header">
      <h2 id={titleId}>{title}</h2>
      <ImageControl icon="close" label={t("Đóng ảnh")} onClick={() => dialog.current.close()} autoFocus />
    </header>
    <div className="chat-image-main">
      <div ref={stage} className="chat-image-stage">
        <div className="chat-image-canvas" style={{ '--photo-zoom': zoom, '--photo-rotation': `${rotation}deg` }} data-sideways={rotation % 180 !== 0}>
          <AttachmentImage ref={stageImage} message={image} alt={t("Ảnh đính kèm")} />
        </div>
        {gallery.length > 1 && <div className="chat-image-navigation">
          <ImageControl icon="chevron" label={t("Ảnh trước")} disabled={index <= 0} onClick={() => select(gallery[index - 1])} />
          <ImageControl icon="chevron" label={t("Ảnh tiếp theo")} disabled={index >= gallery.length - 1} onClick={() => select(gallery[index + 1])} />
        </div>}
      </div>
      {gallery.length > 1 && <aside className="chat-image-thumbnails" aria-label={t("Ảnh đã chia sẻ")}>
        {gallery.map((photo, photoIndex) => {
          const day = dateLabel(photo.createdAt);
          const previousDay = dateLabel(gallery[photoIndex - 1]?.createdAt);
          return <div key={photo.id} className="chat-image-thumbnail-item">
            {day && day !== previousDay && <p>{day}</p>}
            <button type="button" ref={photo.id === image.id ? thumbnail : undefined} aria-current={photo.id === image.id ? 'true' : undefined}
              aria-label={t("Xem ảnh đính kèm {#}", photoIndex + 1)} onClick={() => select(photo)}>
              <AttachmentImage message={photo} alt="" loading="lazy" />
            </button>
          </div>;
        })}
      </aside>}
    </div>
    <footer className="chat-image-toolbar">
      {senderName && <div className="chat-image-sender">
        <Avatar contact={{ ...senderContact, name: senderName }} showPresence={false} />
        <div><strong>{senderName}</strong>{sentTime && <time dateTime={image.createdAt}>{sentTime} · {sentDay}</time>}</div>
      </div>}
      <div className="chat-image-tools">
        <AttachmentDownload className="chat-image-control" message={image} download={downloadName} aria-label={t("Tải ảnh xuống")} title={t("Tải ảnh xuống")}><ActionIcon name="download" /></AttachmentDownload>
        <ImageControl icon="rotate" label={t("Xoay ảnh")} onClick={() => setRotation((angle) => (angle + 90) % 360)} />
        <ImageControl icon="zoomIn" label={t("Phóng to")} disabled={zoom >= MAX_ZOOM} onClick={() => changeZoom((scale) => scale + .25)} />
        <ImageControl icon="zoomOut" label={t("Thu nhỏ ảnh")} disabled={zoom <= 1} onClick={() => changeZoom((scale) => scale - .25)} />
      </div>
      <div className="chat-image-more">
        <button ref={more} type="button" className="chat-image-control" aria-label={t("Tùy chọn ảnh")} title={t("Tùy chọn ảnh")} popoverTarget={menuId}><ActionIcon name="more" /></button>
        <div ref={menu} id={menuId} popover="auto" className="chat-message-popover chat-image-menu" onBeforeToggle={placeMenu}>
          <button type="button" onClick={copyImage}><ActionIcon name="copy" />{t("Sao chép ảnh")}</button>
          {onShare && <button type="button" onClick={() => runMenuAction(onShare)}><ActionIcon name="forward" />{t("Chia sẻ")}</button>}
          {onJump && <button type="button" onClick={() => runMenuAction(onJump)}><ActionIcon name="message" />{t("Xem tin nhắn gốc")}</button>}
          <AttachmentDownload message={image} download={downloadName} onClick={() => menu.current.hidePopover()}><ActionIcon name="download" />{t("Lưu về máy")}</AttachmentDownload>
          {onRecall && <button type="button" className="chat-image-danger" onClick={() => runMenuAction(onRecall)}><ActionIcon name="recall" />{t("Thu hồi")}</button>}
          {onDelete && <button type="button" className="chat-image-danger" onClick={() => runMenuAction(onDelete)}><ActionIcon name="trash" />{t("Chỉ xóa ở phía bạn")}</button>}
        </div>
      </div>
    </footer>
    {feedback && <p className="chat-image-feedback" role="status">{feedback}</p>}
  </dialog>;
}
