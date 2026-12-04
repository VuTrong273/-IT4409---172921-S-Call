import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLanguage } from '../../app/useLanguage.js';
import { translateWorkspace as t } from '../conversations/workspaceLanguage.js';
import { callContactName } from './callModel.js';

export default function useCallWindow(call, { finish, dismiss }) {
  const { language } = useLanguage();
  const windowRef = useRef(null);
  const [container, setContainer] = useState(null);
  const isOpen = Boolean(call);
  const contactName = call ? callContactName(call.person) : '';

  useEffect(() => {
    if (!container) return;
    const popupDocument = container.ownerDocument;
    popupDocument.documentElement.lang = language;
    popupDocument.title = contactName ? `S-Call – ${contactName}` : t("Cuộc gọi S-Call");
  }, [container, contactName, language]);

  const handleClosed = useEffectEvent(() => {
    windowRef.current = null;
    setContainer(null);
    if (call && call.phase !== 'ended') {
      const result = call.phase === 'active' ? 'completed' : call.direction === 'incoming' ? 'declined' : 'cancelled';
      finish(result, call.id);
    }
    dismiss();
  });

  function open(type) {
    const existing = windowRef.current;
    if (existing && !existing.closed) {
      existing.focus();
      return;
    }

    const size = type === 'video' ? 'width=800,height=580' : 'width=460,height=490';
    const popup = window.open('', '_blank', 'popup,' + size);
    if (!popup || popup.closed) return;

    const popupDocument = popup.document;
    popupDocument.title = t("Cuộc gọi S-Call");
    popupDocument.documentElement.lang = language;
    const base = popupDocument.createElement('base');
    base.href = document.baseURI;
    popupDocument.head.append(base);
    for (const stylesheet of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      popupDocument.head.append(popupDocument.importNode(stylesheet, true));
    }

    const root = popupDocument.createElement('main');
    root.className = 'call-window-root';
    popupDocument.body.append(root);
    windowRef.current = popup;
    setContainer(root);
  }

  useEffect(() => {
    if (!container || !isOpen) return;
    const popup = windowRef.current;
    const timer = window.setInterval(() => {
      if (popup === windowRef.current && popup?.closed) handleClosed();
    }, 250);
    return () => window.clearInterval(timer);
  }, [container, isOpen]);

  useEffect(() => {
    if (!isOpen && container) {
      windowRef.current?.close();
      windowRef.current = null;
      setContainer(null);
    }
  }, [isOpen, container]);

  useEffect(() => {
    const close = () => windowRef.current?.close();
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, []);

  return { container, open };
}
