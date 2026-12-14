import { useEffect, useRef, useState } from 'react';
import { translateWorkspace as t, workspaceLocale } from '../workspaceLanguage.js';
import ActionIcon from './ConversationActionIcon.jsx';
import SenderFilter from './SenderFilter.jsx';

const presets = [
  { key: 'week', label: '7 ngày qua', days: 7 },
  { key: 'month', label: '30 ngày qua', days: 30 },
  { key: 'quarter', label: '3 tháng qua' },
];
const emptyRange = { from: '', to: '' };
const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const englishWeekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function dateKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

function presetRange(preset) {
  const from = new Date();
  const to = dateKey(from);
  if (preset.days) {
    from.setDate(from.getDate() - preset.days + 1);
  } else {
    const day = from.getDate();
    from.setDate(1);
    from.setMonth(from.getMonth() - 3);
    const lastDay = new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate();
    from.setDate(Math.min(day, lastDay));
  }
  return { from: dateKey(from), to };
}

function monthFor(key) {
  const date = key ? new Date(`${key}T00:00:00`) : new Date();
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function DateFilter({ range, presetKey, onCancel, onConfirm, label = t("Chọn ngày gửi"), allowFuture = false }) {
  const [draft, setDraft] = useState(range);
  const [selectedPreset, setSelectedPreset] = useState(presetKey);
  const [bound, setBound] = useState('from');
  const [month, setMonth] = useState(() => monthFor(range.from || range.to));
  const [showPresets, setShowPresets] = useState(false);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const today = dateKey(new Date());
  const days = Array.from({ length: 42 }, (_, index) => new Date(year, monthIndex, 1 + index - month.getDay()));

  function chooseDay(key) {
    setSelectedPreset('');
    setMonth(monthFor(key));
    if (bound === 'from') {
      setDraft({ from: key, to: draft.to >= key ? draft.to : '' });
      setBound('to');
    } else {
      setDraft({ ...draft, to: key });
    }
  }

  return <div className="chat-search-filter-popup chat-date-popup" aria-label={label} role="group">
    <div className="chat-date-scroll">
      <button type="button" className="chat-date-suggestions" aria-expanded={showPresets} onClick={() => setShowPresets((open) => !open)}>{t("Gợi ý thời gian ")}<ActionIcon name="chevron" />
      </button>
      {showPresets && <div className="chat-date-presets">{presets.map((preset) => <button type="button" key={preset.key}
        aria-pressed={selectedPreset === preset.key} onClick={() => {
          const next = presetRange(preset);
          setDraft(next);
          setSelectedPreset(preset.key);
          setBound('to');
          setMonth(monthFor(next.to));
          setShowPresets(false);
        }}>{t(preset.label)}</button>)}</div>}
      <fieldset className="chat-date-range">
        <legend>{t("Chọn khoảng thời gian")}</legend>
        {['from', 'to'].map((key) => {
          const label = key === 'from' ? t("Từ ngày") : t("Đến ngày");
          const value = draft[key] && new Date(`${draft[key]}T00:00:00`).toLocaleDateString(workspaceLocale());
          return <button type="button" key={key} aria-label={value ? `${label} ${value}` : label} aria-pressed={bound === key} onClick={() => {
            setBound(key);
            if (draft[key]) setMonth(monthFor(draft[key]));
          }}><span>{value || label}</span><ActionIcon name="calendar" /></button>;
        })}
      </fieldset>
      <div className="chat-date-month">
        <strong aria-live="polite">{month.toLocaleDateString(workspaceLocale(), { month: 'long', year: 'numeric' })}</strong>
        <button className="chat-date-prev" type="button" aria-label={t("Tháng trước")} onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ActionIcon name="chevron" /></button>
        <button className="chat-date-next" type="button" aria-label={t("Tháng sau")} disabled={!allowFuture && dateKey(new Date(year, monthIndex + 1, 1)) > today}
          onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ActionIcon name="chevron" /></button>
      </div>
      <div className="chat-date-grid">
        {(workspaceLocale() === 'en-US' ? englishWeekdays : weekdays).map((day) => <span key={day}>{day}</span>)}
        {days.map((date) => {
          const key = dateKey(date);
          return <button key={key} type="button" aria-label={date.toLocaleDateString(workspaceLocale())} aria-current={key === today ? 'date' : undefined}
            aria-pressed={key === draft.from || key === draft.to} data-outside-month={date.getMonth() !== monthIndex}
            data-in-range={Boolean(draft.from && draft.to && key > draft.from && key < draft.to)}
            disabled={(!allowFuture && key > today) || (bound === 'to' && key < draft.from)} onClick={() => chooseDay(key)}>{date.getDate()}</button>;
        })}
      </div>
    </div>
    <div className="chat-date-actions">
      {(draft.from || draft.to) && <button type="button" className="chat-date-reset" onClick={() => {
        setDraft(emptyRange);
        setSelectedPreset('');
        setBound('from');
      }}>{t("Xóa ngày")}</button>}
      <button type="button" className="chat-date-cancel" onClick={onCancel}>{t("Hủy")}</button>
      <button type="button" className="chat-date-confirm" disabled={!draft.from && !draft.to && !range.from && !range.to}
        onClick={() => onConfirm(draft, selectedPreset)}>{t("Xác nhận")}</button>
    </div>
  </div>;
}


export const emptyDateFilter = { ...emptyRange, presetKey: '' };

export function matchesDateFilter(createdAt, { from, to }) {
  if (!from && !to) return true;
  if (!createdAt) return false;
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return false;
  const day = dateKey(date);
  return (!from || day >= from) && (!to || day <= to);
}

export function ConversationSearchField({ value, onChange, label, placeholder, autoFocus }) {
  return <div className="chat-panel-search-field">
    <ActionIcon name="search" />
    <input aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} autoFocus={autoFocus} />
    {value && <button type="button" aria-label={t("Xóa từ khóa")} onClick={() => onChange('')}>×</button>}
  </div>;
}

export default function ConversationFilters({ sender, senderOptions, onSenderChange, dateFilter, onDateChange, onClear, hasKeyword = false, visible = true }) {
  const [popup, setPopup] = useState('');
  const filterRow = useRef(null);
  const senderTrigger = useRef(null);
  const dateTrigger = useRef(null);
  const hasDate = Boolean(dateFilter.from || dateFilter.to);
  const preset = presets.find(({ key }) => key === dateFilter.presetKey);

  useEffect(() => {
    if (!visible) {
      setPopup('');
      return;
    }
    if (!popup) return;
    function dismissOutside(event) {
      if (!filterRow.current?.contains(event.target)) setPopup('');
    }
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [popup, visible]);

  function closePopup(trigger) {
    setPopup('');
    trigger.current?.focus({ preventScroll: true });
  }

  return <>
    <div ref={filterRow} className="chat-search-filter-row" onKeyDown={(event) => {
      if (event.key === 'Escape' && popup) {
        event.stopPropagation();
        closePopup(popup === 'sender' ? senderTrigger : dateTrigger);
      }
    }}>
      <SenderFilter sender={sender} options={senderOptions} open={visible && popup === 'sender'} triggerRef={senderTrigger}
        onToggle={() => setPopup((current) => current === 'sender' ? '' : 'sender')}
        onSelect={(value) => { onSenderChange(value); closePopup(senderTrigger); }} />
      <button ref={dateTrigger} type="button" className="chat-search-filter-trigger" aria-expanded={visible && popup === 'date'} aria-pressed={hasDate}
        onClick={() => setPopup((current) => current === 'date' ? '' : 'date')}>
        <ActionIcon name="calendar" /><span>{t(preset?.label || (hasDate ? "Khoảng ngày" : "Ngày gửi"))}</span><ActionIcon name="chevron" />
      </button>
      {visible && popup === 'date' && <DateFilter range={dateFilter} presetKey={dateFilter.presetKey} onCancel={() => closePopup(dateTrigger)}
        onConfirm={(nextRange, nextPreset) => {
          onDateChange({ ...nextRange, presetKey: nextPreset });
          closePopup(dateTrigger);
        }} />}
    </div>
    {(sender || hasDate || hasKeyword) && <button type="button" className="chat-search-clear" onClick={() => {
      setPopup('');
      onClear();
    }}>{t("Xóa bộ lọc")}</button>}
  </>;
}
