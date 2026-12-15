import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { getConversationSenders, messageExcerpt, messageMatches } from '../chatModel.js';
import { Avatar } from './ChatPrimitives.jsx';
import ActionIcon from './ConversationActionIcon.jsx';
import ConversationFilters, { ConversationSearchField, dateKey, emptyDateFilter, matchesDateFilter } from './ConversationFilters.jsx';

export default function ConversationSearch({ active, history, profile, query, onQuery, onClose, onSelect, searchHistory }) {
  const [sender, setSender] = useState('');
  const [dateFilter, setDateFilter] = useState(emptyDateFilter);
  const [remoteResult, setRemoteResult] = useState(null);
  const [pageRequest, setPageRequest] = useState(null);
  const scrollArea = useRef(null);
  const pageEnd = useRef(null);
  const hasRemoteSearch = Boolean(searchHistory);
  const runSearch = useEffectEvent((keyword, signal, before) => searchHistory(keyword, signal, before));
  const keyword = query.trim();
  const result = remoteResult?.keyword === keyword ? remoteResult : null;
  const request = pageRequest?.keyword === keyword ? pageRequest : null;
  const loading = Boolean(hasRemoteSearch && keyword && (!request || result?.request !== request));
  const nextBefore = result?.nextBefore;
  useEffect(() => {
    setRemoteResult(null);
    setPageRequest(hasRemoteSearch && keyword ? { keyword, before: null } : null);
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [keyword, hasRemoteSearch]);

  useEffect(() => {
    if (!request || !hasRemoteSearch) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const page = await runSearch(request.keyword, controller.signal, request.before);
        if (controller.signal.aborted) return;
        setRemoteResult((current) => ({
          keyword: request.keyword,
          request,
          items: request.before == null ? page.items : [...(current?.items ?? []), ...page.items],
          nextBefore: page.nextBefore,
        }));
      } catch (failure) {
        if (!controller.signal.aborted) setRemoteResult((current) => ({
          ...current, keyword: request.keyword, request, error: failure.message,
        }));
      }
    }, request.before == null ? 220 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, hasRemoteSearch]);

  useEffect(() => {
    if (!nextBefore || loading || result?.error || !scrollArea.current || !pageEnd.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setPageRequest((current) => current?.keyword === keyword && current.before !== nextBefore
        ? { keyword, before: nextBefore } : current);
    }, { root: scrollArea.current, rootMargin: '0px 0px 80px 0px' });
    observer.observe(pageEnd.current);
    return () => observer.disconnect();
  }, [keyword, nextBefore, loading, result?.error]);
  const candidates = [...new Map([...(result?.items ?? []), ...history].map((message) => [message.id, message])).values()];
  const { options: senderOptions, getSender } = getConversationSenders(active, profile, candidates);
  const hasFilter = Boolean(query.trim() || sender || dateFilter.from || dateFilter.to);
  const matches = hasFilter ? candidates.filter((message) => {
    if (message.recalled || message.kind === 'system' || (query.trim() && !messageMatches(message, query))) return false;
    if (sender && getSender(message).key !== sender) return false;
    return matchesDateFilter(message.createdAt, dateFilter);
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) : [];

  return <aside className="chat-side-panel chat-search-panel" aria-label={t("Tìm kiếm trong trò chuyện")}>
    <header className="chat-panel-heading">
      <h2>{t("Tìm kiếm trong trò chuyện")}</h2>
      <button type="button" onClick={onClose} aria-label={t("Đóng tìm kiếm")}>×</button>
    </header>
    <div className="chat-panel-scroll" ref={scrollArea}>
      <div className="chat-search-controls">
        <ConversationSearchField value={query} onChange={onQuery} label={t("Từ khóa tìm kiếm tin nhắn")} placeholder={t("Nhập từ khóa để tìm kiếm")} autoFocus />
        <ConversationFilters sender={sender} senderOptions={senderOptions} onSenderChange={setSender}
          dateFilter={dateFilter} onDateChange={setDateFilter} onClear={() => { setSender(''); setDateFilter(emptyDateFilter); }} />
      </div>
      {!hasFilter ? <div className="chat-search-empty">
        <div className="chat-search-empty-icon"><ActionIcon name="search" /></div>
        <p>{t("Nhập từ khóa hoặc chọn bộ lọc để tìm tin nhắn và tệp.")}</p>
      </div> : <>
        <p className="chat-search-count" role="status">{loading ? t("Đang tải…") : matches.length + t(" kết quả")}</p>
        {result?.error && !loading && <div className="chat-search-count chat-compose-retry">
          <span role="alert">{result.error}</span>
          <button type="button" onClick={() => setPageRequest({ ...request })}>{t("Thử lại")}</button>
        </div>}
        {matches.length ? <div className="chat-search-result-list">{matches.map((message) => {
          const person = getSender(message);
          const sentAt = new Date(message.createdAt);
          const hasSentDate = message.createdAt && !Number.isNaN(sentAt.getTime());
          return <button type="button" className="chat-search-result" key={message.id} onClick={() => onSelect(message)}>
            <Avatar contact={person} showPresence={false} />
            <span className="chat-search-result-content">
              <span className="chat-search-result-heading">
                <strong>{person.name}</strong>
                {hasSentDate && <time dateTime={dateKey(sentAt)}>{sentAt.toLocaleDateString(workspaceLocale())}</time>}
              </span>
              <span className="chat-search-result-excerpt">{messageExcerpt(message)}</span>
            </span>
          </button>;
        })}</div> : !loading && !nextBefore && !result?.error && <div className="chat-search-empty"><p>{t("Không tìm thấy kết quả phù hợp.")}</p></div>}
        {nextBefore && <div ref={pageEnd} className="h-px" aria-hidden="true" />}
      </>}
    </div>
  </aside>;
}
