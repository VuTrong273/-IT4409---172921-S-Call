import { api } from './api.js';

export async function listApi(path, signal) {
  const items = [];
  const separator = path.includes('?') ? '&' : '?';
  for (let page = 1; ; page += 1) {
    const result = await api(`${path}${separator}page=${page}&pageSize=100`, { signal });
    items.push(...result.items);
    if (page >= result.totalPages) return items;
  }
}
