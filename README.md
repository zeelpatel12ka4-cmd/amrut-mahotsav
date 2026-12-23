# Amrut Mahotsav 2026 — Smart Alumni Registration, QR Check-in & Admin Management System

Legacy Period: **1952–2026** | Event Dates: **26–27 December 2026**

4-part API-first monorepo implementing **TRD v1 + PRD v1**:

| Folder | Stack | Purpose |
| --- | --- | --- |
| `database/` | Supabase PostgreSQL + Auth + Storage | 13 tables, atomic RPCs, durable job leases, RLS defense in depth, seed data |
| `backend_express/` | Node.js LTS + Express 5 + TypeScript | Shared `/api/v1` REST API, Express-proxied Auth (`R2`), Zod→OpenAPI (`R3`), Gujarati Playwright PDFs (`R5`), leased 7-sheet Excel outbox worker (`R4`), alumni profiler/importer |
| `website_next/` | Next.js 16 + React 19 + Tailwind v4 | Bilingual GU/EN public site, self-registration (`R7`), QR verify landing, full Admin Portal, backup web QR check-in (`R8`) |
| `mobile_flutter/` | Flutter 3.47 + Dart 3.13 (Material 3) | Dedicated native Android app (volunteer counter, search-first reg, native CameraX QR check-in, student digital pass, offline guard) |
| `docs/` | PRD, TRD, OpenAPI, Runbooks | Archived specs, generated `docs/API/openapi.json`, offline & deployment runbooks |

## Quick Start (Local Development)

1. **Database:** Start Supabase (cloud project or `npx supabase start` inside `database/`), apply `database/migrations/0001..0003.sql`, and run `database/seeds/001_seed.sql`.
2. **Backend API & Worker:**
   ```powershell
   cd backend_express
   Copy-Item .env.example .env   # Fill Supabase URL/keys & 32-byte QR_ENCRYPTION_KEY
   npm install
   npx playwright install chromium
   npm run openapi:generate
   npm run dev                   # REST API on http://localhost:4000
   npm run worker                # Separate leased Excel outbox worker
   ```
3. **Website & Admin Portal:**
   ```powershell
   cd website_next
   Copy-Item .env.example .env.local
   npm install
   npm run dev                   # Next.js on http://localhost:3000
   ```
4. **Flutter Android App:**
   ```powershell
   cd mobile_flutter
   flutter pub get
   flutter run --dart-define=API_BASE_URL=http://<YOUR_PC_LAN_IP>:4000/api/v1
   ```
   Build internal APK:
   ```powershell
   flutter build apk --release --dart-define=API_BASE_URL=https://<api-domain>/api/v1
   ```
   > **JDK note:** `android/gradle.properties` pins `org.gradle.java.home` to Android Studio's bundled JBR (JDK 21) so JDK 26 does not break Gradle.

## Core Non-Negotiable Rules
- `alumni_master` is **reference data only**; never auto-creates event registrations.
- Mobile number is a **matching signal**, never a unique person key (shared family numbers allowed).
- **No student photos**, **no payments**, **no PII in QR codes**, **no silent auto-merge/delete**.
- **Supabase PostgreSQL is authoritative**; Excel is an idempotent, debounced, versioned snapshot.
- **Offline check-in uses numbered paper sheets only** — never fake offline QR acceptance.
