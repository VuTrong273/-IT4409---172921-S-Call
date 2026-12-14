import { useId, useRef, useState } from 'react';
import { formatFileSize, getConversationSenders } from '../chatModel.js';
import { translateWorkspace as t } from '../workspaceLanguage.js';
import ActionIcon from './ConversationActionIcon.jsx';
import { AttachmentDownload, AttachmentImage } from './ChatAttachments.jsx';
import ConversationFilters, { ConversationSearchField, emptyDateFilter, matchesDateFilter } from './ConversationFilters.jsx';

export const mediaTabs = [
  { id: 'images', label: 'Ảnh', heading: 'Ảnh đã chia sẻ', empty: 'Chưa có ảnh được chia sẻ.' },
  { id: 'files', label: 'Tệp', heading: 'Tệp đã chia sẻ', empty: 'Chưa có tệp được chia sẻ.' },
  { id: 'links', label: 'Liên kết', heading: 'Liên kết', empty: 'Chưa có liên kết được chia sẻ trong hội thoại này.' },
];

function SharedMediaItem({ item, type, index, onImage, onAction }) {
  const id = useId();
  const trigger = useRef(null);
  const menu = useRef(null);
  const photo = useRef(null);
  const { message, link } = item;
  const isImage = type === 'images';

  function placeMenu(event) {
    if (event.newState !== 'open') return;
    const bounds = trigger.current.getBoundingClientRect();
    const popover = menu.current;
    const below = bounds.bottom + 4;
    const top = below + popover.offsetHeight <= window.innerHeight - 8 ? below : bounds.top - popover.offsetHeight - 4;
    const maxLeft = window.innerWidth - popover.offsetWidth - 8;
    const maxTop = window.innerHeight - popover.offsetHeight - 8;
    popover.style.left = `${Math.max(8, Math.min(bounds.right - popover.offsetWidth, maxLeft))}px`;
    popover.style.top = `${Math.max(8, Math.min(top, maxTop))}px`;
    popover.querySelector('button, a[href]')?.focus({ preventScroll: true });
  }

  function run(action) {
    menu.current.hidePopover();
    onAction(action, item, photo.current);
  }

  return <li className="chat-shared-media-item">
    {isImage ? <button type="button" className="chat-shared-media-photo" aria-label={t("Xem ảnh đính kèm {#}", index + 1)} onClick={() => onImage(message)}>
      <AttachmentImage ref={photo} message={message} alt="" loading="lazy" />
    </button> : link ? <a className="chat-shared-file chat-shared-link" href={link.href} target="_blank" rel="noopener noreferrer">
      <strong>{link.hostname}</strong><small>{link.text}</small>
    </a> : <AttachmentDownload className="chat-shared-file chat-shared-attachment" message={message}>
      <span className="chat-shared-attachment-icon"><ActionIcon name="file" /></span>
      <span className="chat-shared-attachment-info">
        <strong>{message.name || t("Tệp đính kèm")}</strong>
        <small>{formatFileSize(message.size)}</small>
      </span>
    </AttachmentDownload>}
    <button ref={trigger} type="button" className="chat-shared-media-menu-trigger" aria-label={t("Tùy chọn mục {#}", index + 1)} popoverTarget={id}>
      <ActionIcon name="more" />
    </button>
    <div ref={menu} id={id} className="chat-message-popover chat-shared-media-menu" popover="auto" onToggle={placeMenu}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        menu.current.hidePopover();
        trigger.current?.focus({ preventScroll: true });
      }}>
      {(isImage || link) && <button type="button" onClick={() => run('copy')}><ActionIcon name="copy" />{t(isImage ? "Sao chép ảnh" : "Sao chép liên kết")}</button>}
      <button type="button" onClick={() => run('forward')}><ActionIcon name="forward" />{t("Chia sẻ")}</button>
      <button type="button" onClick={() => run('jump')}><ActionIcon name="message" />{t("Xem tin nhắn gốc")}</button>
      {!link && <AttachmentDownload message={message} download={message.name || (isImage ? 'image' : t("Tệp đính kèm"))} onClick={() => menu.current.hidePopover()}>
        <ActionIcon name="download" />{t("Lưu về máy")}
      </AttachmentDownload>}
      {message.mine && <button type="button" className="chat-details-danger" onClick={() => run('recall')}><ActionIcon name="recall" />{t("Thu hồi")}</button>}
      <button type="button" className="chat-details-danger" onClick={() => run('delete')}><ActionIcon name="trash" />{t("Chỉ xóa ở phía bạn")}</button>
    </div>
  </li>;
}

export function SharedMediaList({ tab, items, onImage, onAction }) {
  if (!items.length) return <p className="chat-details-empty">{t(tab.empty)}</p>;
  const className = tab.id === 'images' ? 'chat-shared-media-list chat-shared-images' : 'chat-shared-media-list';
  return <ul className={className} aria-label={t(tab.heading)}>
    {items.map((item, index) => <SharedMediaItem key={item.link?.id ?? item.message.id} item={item} type={tab.id} index={index} onImage={onImage} onAction={onAction} />)}
  </ul>;
}

export function ConversationMediaLibrary({ media, selected, visible, active, profile, history, onSelect, onImage, onAction }) {
  const id = useId();
  const content = useRef(null);
  const [queries, setQueries] = useState({ files: '', links: '' });
  const [sender, setSender] = useState('');
  const [dateFilter, setDateFilter] = useState(emptyDateFilter);
  const { options, getSender } = getConversationSenders(active, profile, history);
  const activeSender = options.has(sender) ? sender : '';
  const query = queries[selected] ?? '';
  const keyword = query.trim().toLocaleLowerCase();
  const searchLabel = t(selected === 'files' ? "Tìm theo tên tệp" : "Tìm đường dẫn hoặc tên miền");
  const hasFilter = Boolean(activeSender || dateFilter.from || dateFilter.to || keyword);

  function updateQuery(value) {
    setQueries((current) => ({ ...current, [selected]: value }));
    content.current.scrollTop = 0;
  }

  function navigateTabs(event) {
    const last = mediaTabs.length - 1;
    const current = mediaTabs.findIndex((tab) => tab.id === selected);
    const positions = { Home: 0, End: last, ArrowLeft: (current + last) % mediaTabs.length, ArrowRight: (current + 1) % mediaTabs.length };
    const index = positions[event.key];
    if (!Number.isInteger(index)) return;
    event.preventDefault();
    content.current.scrollTop = 0;
    onSelect(mediaTabs[index].id);
    event.currentTarget.querySelectorAll('[role="tab"]')[index].focus();
  }
  const items = media[selected].filter(({ message, link }) => {
    if (activeSender && getSender(message).key !== activeSender) return false;
    if (!matchesDateFilter(message.createdAt, dateFilter)) return false;
    if (!keyword) return true;
    const fields = link ? [link.text, link.hostname, link.href] : [message.name];
    return fields.some((value) => value?.toLocaleLowerCase().includes(keyword));
  });

  return <>
    <div className="chat-media-tabs" role="tablist" aria-label={t("Nội dung đã chia sẻ")} onKeyDown={navigateTabs}>
      {mediaTabs.map((tab) => <button key={tab.id} id={`${id}-tab-${tab.id}`} type="button" role="tab" aria-selected={selected === tab.id}
        aria-controls={`${id}-panel-${tab.id}`} tabIndex={selected === tab.id ? 0 : -1}
        onClick={() => { content.current.scrollTop = 0; onSelect(tab.id); }}>{t(tab.label)}</button>)}
    </div>
    <div className="chat-media-controls">
      {selected !== 'images' && <ConversationSearchField key={selected} value={query} onChange={updateQuery}
        label={searchLabel} placeholder={searchLabel} />}
      <ConversationFilters sender={activeSender} senderOptions={options} dateFilter={dateFilter} visible={visible} hasKeyword={Boolean(query)}
        onSenderChange={(value) => { setSender(value); content.current.scrollTop = 0; }}
        onDateChange={(value) => { setDateFilter(value); content.current.scrollTop = 0; }}
        onClear={() => {
          setSender('');
          setDateFilter(emptyDateFilter);
          if (selected !== 'images') updateQuery('');
          else content.current.scrollTop = 0;
        }} />
    </div>
    <div ref={content} className="chat-panel-scroll chat-media-library-content" onScroll={(event) => {
      event.currentTarget.querySelector('.chat-shared-media-menu:popover-open')?.hidePopover();
    }}>
      {mediaTabs.map((tab) => <section key={tab.id} id={`${id}-panel-${tab.id}`} role="tabpanel" aria-labelledby={`${id}-tab-${tab.id}`} hidden={selected !== tab.id}>
        {selected === tab.id && <>
          {hasFilter && <p className="chat-media-result-count" role="status">{items.length}{t(" kết quả")}</p>}
          {hasFilter && !items.length ? <p className="chat-details-empty">{t("Không tìm thấy kết quả phù hợp.")}</p> :
            <SharedMediaList tab={tab} items={items} onImage={onImage} onAction={onAction} />}
        </>}
      </section>)}
    </div>
  </>;
}
