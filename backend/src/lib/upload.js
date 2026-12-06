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
