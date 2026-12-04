import { useEffect, useRef } from 'react';
import { translateWorkspace as t } from '../workspaceLanguage.js';
import ActionIcon from './ConversationActionIcon.jsx';

export default function WorkspaceNotices({ items, onUndo, inProfile = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const container = ref.current;
    if (inProfile && !container.matches(':popover-open')) container.showPopover();
  }, [inProfile]);

  return <div ref={ref} popover={inProfile ? 'manual' : undefined}
    className={`chat-sidebar-notices${inProfile ? ' chat-profile-notices' : ''}`} aria-live="polite">
    {items.map((item) => <div key={`${item.id}:${item.expiresAt}`} className="chat-sidebar-notice"
      style={{ '--chat-notice-duration': `${item.duration}ms` }}>
      <span className="chat-sidebar-notice-icon"><ActionIcon name={item.icon} /></span>
      <span className="chat-sidebar-notice-text">{item.text}</span>
      {item.canUndo && <button type="button" onClick={() => onUndo(item.id)}>{t("Hoàn tác")}</button>}
    </div>)}
  </div>;
}
