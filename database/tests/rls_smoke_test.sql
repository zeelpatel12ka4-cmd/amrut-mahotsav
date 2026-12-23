-- =============================================================================
-- Amrut Mahotsav 2026 — Database Constraint & RLS Smoke Tests
-- Run with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/tests/rls_smoke_test.sql
-- =============================================================================

BEGIN;

-- 1. Shared family phone MUST succeed for two distinct registrations
DO $$
DECLARE
  v_school uuid;
  v_r1 jsonb;
  v_r2 jsonb;
  v_c1 jsonb;
  v_c2 jsonb;
  v_c_day2 jsonb;
BEGIN
  SELECT id INTO v_school FROM public.schools WHERE code = 'SRSV' LIMIT 1;

  v_r1 := public.create_event_registration(
    'Test Student One', 'test student one', '+91 9876543210', '+919876543210', false,
    NULL, NULL, v_school, NULL, 2010, 'Jotana', 'Mehsana', 'Addr 1', 1994, 'B.Sc', 'Engineer',
    's1@example.test', NULL, 'self_web', 'idem-smoke-1',
    'hash-smoke-1', NULL, 'AM26', NULL, NULL, 'anon', NULL, 'req-1', 'ip-1', '[]'::jsonb, 'new', 'confirmed'
  );

  v_r2 := public.create_event_registration(
    'Test Student Two', 'test student two', '+91 9876543210', '+919876543210', false,
    NULL, NULL, v_school, NULL, 2012, 'Jotana', 'Mehsana', 'Addr 1', 1996, 'M.Com', 'Accountant',
    's2@example.test', NULL, 'self_flutter', 'idem-smoke-2',
    'hash-smoke-2', NULL, 'AM26', NULL, NULL, 'anon', NULL, 'req-2', 'ip-1',
    jsonb_build_array(jsonb_build_object('candidate_registration_id', v_r1->>'id', 'match_score', 45, 'match_signals', '{"samePhone":true}'::jsonb, 'status', 'possible_match')),
    'possible_match', 'confirmed'
  );

  IF (v_r1->>'registration_id') = (v_r2->>'registration_id') THEN
    RAISE EXCEPTION 'FAIL: Duplicate registration_id issued';
  END IF;

  -- Idempotency replay returns original record
  IF NOT ((public.create_event_registration(
    'Test Student One', 'test student one', '+91 9876543210', '+919876543210', false,
    NULL, NULL, v_school, NULL, 2010, 'Jotana', 'Mehsana', 'Addr 1', 1994, 'B.Sc', 'Engineer',
    's1@example.test', NULL, 'self_web', 'idem-smoke-1',
    'hash-smoke-1-dup', NULL, 'AM26', NULL, NULL, 'anon', NULL, 'req-1b', 'ip-1', '[]'::jsonb, 'new', 'confirmed'
  ))->>'replayed')::boolean THEN
    RAISE EXCEPTION 'FAIL: Idempotency replay failed';
  END IF;

  -- Day 1 check-in succeeds once, 2nd scan returns already_checked_in
  v_c1 := public.record_check_in((v_r1->>'id')::uuid, DATE '2026-12-26', NULL, NULL, 'volunteer', 'qr_flutter', NULL, 'req-c1', 'ip-1');
  v_c2 := public.record_check_in((v_r1->>'id')::uuid, DATE '2026-12-26', NULL, NULL, 'volunteer', 'qr_flutter', NULL, 'req-c2', 'ip-1');
  IF v_c1->>'outcome' <> 'checked_in' OR v_c2->>'outcome' <> 'already_checked_in' THEN
    RAISE EXCEPTION 'FAIL: Same-day attendance logic broken: % / %', v_c1, v_c2;
  END IF;

  -- Day 2 check-in succeeds separately for same registration
  v_c_day2 := public.record_check_in((v_r1->>'id')::uuid, DATE '2026-12-27', NULL, NULL, 'volunteer', 'qr_web', NULL, 'req-c3', 'ip-1');
  IF v_c_day2->>'outcome' <> 'checked_in' THEN
    RAISE EXCEPTION 'FAIL: Day 2 check-in failed: %', v_c_day2;
  END IF;

  -- Immutable audit_logs blocks UPDATE
  BEGIN
    UPDATE public.audit_logs SET action = 'tampered';
    RAISE EXCEPTION 'FAIL: audit_logs allowed UPDATE!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%immutable%' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'ALL DB SMOKE ASSERTIONS PASSED (rolled back cleanly).';
END;
$$;

ROLLBACK;
