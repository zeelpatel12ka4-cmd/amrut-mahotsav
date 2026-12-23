# Deployment, Secrets, Backup & APK Distribution Runbook

## Architecture Hosting Map
| Component | Recommended Host | Key Env Vars |
| --- | --- | --- |
| `database/` | Supabase Cloud (ap-south-1 Mumbai recommended) | Automated daily backups + PITR if available |
| `backend_express/` (API) | Docker container (Railway / Render / Fly.io / VPS) | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `QR_ENCRYPTION_KEY`, `CAPABILITY_TOKEN_SECRET`, `ALLOWED_ORIGINS` |
| `backend_express/` (Worker) | Separate container running `npm run worker` | Same Supabase/crypto env vars + `WORKER_ID`, `SYNC_DEBOUNCE_MS=15000` |
| `website_next/` | Vercel (HTTPS + custom domain) | `NEXT_PUBLIC_API_BASE_URL`, `API_BASE_URL` (server-side SSR proxy) |
| `mobile_flutter/` | Direct internal signed APK (event volunteers) | Built with `--dart-define=API_BASE_URL=https://<api>/api/v1` — **zero Supabase keys bundled!** |

## Required Storage Buckets (All PRIVATE)
Create three private buckets in Supabase Storage:
1. `id-cards` — cached single-card PDFs (`id-cards/<regId>/<qrId>.pdf`)
2. `imports` — uploaded XLSX/CSV source files (SHA-256 checksummed)
3. `master-excel` — versioned 7-sheet master workbook snapshots (`snapshots/<ts>_<batch>.xlsx`)

## Backup & Restore Drill (Mandatory Before Dec 26)
1. Take manual PostgreSQL backup (`pg_dump` or Supabase dashboard snapshot).
2. Restore into a fresh staging DB project.
3. Run `npm run test:rls` and `GET /api/v1/health` against the restored database.
4. Trigger `POST /api/v1/admin/sync/reconcile` to verify the 7-sheet Excel workbook rebuilds identically from the database.

## Internal Android APK Release Checklist
1. Generate release upload keystore **outside** git (`keytool -genkey -v -keystore amrut-release.jks ...`).
2. Configure `mobile_flutter/android/key.properties` (gitignored).
3. Build: `flutter build apk --release --dart-define=API_BASE_URL=https://<api-domain>/api/v1`.
4. Test APK on 2+ real Android devices (camera permission, dim/bright QR scan, Gujarati conjuncts, offline banner).
5. Distribute APK via private committee link (never commit `.apk` to git).
