import { translateWorkspace as t } from '../workspaceLanguage.js';
import { useState } from 'react';
import { asset, icons } from '../chatAssets.js';

export function Icon({ name }) { return <img src={asset(icons[name])} alt="" draggable="false" />; }
export function IconButton({ name, label, onClick, className = '', ...props }) {
  return <button type="button" className={`chat-icon-button ${className}`} title={label} aria-label={label} onClick={onClick} {...props}><Icon name={name} /></button>;
}

function avatarSource(image) {
  if (!image) return null;
  if (/^https?:\/\//.test(image)) {
    try {
      const url = new URL(image);
      // Avatar objects are public and served by the app proxy on the current origin.
      if (url.pathname.startsWith('/avatars/') && !url.search) return url.pathname;
    } catch { return image; }
  }
  return /^(https?:|blob:|data:|\/)/.test(image) ? image : asset(image);
}

export function Avatar({ contact = {}, showPresence = true }) {
  const [failedSource, setFailedSource] = useState(null);
  const source = avatarSource(contact.avatarUrl || contact.avatar);
  const name = contact.name || contact.displayName || contact.username || '';
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(-2).map((part) => part[0]).join('').toLocaleUpperCase();
  return <span className="chat-avatar">
    {source && source !== failedSource
      ? <img className="chat-avatar-image" src={source} alt="" width="40" height="40" onError={() => setFailedSource(source)} />
      : <span className="chat-avatar-initials" aria-hidden="true">{initials || <Icon name="friends" />}</span>}
    {showPresence && contact.isOnline === true && <img className="chat-online" src={asset('56d73.svg')} alt={t("Đang hoạt động")} />}
  </span>;
}

