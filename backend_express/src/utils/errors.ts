export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly messageGu?: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, messageGu?: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.messageGu = messageGu;
    this.details = details;
    this.name = 'AppError';
  }
}

export const Errors = {
  unauthorized: (msg = 'Authentication required') =>
    new AppError(401, 'UNAUTHORIZED', msg, 'લોગિન કરવું જરૂરી છે.'),
  forbidden: (msg = 'You do not have permission for this action') =>
    new AppError(403, 'FORBIDDEN', msg, 'આ કાર્ય માટે તમને પરવાનગી નથી.'),
  notFound: (msg = 'Record not found', msgGu = 'માહિતી મળી નથી.') =>
    new AppError(404, 'NOT_FOUND', msg, msgGu),
  conflict: (code: string, msg: string, msgGu: string, details?: unknown) =>
    new AppError(409, code, msg, msgGu, details),
  rateLimited: (retryAfter: number) =>
    new AppError(429, 'RATE_LIMITED', `Too many requests. Retry in ${retryAfter}s.`, `ઘણી બધી વિનંતીઓ. ${retryAfter} સેકન્ડ પછી ફરી પ્રયાસ કરો.`, { retryAfter }),
  badRequest: (code: string, msg: string, msgGu?: string, details?: unknown) =>
    new AppError(400, code, msg, msgGu, details),
  serviceUnavailable: (msg = 'Service temporarily unavailable') =>
    new AppError(503, 'SERVICE_UNAVAILABLE', msg, 'સેવા હાલ ઉપલબ્ધ નથી.'),
};
