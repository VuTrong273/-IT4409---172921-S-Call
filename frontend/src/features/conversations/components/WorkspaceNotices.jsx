import { useEffect, useRef } from 'react';
import { translateWorkspace as t } from '../workspaceLanguage.js';
import ActionIcon from './ConversationActionIcon.jsx';
import { Avatar } from './ChatPrimitives.jsx';

export default function WorkspaceNotices({ items, onUndo, onOpen, onDismiss, inProfile = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const container = ref.current;
    if (inProfile && !container.matches(':popover-open')) container.showPopover();
  }, [inProfile]);

  return <div ref={ref} popover={inProfile ? 'manual' : undefined}
    className={`chat-sidebar-notices${inProfile ? ' chat-profile-notices' : ''}`} aria-live="polite">
    {items.map((item) => <div key={`${item.id}:${item.expiresAt}`} className={`chat-sidebar-notice${item.incoming ? ' chat-incoming-message-notice' : ''}`}
      style={{ '--chat-notice-duration': `${item.duration}ms` }}>
      {item.incoming ? <>
        <button type="button" className="chat-incoming-message-open" onClick={() => onOpen(item)}>
          {item.incoming.avatar ? <Avatar contact={item.incoming.avatar} showPresence={false} />
            : <span className="chat-sidebar-notice-icon"><ActionIcon name={item.icon} /></span>}
          <span className="chat-incoming-message-copy"><strong>{item.incoming.title}</strong><span>{item.text}</span></span>
        </button>
        <button type="button" className="chat-incoming-message-dismiss" onClick={() => onDismiss(item.id)}
          aria-label={t("Đóng thông báo")} title={t("Đóng thông báo")}><ActionIcon name="close" /></button>
      </> : <>
        <span className="chat-sidebar-notice-icon"><ActionIcon name={item.icon} /></span>
        <span className="chat-sidebar-notice-text">{item.text}</span>
        {item.canUndo && <button type="button" onClick={() => onUndo(item.id)}>{t("Hoàn tác")}</button>}
      </>}
    </div>)}
  </div>;
}
