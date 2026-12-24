import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  ENABLE_SWAGGER_UI: z.string().default('true').transform((v) => v === 'true'),

  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),

  QR_ENCRYPTION_KEY: z.string().default(''),
  CAPABILITY_TOKEN_SECRET: z.string().default('dev-only-capability-secret-change-me-in-production-32bytes'),
  IP_HASH_SALT: z.string().default('amrut-mahotsav-2026-salt'),

  EVENT_DAY_1: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2026-12-26'),
  EVENT_DAY_2: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2026-12-27'),
  REGISTRATION_ID_PREFIX: z.string().min(2).max(10).default('AM26'),
  OTP_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  OTP_PROVIDER: z.string().default('none'),

  WORKER_ID: z.string().default(`worker-${process.pid}`),
  SYNC_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).default(5000),
  SYNC_DEBOUNCE_MS: z.coerce.number().int().min(0).default(15000),
  SYNC_LEASE_SECONDS: z.coerce.number().int().min(30).default(120),
  SYNC_MAX_BATCH: z.coerce.number().int().min(1).max(200).default(50),
  SYNC_STORAGE_BUCKET: z.string().default('master-excel'),
  ID_CARDS_BUCKET: z.string().default('id-cards'),
  IMPORTS_BUCKET: z.string().default('imports'),

  CHROMIUM_EXECUTABLE_PATH: z.string().default(''),
  SHEETS_SYNC_SECRET: z.string().default(''),
});

const parsed = EnvSchema.parse(process.env);

if (parsed.NODE_ENV === 'production') {
  const required = [
    ['SUPABASE_URL', parsed.SUPABASE_URL],
    ['SUPABASE_ANON_KEY', parsed.SUPABASE_ANON_KEY],
    ['SUPABASE_SERVICE_ROLE_KEY', parsed.SUPABASE_SERVICE_ROLE_KEY],
    ['QR_ENCRYPTION_KEY', parsed.QR_ENCRYPTION_KEY],
  ] as const;
  for (const [k, v] of required) {
    if (!v || v.startsWith('REPLACE_')) {
      throw new Error(`Missing required production environment variable: ${k}`);
    }
  }
  if (parsed.CAPABILITY_TOKEN_SECRET.includes('dev-only')) {
    throw new Error('CAPABILITY_TOKEN_SECRET must be changed in production');
  }
}

export const env = {
  ...parsed,
  allowedOrigins: parsed.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  isConfigured: Boolean(parsed.SUPABASE_URL && parsed.SUPABASE_SERVICE_ROLE_KEY && !parsed.SUPABASE_URL.includes('YOUR_PROJECT')),
};
