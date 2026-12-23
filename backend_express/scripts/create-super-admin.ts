/**
 * One-line helper to create a Super Admin (or Admin) account in Supabase Auth + public.profiles.
 * Usage:
 *   $env:ADMIN_EMAIL="you@domain.com"; $env:ADMIN_NAME="Committee Lead"; $env:ADMIN_PASSWORD="StrongPassword!"
 *   npx tsx scripts/create-super-admin.ts
 */
import { getSupabaseAdmin } from '../src/config/supabase.js';

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim();
  const fullName = process.env.ADMIN_NAME?.trim() || 'Super Admin';
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 10) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 10 chars) environment variables first.');
  }

  const admin = getSupabaseAdmin();
  const { data: created, error: authErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (authErr || !created.user) throw authErr ?? new Error('Auth user creation failed');

  const { error: pErr } = await admin.from('profiles').insert({
    id: created.user.id,
    full_name: fullName,
    email,
    role: 'super_admin',
    status: 'active',
    permissions: { exports: true, imports: true },
  });
  if (pErr) throw pErr;
  console.log(`Created super_admin profile for ${email} (password not logged).`);
}

void main().catch((e) => { console.error(e.message); process.exit(1); });
