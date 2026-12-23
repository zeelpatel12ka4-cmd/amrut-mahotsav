import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { env } from '../config/env.js';

function getEncryptionKey(): Buffer {
  if (env.QR_ENCRYPTION_KEY && !env.QR_ENCRYPTION_KEY.startsWith('REPLACE_')) {
    const buf = Buffer.from(env.QR_ENCRYPTION_KEY, 'base64');
    if (buf.length === 32) return buf;
  }
  // Deterministic dev/test fallback derived from CAPABILITY_TOKEN_SECRET (blocked in production by env.ts)
  return crypto.createHash('sha256').update(env.CAPABILITY_TOKEN_SECRET).digest();
}

/** 192-bit cryptographically secure opaque URL-safe token (zero PII). */
export function generateOpaqueQrToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function hashQrToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

export function encryptQrToken(token: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptQrToken(payload: string): string {
  const [ivB64, tagB64, ctB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !ctB64) {
    throw new Error('Malformed encrypted QR token payload');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const dec = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]);
  return dec.toString('utf8');
}

export function hashIp(ip: string | undefined): string {
  return crypto.createHash('sha256').update(`${env.IP_HASH_SALT}:${ip ?? 'unknown'}`).digest('hex').slice(0, 24);
}

/**
 * TR-FR-027: Signed short-lived student ownership capability token.
 * Registration ID alone NEVER grants access to attendee details or ID card PDF.
 */
export function signCapabilityToken(registrationUuid: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ rid: registrationUuid, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', env.CAPABILITY_TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyCapabilityToken(token: string | undefined, expectedRegistrationUuid: string): boolean {
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', env.CAPABILITY_TOKEN_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { rid?: string; exp?: number };
    if (parsed.rid !== expectedRegistrationUuid) return false;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildQrVerificationUrl(opaqueToken: string): string {
  return `${env.APP_PUBLIC_URL.replace(/\/$/, '')}/v/${encodeURIComponent(opaqueToken)}`;
}

export async function renderQrSvg(content: string): Promise<string> {
  return QRCode.toString(content, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 1,
    color: { dark: '#1a1114', light: '#ffffff' },
  });
}

export function extractOpaqueTokenFromScan(rawScan: string): string {
  const trimmed = rawScan.trim();
  const match = trimmed.match(/\/v\/([A-Za-z0-9_-]{16,128})(?:[/?#]|$)/);
  return match ? match[1] : trimmed;
}
