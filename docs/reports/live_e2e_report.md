# Live E2E Verification Report

Date: 2026-12-23T10:34:13.981Z

- PASS: GET /health (live DB = ok)
- PASS: GET /config/public (7 canonical schools)
- PASS: POST /reference/lookup (masked prefill, NOT registered)
- PASS: POST /auth/login (Express auth proxy R2 for super_admin + volunteer)
- PASS: 20 parallel concurrent registrations (20/20 unique AM26-XXXXXX IDs)
- PASS: Idempotency-Key replay (returns original record, 0 dupes)
- PASS: Shared family mobile allowed & flagged possible_match
- PASS: Secondary duplicate check (DIFFERENT phone, same school+year+name)
- PASS: TR-FR-027 ownership check (bare ID=403, signed token=200)
- PASS: GET /qr/verify/{token} (valid=true, zero PII)
- PASS: Single Gujarati ID card PDF + Storage cache (33970 B)
- PASS: Two-day attendance (D1=201, repeat D1=409, D2=201)
- PASS: Volunteer RBAC denials (exports/settings/deactivate/dashboard = ALL 403)
- PASS: QR revoke & regenerate (old QR immediately invalid, Reg ID preserved)
- PASS: Admin exports (school_wise XLSX + custom allowlisted CSV)
- PASS: Live leased Excel worker -> private Storage (7 sheets, 22 regs, D1=1, D2=1)
- PASS: Single-upload manual reconcile (idempotent, 0 duplicates)
