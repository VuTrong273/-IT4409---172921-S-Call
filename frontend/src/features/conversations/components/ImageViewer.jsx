import { useEffect, useRef } from 'react';
import ActionIcon from './ConversationActionIcon.jsx';

export default function ImageViewer({ image, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (image && !dialog.open) dialog.showModal();
    if (!image && dialog.open) dialog.close();
  }, [image]);

  const name = image?.name || 'Ảnh đã chia sẻ';
  return <dialog ref={ref} className="chat-image-viewer" onClose={onClose} aria-label="Xem ảnh"
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}>
    {image && <>
      <header>
        <a href={image.url} download={name} aria-label="Tải ảnh xuống" title="Tải ảnh xuống"><ActionIcon name="download" /></a>
        <button type="button" onClick={() => ref.current.close()} aria-label="Đóng ảnh" title="Đóng ảnh" autoFocus><ActionIcon name="close" /></button>
      </header>
      <div className="chat-image-stage"><img src={image.url} alt="Ảnh đính kèm" /></div>
    </>}
  </dialog>;
}
