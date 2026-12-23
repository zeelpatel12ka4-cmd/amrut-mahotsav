/**
 * Same-origin API client: relies strictly on HttpOnly session cookies proxied via Next.js rewrites.
 * Zero JWTs stored in sessionStorage or localStorage!
 */
export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') || '/api/v1';

export class ApiError extends Error {
  code: string;
  messageGu?: string;
  status: number;
  details?: unknown;

  constructor(status: number, code: string, message: string, messageGu?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.messageGu = messageGu;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    ...((options.headers as Record<string, string>) ?? {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const err = json.error ?? {};
    throw new ApiError(res.status, err.code ?? 'REQUEST_FAILED', err.message ?? `HTTP ${res.status}`, err.messageGu, err.details);
  }
  return json.data as T;
}

export interface PublicSchool {
  id: string;
  code: string;
  name_gu: string;
  name_en: string;
}

export interface PublicConfig {
  eventNameEn: string;
  eventNameGu: string;
  legacyPeriod: string;
  day1Date: string;
  day2Date: string;
  selfRegistrationOpen: boolean;
  selfCheckInByMobileEnabled?: boolean;
  otpEnabled: boolean;
  schools: PublicSchool[];
}
