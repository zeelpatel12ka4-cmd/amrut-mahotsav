/**
 * Read-only environment configuration checker — NEVER prints secret values!
 * Usage: npm run check:env
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

interface CheckRow {
  app: string;
  key: string;
  status: 'SET' | 'MISSING' | 'PLACEHOLDER' | 'OPTIONAL_OFF';
  note: string;
}

function classify(val: string | undefined, required: boolean, placeholderHint?: string): CheckRow['status'] {
  if (!val || !val.trim()) return required ? 'MISSING' : 'OPTIONAL_OFF';
  if (val.includes('YOUR_') || val.includes('REPLACE_') || (placeholderHint && val.includes(placeholderHint))) {
    return 'PLACEHOLDER';
  }
  return 'SET';
}

function loadEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  return dotenv.parse(fs.readFileSync(filePath, 'utf8'));
}

export function auditEnvironmentConfig(repoRoot: string): CheckRow[] {
  const beEnv = loadEnvFile(path.join(repoRoot, 'backend_express/.env'));
  const beExample = fs.existsSync(path.join(repoRoot, 'backend_express/.env.example'));
  const webEnv = loadEnvFile(path.join(repoRoot, 'website_next/.env.local'));
  const webExample = fs.existsSync(path.join(repoRoot, 'website_next/.env.example'));

  const rows: CheckRow[] = [
    { app: 'backend_express', key: '.env.example present', status: beExample ? 'SET' : 'MISSING', note: 'Template check' },
    { app: 'backend_express', key: 'SUPABASE_URL', status: classify(beEnv.SUPABASE_URL, true), note: 'Required for live DB/Auth/Storage' },
    { app: 'backend_express', key: 'SUPABASE_ANON_KEY', status: classify(beEnv.SUPABASE_ANON_KEY, true), note: 'Used by Express auth proxy (R2)' },
    { app: 'backend_express', key: 'SUPABASE_SERVICE_ROLE_KEY', status: classify(beEnv.SUPABASE_SERVICE_ROLE_KEY, true), note: 'Server-only — never in clients' },
    { app: 'backend_express', key: 'QR_ENCRYPTION_KEY', status: classify(beEnv.QR_ENCRYPTION_KEY, true), note: '32-byte base64 for AES-256-GCM QR reprint' },
    { app: 'backend_express', key: 'CAPABILITY_TOKEN_SECRET', status: classify(beEnv.CAPABILITY_TOKEN_SECRET, true, 'dev-only'), note: 'HMAC secret for student ownership token' },
    { app: 'backend_express', key: 'ALLOWED_ORIGINS', status: classify(beEnv.ALLOWED_ORIGINS, false), note: 'CORS allowlist for production website' },
    { app: 'backend_express', key: 'OTP_ENABLED', status: beEnv.OTP_ENABLED === 'true' ? 'SET' : 'OPTIONAL_OFF', note: 'false => mobile labeled unverified' },
    { app: 'website_next', key: '.env.example present', status: webExample ? 'SET' : 'MISSING', note: 'Template check' },
    { app: 'website_next', key: 'API_INTERNAL_URL', status: classify(webEnv.API_INTERNAL_URL, false), note: 'Next.js rewrite proxy -> Express /api/v1 (same-origin HttpOnly cookies)' },
    { app: 'website_next', key: 'NEXT_PUBLIC_API_BASE_URL', status: classify(webEnv.NEXT_PUBLIC_API_BASE_URL, false), note: 'Defaults to /api/v1 (same-origin proxy)' },
    { app: 'mobile_flutter', key: 'android/key.properties', status: fs.existsSync(path.join(repoRoot, 'mobile_flutter/android/key.properties')) ? 'SET' : 'OPTIONAL_OFF', note: 'Optional until signed release APK built' },
  ];
  return rows;
}

if (process.argv[1]?.includes('check-env')) {
  const repoRoot = path.resolve(process.cwd(), '..');
  const rows = auditEnvironmentConfig(repoRoot);
  console.log('=== Environment Configuration Audit (Zero Secrets Printed) ===');
  for (const r of rows) {
    console.log(`[${r.status.padEnd(12)}] ${r.app.padEnd(16)} ${r.key.padEnd(28)} — ${r.note}`);
  }
}
