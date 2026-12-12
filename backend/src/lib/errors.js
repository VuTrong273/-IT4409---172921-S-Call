// Lỗi nghiệp vụ theo schema `Error` của openapi.yaml: { code, message, details?, requestId }.
// Ném AppError ở bất kỳ đâu; error handler trong index.js (REST) và realtime/router.js (WS) sẽ định dạng lại.

export class AppError extends Error {
  constructor(status, code, message, { details, headers } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export const errors = {
  validation: (details = [], message) =>
    new AppError(400, 'VALIDATION_ERROR', message ?? details[0]?.message ?? 'Dữ liệu không hợp lệ', {
      details: details.length ? details : undefined,
    }),
  unauthorized: (message = 'Bạn chưa đăng nhập hoặc phiên đăng nhập không hợp lệ') =>
    new AppError(401, 'UNAUTHORIZED', message),
  tokenExpired: () => new AppError(401, 'TOKEN_EXPIRED', 'Access token đã hết hạn'),
  invalidCredentials: (status = 401, message = 'Tên đăng nhập/email hoặc mật khẩu không đúng') =>
    new AppError(status, 'INVALID_CREDENTIALS', message),
  banned: () => new AppError(403, 'ACCOUNT_BANNED', 'Tài khoản của bạn đã bị khóa'),
  forbidden: (message = 'Bạn không có quyền thực hiện thao tác này', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Không tìm thấy tài nguyên') => new AppError(404, 'NOT_FOUND', message),
  conflict: (code, message) => new AppError(409, code, message),
  conversationLocked: () =>
    new AppError(423, 'CONVERSATION_LOCKED', 'Cuộc trò chuyện đang khóa, vui lòng nhập mã PIN để mở'),
  invalidPin: (attemptsRemaining) =>
    new AppError(400, 'INVALID_PIN', 'Mã PIN không đúng', {
      details: [{ field: 'attemptsRemaining', message: String(attemptsRemaining) }],
    }),
  pinLocked: (retryAfterSeconds) =>
    new AppError(
      429,
      'PIN_TEMPORARILY_LOCKED',
      `Bạn đã nhập sai mã PIN quá nhiều lần, vui lòng thử lại sau ${Math.ceil(retryAfterSeconds / 60)} phút`,
      { headers: { 'Retry-After': String(retryAfterSeconds) } }
    ),
  fileTooLarge: (maxMb) => new AppError(413, 'FILE_TOO_LARGE', `Tệp vượt quá dung lượng tối đa ${maxMb} MB`),
  unsupportedFile: (message = 'Loại tệp không được hỗ trợ') => new AppError(415, 'UNSUPPORTED_FILE_TYPE', message),
};

/** Mã lỗi vi phạm ràng buộc UNIQUE của PostgreSQL. */
export const isUniqueViolation = (err, constraint) =>
  err?.code === '23505' && (!constraint || err.constraint === constraint);
