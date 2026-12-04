import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useState } from 'react';
import { getConversationSenders, messageExcerpt, messageMatches } from '../chatModel.js';
import { Avatar } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';
import ConversationFilters, { ConversationSearchField, dateKey, emptyDateFilter, matchesDateFilter } from './ConversationFilters.jsx';

export default function ConversationSearch({ active, history, profile, query, onQuery, onClose, onSelect }) {
  const [sender, setSender] = useState('');
  const [dateFilter, setDateFilter] = useState(emptyDateFilter);
  const { options: senderOptions, getSender } = getConversationSenders(active, profile, history);
  const hasFilter = Boolean(query.trim() || sender || dateFilter.from || dateFilter.to);
  const matches = hasFilter ? history.filter((message) => {
    if (message.recalled || (query.trim() && !messageMatches(message, query))) return false;
    if (sender && getSender(message).key !== sender) return false;
    return matchesDateFilter(message.createdAt, dateFilter);
  }).reverse() : [];

  return <aside className="chat-side-panel chat-search-panel" aria-label={t("Tìm kiếm trong trò chuyện")}>
    <header className="chat-panel-heading">
      <h2>{t("Tìm kiếm trong trò chuyện")}</h2>
      <button type="button" onClick={onClose} aria-label={t("Đóng tìm kiếm")}>×</button>
    </header>
    <div className="chat-panel-scroll">
      <div className="chat-search-controls">
        <ConversationSearchField value={query} onChange={onQuery} label={t("Từ khóa tìm kiếm tin nhắn")} placeholder={t("Nhập từ khóa để tìm kiếm")} autoFocus />
        <ConversationFilters sender={sender} senderOptions={senderOptions} onSenderChange={setSender}
          dateFilter={dateFilter} onDateChange={setDateFilter} onClear={() => { setSender(''); setDateFilter(emptyDateFilter); }} />
      </div>
      {!hasFilter ? <div className="chat-search-empty">
        <div className="chat-search-empty-icon"><ActionIcon name="search" /></div>
        <p>{t("Nhập từ khóa hoặc chọn bộ lọc để tìm tin nhắn và tệp.")}</p>
      </div> : <>
        <p className="chat-search-count" role="status">{matches.length}{t(" kết quả")}</p>
        {matches.length ? <div className="chat-search-result-list">{matches.map((message) => {
          const person = getSender(message);
          const sentAt = new Date(message.createdAt);
          const hasSentDate = message.createdAt && !Number.isNaN(sentAt.getTime());
          return <button type="button" className="chat-search-result" key={message.id} onClick={() => onSelect(message.id)}>
            <Avatar contact={person} showPresence={false} />
            <span className="chat-search-result-content">
              <span className="chat-search-result-heading">
                <strong>{person.name}</strong>
                {hasSentDate && <time dateTime={dateKey(sentAt)}>{sentAt.toLocaleDateString(workspaceLocale())}</time>}
              </span>
              <span className="chat-search-result-excerpt">{messageExcerpt(message)}</span>
            </span>
          </button>;
        })}</div> : <div className="chat-search-empty"><p>{t("Không tìm thấy kết quả phù hợp.")}</p></div>}
      </>}
    </div>
  </aside>;
}
