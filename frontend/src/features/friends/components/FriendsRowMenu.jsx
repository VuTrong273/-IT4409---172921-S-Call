import { translateWorkspace as t } from '../../conversations/workspaceLanguage.js';
import { useId, useRef } from 'react';
import ActionIcon from '../../conversations/components/ConversationActionIcon.jsx';

export default function FriendsRowMenu({ name, actions, triggerLabel = t("Tùy chọn cho {#}", name), triggerClass = 'chat-icon-button friends-card-menu-toggle', children }) {
  const id = useId();
  const trigger = useRef(null);
  const menu = useRef(null);

  function placeMenu(event) {
    if (event.newState !== 'open') return;
    const bounds = trigger.current.getBoundingClientRect();
    const popover = menu.current;
    const top = bounds.bottom + 4 + popover.offsetHeight <= window.innerHeight - 8
      ? bounds.bottom + 4 : bounds.top - popover.offsetHeight - 4;
    popover.style.top = `${Math.max(8, top)}px`;
    popover.style.left = `${Math.max(8, bounds.right - popover.offsetWidth)}px`;
  }

  return <>
    <button ref={trigger} type="button" className={triggerClass} aria-label={triggerLabel} popoverTarget={id}>
      {children ?? <ActionIcon name="more" />}
    </button>
    <div ref={menu} id={id} className="chat-message-popover friends-card-menu" popover="auto" onToggle={placeMenu}>
      {actions.map(([icon, label, run, selected]) => <button key={label} type="button" aria-pressed={selected}
        className={icon === 'block' || icon === 'trash' ? 'chat-details-danger' : undefined} onClick={() => {
          menu.current.hidePopover();
          run();
        }}>{icon && <ActionIcon name={icon} />}{label}{selected && <ActionIcon name="check" />}</button>)}
    </div>
  </>;
}

