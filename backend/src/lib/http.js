import { errors } from './errors.js';

/** Express 4 không tự bắt promise bị reject: bọc handler async để lỗi đi vào error handler. */
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Phân trang theo trang (openapi: page từ 1, pageSize mặc định 20, tối đa 100). */
export function parsePagination(query = {}) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  const details = [];
  // isSafeInteger: page quá lớn (1e20) sẽ ghép vào OFFSET dạng "2e+21" -> lỗi SQL 500
  if (!Number.isSafeInteger(page) || page < 1) details.push({ field: 'page', message: 'page phải là số nguyên ≥ 1' });
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    details.push({ field: 'pageSize', message: 'pageSize phải là số nguyên từ 1 đến 100' });
  }
  if (details.length) throw errors.validation(details);
  return { page, pageSize, offset: (page - 1) * pageSize, limit: pageSize };
}

export function pageResult(items, { page, pageSize }, totalItems) {
  return { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize), items };
}

/** Escape ký tự đặc biệt của LIKE/ILIKE (dùng kèm `ESCAPE '\'`). */
export const escapeLike = (value) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
