import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { ZodError, type ZodTypeAny } from 'zod';
import { AppError, Errors } from '../utils/errors.js';
import { logger } from '../config/logger.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { env } from '../config/env.js';

export type StaffRole = 'super_admin' | 'admin' | 'volunteer';

export interface AuthStaff {
  id: string;
  email: string;
  fullName: string;
  role: StaffRole;
  assignedCounterId: string | null;
  permissions: Record<string, boolean>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      staff?: AuthStaff;
      requestId?: string;
    }
  }
}

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const id = incoming && /^[A-Za-z0-9_-]{6,64}$/.test(incoming) ? incoming : `req_${crypto.randomUUID()}`;
  req.requestId = id;
  res.locals.requestId = id;
  res.setHeader('x-request-id', id);
  next();
}

export function validateBody<T extends ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      throw Errors.badRequest(
        'VALIDATION_ERROR',
        'Invalid request payload',
        'દાખલ કરેલી માહિતી યોગ્ય નથી.',
        parsed.error.flatten(),
      );
    }
    req.body = parsed.data;
    next();
  };
}

function extractBearer(req: Request): string | null {
  const hdr = req.header('authorization');
  if (hdr?.toLowerCase().startsWith('bearer ')) return hdr.slice(7).trim();
  const cookie = req.header('cookie');
  if (cookie) {
    const m = cookie.match(/(?:^|;\s*)am_access_token=([^;]+)/);
    if (m) return decodeURIComponent(m[1]);
  }
  return null;
}

const AUTH_CACHE_TTL_MS = 20_000;
const AUTH_CACHE_MAX = 500;
const authCache = new Map<string, { staff: AuthStaff; expiresAt: number }>();
const inFlightAuth = new Map<string, Promise<AuthStaff | null>>();

const rateBuckets = new Map<string, { count: number; expiresAt: number }>();
const RATE_BUCKETS_MAX = 3_000;

function hashTokenKey(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function invalidateStaffAuthCache(profileId?: string): void {
  if (!profileId) {
    authCache.clear();
    return;
  }
  for (const [k, v] of authCache.entries()) {
    if (v.staff.id === profileId) authCache.delete(k);
  }
}

export function evictStaffTokenFromCache(req: Request): void {
  const token = extractBearer(req);
  if (token) authCache.delete(hashTokenKey(token));
}

async function resolveStaffFromToken(token: string): Promise<AuthStaff | null> {
  const key = hashTokenKey(token);
  const now = Date.now();
  const cached = authCache.get(key);
  if (cached && cached.expiresAt > now) return cached.staff;
  if (cached) authCache.delete(key);

  const existing = inFlightAuth.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<AuthStaff | null> => {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) return null;

    const { data: profile, error: pErr } = await admin
      .from('profiles')
      .select('id, email, full_name, role, status, assigned_counter_id, permissions')
      .eq('id', data.user.id)
      .single();
    if (pErr || !profile || profile.status !== 'active') return null;

    const staff: AuthStaff = {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      role: profile.role as StaffRole,
      assignedCounterId: profile.assigned_counter_id,
      permissions: (profile.permissions as Record<string, boolean>) ?? {},
    };
    if (authCache.size >= AUTH_CACHE_MAX) {
      const oldest = authCache.keys().next().value;
      if (oldest) authCache.delete(oldest);
    }
    authCache.set(key, { staff, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
    return staff;
  })().finally(() => {
    inFlightAuth.delete(key);
  });

  inFlightAuth.set(key, promise);
  return promise;
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  if (!token || !env.isConfigured) return next();
  try {
    const staff = await resolveStaffFromToken(token);
    if (staff) req.staff = staff;
  } catch {
    // Public endpoints still work if token absent/expired; protected endpoints enforce requireAuth
  }
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  if (!token) throw Errors.unauthorized();
  const staff = await resolveStaffFromToken(token);
  if (!staff) throw Errors.unauthorized('Invalid or expired session');

  req.staff = staff;
  res.locals.actorId = staff.id;
  next();
}

export function requireRole(...roles: StaffRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.staff) throw Errors.unauthorized();
    if (!roles.includes(req.staff.role)) throw Errors.forbidden();
    next();
  };
}

export function requirePermission(permKey: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.staff) throw Errors.unauthorized();
    if (req.staff.role === 'super_admin') return next();
    if (req.staff.role === 'admin' && req.staff.permissions[permKey] !== false) return next();
    throw Errors.forbidden(`Missing required permission: ${permKey}`);
  };
}

/** Fast bounded in-memory sliding-window rate limiter (eliminates per-request Postgres write amplification). */
export function rateLimit(scope: string, maxRequests: number, windowSeconds: number) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!env.isConfigured || env.NODE_ENV === 'test') return next();
    const now = Date.now();
    if (rateBuckets.size >= RATE_BUCKETS_MAX) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.expiresAt <= now) rateBuckets.delete(k);
      }
      if (rateBuckets.size >= RATE_BUCKETS_MAX) rateBuckets.clear();
    }
    const ipKey = req.staff?.id
      ? `u:${req.staff.id}`
      : `ip:${crypto.createHash('sha256').update(`${env.IP_HASH_SALT}:${req.ip ?? 'x'}`).digest('hex').slice(0, 16)}`;
    const bucket = `${scope}:${ipKey}`;
    const existing = rateBuckets.get(bucket);
    if (!existing || existing.expiresAt <= now) {
      rateBuckets.set(bucket, { count: 1, expiresAt: now + windowSeconds * 1000 });
      return next();
    }
    existing.count += 1;
    if (existing.count > maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      throw Errors.rateLimited(retryAfter);
    }
    next();
  };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = String(res.locals.requestId ?? req.requestId ?? 'unknown');
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.messageGu ? { messageGu: err.messageGu } : {}),
        ...(err.details ? { details: err.details } : {}),
      },
      meta: { requestId },
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        messageGu: 'દાખલ કરેલી માહિતી યોગ્ય નથી.',
        details: err.flatten(),
      },
      meta: { requestId },
    });
    return;
  }
  logger.error({ err, requestId, path: req.path }, 'Unhandled server error');
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      messageGu: 'અણધારી ભૂલ આવી છે. કૃપા કરીને ફરી પ્રયાસ કરો.',
    },
    meta: { requestId },
  });
}
