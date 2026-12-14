import { useId, useRef, useState } from 'react';
import ActionIcon from '../conversations/components/ConversationActionIcon.jsx';
import { DateFilter, dateKey, emptyDateFilter } from '../conversations/components/ConversationFilters.jsx';
import { tr } from './adminPresentation.js';

function dayLabel(key, includeYear = true) {
  const [year, month, day] = key.split('-');
  return includeYear ? `${day}/${month}/${year}` : `${day}/${month}`;
}

export function formatCreationDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dayLabel(dateKey(date));
}

function rangeLabel({ from, to }) {
  if (from && to) return from === to ? dayLabel(from) : `${dayLabel(from, from.slice(0, 4) !== to.slice(0, 4))}–${dayLabel(to)}`;
  if (from) return `${tr('Từ', 'From')} ${dayLabel(from)}`;
  if (to) return `${tr('Đến', 'To')} ${dayLabel(to)}`;
  return tr('Ngày tạo', 'Created date');
}

export default function AdminDateFilter({ value, onChange }) {
  const popupId = useId();
  const popup = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const active = Boolean(value.from || value.to);

  function placePopover(event) {
    const expanded = event.newState === 'open';
    setOpen(expanded);
    if (!expanded) return;

    const anchor = trigger.current.parentElement.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    const below = window.innerHeight - anchor.bottom - 14;
    const above = anchor.top - 14;
    const opensAbove = below < 320 && above > below;
    Object.assign(event.currentTarget.style, {
      width: `${width}px`,
      left: `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`,
      top: opensAbove ? 'auto' : `${anchor.bottom + 6}px`,
      bottom: opensAbove ? `${window.innerHeight - anchor.top + 6}px` : 'auto',
      maxHeight: `${Math.max(0, opensAbove ? above : below)}px`,
    });
  }

  function dismiss() {
    if (popup.current.matches(':popover-open')) popup.current.hidePopover();
    trigger.current.focus({ preventScroll: true });
  }

  return <div className="admin-user-date-filter">
    <div className="admin-date-filter-control">
      <button ref={trigger} type="button" className="admin-date-filter-trigger" popoverTarget={popupId}
        aria-label={active ? `${tr('Ngày tạo', 'Created date')}: ${rangeLabel(value)}` : rangeLabel(value)} aria-expanded={open}>
        <ActionIcon name="calendar" size={16} /><span>{rangeLabel(value)}</span><ActionIcon name="chevron" size={16} />
      </button>
      {active && <button type="button" className="chat-icon-button admin-date-filter-clear" title={tr('Xóa lọc ngày', 'Clear date filter')}
        aria-label={tr('Xóa lọc ngày', 'Clear date filter')} onClick={() => { onChange(emptyDateFilter); dismiss(); }}>
        <ActionIcon name="close" size={16} />
      </button>}
    </div>
    <div ref={popup} id={popupId} className="chat-popover admin-date-filter-popover" popover="auto" onBeforeToggle={placePopover}>
      {open && <DateFilter range={value} presetKey={value.presetKey} label={tr('Chọn ngày tạo', 'Choose creation date')} onCancel={dismiss}
        onConfirm={(range, presetKey) => { onChange({ ...range, presetKey }); dismiss(); }} />}
    </div>
  </div>;
}
