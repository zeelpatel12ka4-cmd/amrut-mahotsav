# Offline Event-Day Contingency & Reconciliation Runbook (TR-FR-026)

Event: **Amrut Mahotsav 2026** (26–27 December 2026)

## Golden Rule
**Offline QR acceptance is strictly disabled.** Neither the Flutter Android app nor the Website may mark an attendee as "Checked In" without live server confirmation from `/api/v1/check-ins`.

## Step 1: Detecting Outage
- Flutter app displays a prominent red **"ઓફલાઇન / Offline — No internet connection"** banner and disables check-in submission.
- Website backup scanner (`/admin/check-in`) displays the same warning on network failure.

## Step 2: Immediate Fallback — Numbered Paper Attendance Sheets
1. Counter Lead switches immediately to pre-printed **numbered offline sheets** (generate from `/admin/attendance` → *Print Blank Offline Sheets* before Day 1!).
2. Each sheet must record:
   - Sheet Reference ID (e.g., `OFF-D1-C2-001`)
   - Event Date (`2026-12-26` or `2026-12-27`)
   - Counter Name / Code & Operator Name
   - Attendee `Registration ID` (`AM26-XXXXXX`) if available, OR Full Name + Mobile + School + Last Study Year
   - Approximate Arrival Time & Paper Row Number
3. Tell attendees verbally if they are queued for reconciliation; **do not** double-issue duplicate registrations while offline.

## Step 3: Post-Outage Reconciliation (Designated Offline Owner)
1. Confirm live connectivity and `/api/v1/health` returns `200 OK`.
2. Designated Admin logs into `/admin/attendance` → **Offline Reconciliation**.
3. Upload CSV/JSON or enter rows with exact `offline_sheet_ref` (e.g., `OFF-D1-C2-001#14`).
4. Backend executes `POST /api/v1/admin/offline-reconcile`:
   - Existing same-day check-ins are **flagged as conflicts** (never overwritten silently!).
   - Unresolved/unknown IDs are placed in the reconciliation exception report for manual verification.
   - Confirmed rows insert into `attendance` with `scan_method = 'offline_sheet'`, `offline_sheet_ref`, original operator note, and full `audit_logs` entry.
5. Verify Excel sync queue (`/admin/sync`) finishes updating the master 7-sheet workbook before signing off the sheet.
6. Physically archive signed paper sheets with the committee secretary.
