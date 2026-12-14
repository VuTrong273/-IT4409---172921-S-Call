import { api } from '../../lib/api.js';

function queryPath(path, filters) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== '' && value != null) query.set(key, value);
  }
  return `${path}?${query}`;
}

export const adminApi = {
  stats: (signal) => api('/admin/stats', { signal }),
  users: (filters, signal) => api(queryPath('/admin/users', filters), { signal }),
  user: (id, signal) => api(`/admin/users/${encodeURIComponent(id)}`, { signal }),
  audit: (filters, signal) => api(queryPath('/admin/audit-logs', filters), { signal }),
  ban: (id, { reason }) => api(`/admin/users/${encodeURIComponent(id)}/ban`, { method: 'POST', body: { reason } }),
  unban: (id) => api(`/admin/users/${encodeURIComponent(id)}/unban`, { method: 'POST' }),
  deleteUser: (id) => api(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createAdmin: (_id, body) => api('/admin/admins', { method: 'POST', body }),
  resetPassword: (id, { newPassword }) => api(`/admin/admins/${encodeURIComponent(id)}/password`, { method: 'PUT', body: { newPassword } }),
  deleteAdmin: (id) => api(`/admin/admins/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
