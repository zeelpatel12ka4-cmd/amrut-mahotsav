import type { Response } from 'express';

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta: {
    requestId: string;
    pagination?: { page: number; pageSize: number; total: number };
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  pagination?: { page: number; pageSize: number; total: number },
): void {
  const requestId = String(res.locals.requestId ?? 'unknown');
  const body: ApiSuccess<T> = {
    success: true,
    data,
    meta: { requestId, ...(pagination ? { pagination } : {}) },
  };
  res.status(statusCode).json(body);
}
