import { createContext, useContext, useRef, useState } from 'react';

export const AttachmentAccess = createContext(null);

export function AttachmentImage({ message, onError, ...props }) {
  const access = useContext(AttachmentAccess);
  const requested = useRef(null);
  const [replacement, setReplacement] = useState(null);
  const source = message.url;
  const url = replacement?.source === source ? replacement?.url ?? source : source;

  function refresh(event) {
    onError?.(event);
    if (!access || !message.attachmentId || url !== source || requested.current === source) return;
    requested.current = source;
    access.getUrl(message).then((next) => {
      if (requested.current === source) setReplacement({ source, url: next });
    }).catch(() => {});
  }

  return <img {...props} src={url} onError={refresh} />;
}

export function AttachmentDownload({ message, download, onClick, ...props }) {
  const access = useContext(AttachmentAccess);
  const pending = useRef(false);

  async function downloadFile(event) {
    onClick?.(event);
    if (event.defaultPrevented || !access || !message.attachmentId) return;
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    try {
      const url = await access.getUrl(message, 'attachment');
      const link = document.createElement('a');
      link.href = url;
      link.download = download ?? message.name ?? '';
      link.click();
    } catch (error) {
      access.onDownloadError(error);
    } finally {
      pending.current = false;
    }
  }

  return <a {...props} href={message.url} download={download ?? message.name ?? ''} onClick={downloadFile} />;
}
