import { useId, useState } from 'react';
import { translateWorkspace as t } from '../workspaceLanguage.js';
import { Avatar } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';

function SenderChoices({ id, sender, options, onSelect }) {
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLocaleLowerCase();
  const matches = [...options.values()].filter((person) => person.name?.toLocaleLowerCase().includes(keyword));

  return <div id={id} className="chat-search-filter-popup chat-sender-popup" aria-label={t("Chọn người gửi")} role="group">
    <div className="chat-panel-search-field">
      <ActionIcon name="search" />
      <input aria-label={t("Tìm người gửi")} placeholder={t("Tìm người gửi")} value={query} onChange={(event) => setQuery(event.target.value)} autoFocus />
    </div>
    <div className="chat-sender-choices">
      {sender && <button type="button" onClick={() => onSelect('')}>{t("Tất cả người gửi")}</button>}
      {matches.map((person) => <button type="button" key={person.key} aria-pressed={sender === person.key} onClick={() => onSelect(person.key)}>
        <Avatar contact={person} showPresence={false} /><span>{person.name}</span>
      </button>)}
      {!matches.length && <p>{t("Không tìm thấy người gửi.")}</p>}
    </div>
  </div>;
}

export default function SenderFilter({ sender, options, open, triggerRef, onToggle, onSelect }) {
  const id = useId();
  return <>
    <button ref={triggerRef} type="button" className="chat-search-filter-trigger" aria-expanded={open}
      aria-pressed={!!sender} aria-controls={open ? id : undefined} onClick={onToggle}>
      <ActionIcon name="person" /><span>{options.get(sender)?.name || t("Người gửi")}</span><ActionIcon name="chevron" />
    </button>
    {open && <SenderChoices id={id} sender={sender} options={options} onSelect={onSelect} />}
  </>;
}
