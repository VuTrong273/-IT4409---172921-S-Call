export const callTypeLabel = (type) => type === 'video' ? 'Gọi video' : 'Gọi thoại';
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
  if (hours) parts.push(`${hours} giờ`);
  if (minutes) parts.push(`${minutes} phút`);
  if (remainder || !parts.length) parts.push(`${remainder} giây`);
  return parts.join(' ');
}

export function callResultLabel(call) {
  switch (call.result) {
    case 'completed': return 'Đã kết thúc · ' + formatCallDuration(call.duration);
    case 'missed': return call.direction === 'incoming' ? 'Cuộc gọi nhỡ' : 'Không có phản hồi';
    case 'declined': return 'Đã từ chối';
    case 'cancelled': return 'Đã hủy';
    case 'busy': return 'Người nhận đang bận';
    default: return 'Kết nối thất bại';
  }
}

export function callDirectionLabel(type, direction) {
  return `Cuộc gọi ${type === 'video' ? 'video' : 'thoại'} ${direction === 'incoming' ? 'đến' : 'đi'}`;
}

export function formatCallTime(date) {
  return new Date(date).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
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
