import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { imageSize } from 'image-size';
import { errors } from './errors.js';

/**
 * Middleware nhận đúng MỘT tệp ở trường `file` (multipart/form-data), giữ trong RAM (≤ maxMb).
 * Lỗi của multer được chuyển thành lỗi theo openapi (413 FILE_TOO_LARGE / 400 VALIDATION_ERROR).
 */
export function singleFile(maxMb) {
  const handler = multer({
    storage: multer.memoryStorage(),
    // Tên tệp tiếng Việt: trình duyệt gửi UTF-8 (mặc định của multer là latin1 -> lỗi font)
    defParamCharset: 'utf8',
    limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 5, fieldSize: 1024, parts: 10 },
  }).single('file');

  return (req, res, next) => {
    if (!req.is('multipart/form-data')) {
      return next(errors.validation([{ field: 'file', message: 'Yêu cầu phải là multipart/form-data có trường file' }]));
    }
    handler(req, res, (err) => {
      if (!err) {
        if (!req.file || req.file.size === 0) {
          return next(errors.validation([{ field: 'file', message: 'Vui lòng chọn tệp' }]));
        }
        return next();
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(errors.fileTooLarge(maxMb));
        return next(errors.validation([{ field: err.field || 'file', message: 'Chỉ gửi một tệp ở trường file' }]));
      }
      return next(err);
    });
  };
}

/** MIME thật của tệp theo magic bytes (null nếu không nhận dạng được). */
export async function sniffMime(buffer) {
  const type = await fileTypeFromBuffer(buffer);
  return type ? { mime: type.mime, ext: type.ext } : null;
}

export const AVATAR_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Ảnh đại diện: chỉ jpeg/png/webp (kiểm tra nội dung thật). */
export async function assertAvatarImage(file) {
  const type = await sniffMime(file.buffer);
  if (!type || !AVATAR_MIME[type.mime]) throw errors.unsupportedFile('Ảnh đại diện chỉ chấp nhận JPEG, PNG hoặc WebP');
  return { mime: type.mime, ext: AVATAR_MIME[type.mime] };
}

export function imageDimensions(buffer) {
  try {
    const { width, height } = imageSize(buffer);
    return width > 0 && height > 0 ? { width, height } : { width: null, height: null };
  } catch {
    return { width: null, height: null };
  }
}

// ---------------------------------------------------------------------------
// Tệp trong chat (openapi: POST /conversations/{id}/attachments)
// ---------------------------------------------------------------------------
const CHAT_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const CHAT_FILE_MIME = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-rar-compressed',
  'application/x-7z-compressed',
]);
// Office đời cũ (.doc/.xls/.ppt) dùng định dạng CFB: chỉ nhận khi phần mở rộng đúng (CFB còn dùng cho .msi)
const CFB_BY_EXT = { doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint' };
// Văn bản thuần không có magic bytes: nhận .txt/.csv nếu nội dung là UTF-8 hợp lệ, không có byte NUL
const TEXT_BY_EXT = { txt: 'text/plain', csv: 'text/csv' };
const UNSUPPORTED_CHAT_FILE =
  'Loại tệp không được hỗ trợ. Chỉ nhận ảnh (JPEG, PNG, GIF, WebP) và tệp PDF, Word, Excel, PowerPoint, TXT, CSV, ZIP, RAR, 7Z';

const extOf = (name) => (/\.([A-Za-z0-9]{1,10})$/.exec(name ?? '')?.[1] ?? '').toLowerCase();

function isUtf8Text(buffer) {
  if (buffer.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

/**
 * Phân loại tệp chat theo NỘI DUNG thật (magic bytes), không tin phần mở rộng hay Content-Type của client.
 * Trả về { kind: 'image' | 'file', mime }; loại khác -> 415 UNSUPPORTED_FILE_TYPE.
 */
export async function classifyChatFile(file) {
  const ext = extOf(file.originalname);
  const type = await sniffMime(file.buffer);
  if (type) {
    if (CHAT_IMAGE_MIME.has(type.mime)) return { kind: 'image', mime: type.mime };
    if (CHAT_FILE_MIME.has(type.mime)) return { kind: 'file', mime: type.mime };
    if (type.mime === 'application/x-cfb' && CFB_BY_EXT[ext]) return { kind: 'file', mime: CFB_BY_EXT[ext] };
    throw errors.unsupportedFile(UNSUPPORTED_CHAT_FILE);
  }
  if (TEXT_BY_EXT[ext] && isUtf8Text(file.buffer)) return { kind: 'file', mime: `${TEXT_BY_EXT[ext]}; charset=utf-8` };
  throw errors.unsupportedFile(UNSUPPORTED_CHAT_FILE);
}

/** Tên tệp hiển thị: bỏ đường dẫn và ký tự điều khiển, tối đa 255 ký tự. */
export function displayFileName(name) {
  const base = String(name ?? '')
    .normalize('NFC')
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return Array.from(base || 'tep-dinh-kem').slice(0, 255).join('');
}

/** Tên an toàn cho object key MinIO: chữ không dấu, số, '.', '-', '_' (tối đa ~100 ký tự, giữ phần mở rộng). */
export function safeObjectName(name) {
  const ascii = displayFileName(name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  const ext = extOf(ascii);
  const stem = (ext ? ascii.slice(0, -(ext.length + 1)) : ascii).slice(0, 90) || 'tep';
  return ext ? `${stem}.${ext.toLowerCase()}` : stem;
}
