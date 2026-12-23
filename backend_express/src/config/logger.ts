import pino from 'pino';
import { env } from '../config/env.js';

// Strict redaction: QR tokens, auth headers, passwords & capability tokens are NEVER logged!
export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.token',
      '*.qrToken',
      '*.qr_token',
      '*.accessToken',
      '*.refreshToken',
      '*.capabilityToken',
      '*.token_encrypted',
      '*.token_hash',
    ],
    censor: '[REDACTED]',
  },
});
