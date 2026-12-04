import { translateWorkspace as t, workspaceLocale } from '../conversations/workspaceLanguage.js';

export const callTypeLabel = (type) => type === 'video' ? t('Gọi video') : t('Gọi thoại');
export const callContactName = (person) => person.nickname || person.name || person.displayName;

export function formatCallDuration(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

export function formatCallElapsed(seconds) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainder = total % 60;
  const parts = [];
  if (hours) parts.push(t('{#} giờ', hours));
  if (minutes) parts.push(t('{#} phút', minutes));
  if (remainder || !parts.length) parts.push(t('{#} giây', remainder));
  return parts.join(' ');
}

export function callResultLabel(call) {
  switch (call.result) {
    case 'completed': return t('Đã kết thúc · {#}', formatCallDuration(call.duration));
    case 'missed': return call.direction === 'incoming' ? t('Cuộc gọi nhỡ') : t('Không có phản hồi');
    case 'declined': return t('Đã từ chối');
    case 'cancelled': return t('Đã hủy');
    case 'busy': return t('Người nhận đang bận');
    default: return t('Kết nối thất bại');
  }
}

export function callDirectionLabel(type, direction) {
  if (type === 'video') return direction === 'incoming' ? t('Cuộc gọi video đến') : t('Cuộc gọi video đi');
  return direction === 'incoming' ? t('Cuộc gọi thoại đến') : t('Cuộc gọi thoại đi');
}

export function formatCallTime(date) {
  return new Date(date).toLocaleTimeString(workspaceLocale(), { hour: '2-digit', minute: '2-digit' });
}

export function callMessageEntry(call) {
  const createdAt = new Date(call.endedAt).toISOString();
  return {
    id: call.id, kind: 'call', callType: call.type, callDirection: call.direction, callResult: call.result,
    callDuration: call.duration, callStartedAt: new Date(call.createdAt ?? call.endedAt).toISOString(),
    text: callDirectionLabel(call.type, call.direction) + ' · ' + callResultLabel(call),
    time: formatCallTime(createdAt), createdAt,
  };
}
