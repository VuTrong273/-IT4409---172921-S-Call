import { statusName } from './adminPresentation.js';

const tones = { active: 'active', banned: 'banned', deactivated: 'inactive', deleted: 'inactive' };

export default function AccountStatus({ user, short = false }) {
  return <span className={`admin-status ${tones[user.status] ?? 'inactive'}`}>
    <i aria-hidden="true" />{statusName(user.status, short)}
  </span>;
}
