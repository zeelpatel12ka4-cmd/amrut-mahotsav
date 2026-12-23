-- =============================================================================
-- Amrut Mahotsav 2026 — Migration 0002: Triggers & Atomic RPC Functions
-- =============================================================================

-- 1. Auto-update updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['schools', 'counters', 'profiles', 'import_batches', 'event_registrations', 'sync_jobs'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t, t);
  END LOOP;
END;
$$;

-- 2. Immutable audit_logs guard (blocks routine UPDATE and DELETE)
CREATE OR REPLACE FUNCTION public.protect_audit_logs()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable: % is forbidden', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.protect_audit_logs();

-- 3. Persistent atomic rate limiter (R6)
CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_bucket_key      text,
  p_limit           integer,
  p_window_seconds  integer
)
RETURNS TABLE(allowed boolean, current_count integer, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_now timestamptz := now();
  v_row public.rate_limits%ROWTYPE;
BEGIN
  INSERT INTO public.rate_limits (bucket_key, hit_count, window_expires_at)
  VALUES (p_bucket_key, 1, v_now + make_interval(secs => p_window_seconds))
  ON CONFLICT (bucket_key) DO UPDATE SET
    hit_count = CASE
      WHEN public.rate_limits.window_expires_at <= v_now THEN 1
      ELSE public.rate_limits.hit_count + 1
    END,
    window_expires_at = CASE
      WHEN public.rate_limits.window_expires_at <= v_now THEN v_now + make_interval(secs => p_window_seconds)
      ELSE public.rate_limits.window_expires_at
    END
  RETURNING * INTO v_row;

  allowed := v_row.hit_count <= p_limit;
  current_count := v_row.hit_count;
  retry_after_seconds := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.window_expires_at - v_now)))::integer);
  RETURN NEXT;
END;
$$;

-- 4. Atomic event registration + ID + QR token + duplicate log + audit + outbox
CREATE OR REPLACE FUNCTION public.create_event_registration(
  p_full_name                text,
  p_full_name_norm           text,
  p_mobile_raw               text,
  p_mobile_e164              text,
  p_mobile_verified          boolean,
  p_whatsapp_raw             text,
  p_whatsapp_e164            text,
  p_school_id                uuid,
  p_school_other_text        text,
  p_last_study_year          integer,
  p_birth_place              text,
  p_current_city             text,
  p_current_address          text,
  p_year_of_birth            integer,
  p_qualification            text,
  p_occupation               text,
  p_email                    text,
  p_additional_note          text,
  p_source                   text,
  p_idempotency_key          text,
  p_token_hash               text,
  p_token_encrypted          text,
  p_prefix                   text,
  p_counter_id               uuid,
  p_created_by               uuid,
  p_actor_role               text,
  p_matched_alumni_id        uuid,
  p_request_id               text,
  p_ip_hash                  text,
  p_duplicate_candidates     jsonb DEFAULT '[]'::jsonb,
  p_duplicate_review_status  text  DEFAULT 'new',
  p_initial_status           text  DEFAULT 'confirmed'
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing public.event_registrations%ROWTYPE;
  v_seq bigint;
  v_reg_code text;
  v_reg_uuid uuid;
  v_qr_id uuid;
  v_cand jsonb;
  v_sync_key text;
BEGIN
  -- Idempotency check (safe against double taps / network retries)
  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.event_registrations WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'replayed', true,
        'id', v_existing.id,
        'registration_id', v_existing.registration_id,
        'status', v_existing.status,
        'duplicate_review_status', v_existing.duplicate_review_status,
        'created_at', v_existing.created_at
      );
    END IF;
  END IF;

  -- Concurrency-safe unique Registration ID
  v_seq := nextval('public.registration_seq');
  v_reg_code := COALESCE(NULLIF(btrim(p_prefix), ''), 'AM26') || '-' || lpad(v_seq::text, 6, '0');

  INSERT INTO public.event_registrations (
    registration_id, full_name, full_name_norm, mobile_raw, mobile_e164, mobile_verified,
    whatsapp_raw, whatsapp_e164, school_id, school_other_text, last_study_year,
    birth_place, current_city, current_address, year_of_birth, qualification, occupation,
    email, additional_note, source, status, duplicate_review_status, matched_alumni_id,
    counter_id, created_by, idempotency_key
  ) VALUES (
    v_reg_code, btrim(p_full_name), p_full_name_norm, p_mobile_raw, p_mobile_e164, COALESCE(p_mobile_verified, false),
    p_whatsapp_raw, p_whatsapp_e164, p_school_id, NULLIF(btrim(COALESCE(p_school_other_text, '')), ''), p_last_study_year,
    NULLIF(btrim(COALESCE(p_birth_place, '')), ''), NULLIF(btrim(COALESCE(p_current_city, '')), ''),
    NULLIF(btrim(COALESCE(p_current_address, '')), ''), p_year_of_birth,
    NULLIF(btrim(COALESCE(p_qualification, '')), ''), NULLIF(btrim(COALESCE(p_occupation, '')), ''),
    NULLIF(btrim(COALESCE(p_email, '')), ''), NULLIF(btrim(COALESCE(p_additional_note, '')), ''),
    p_source, p_initial_status, p_duplicate_review_status, p_matched_alumni_id,
    p_counter_id, p_created_by, NULLIF(btrim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING id INTO v_reg_uuid;

  -- Create opaque active QR credential
  INSERT INTO public.qr_tokens (registration_id, token_hash, token_encrypted, status, issued_by)
  VALUES (v_reg_uuid, p_token_hash, p_token_encrypted, 'active', p_created_by)
  RETURNING id INTO v_qr_id;

  -- Log any duplicate candidates for manual review (never auto-merge!)
  IF jsonb_typeof(p_duplicate_candidates) = 'array' THEN
    FOR v_cand IN SELECT * FROM jsonb_array_elements(p_duplicate_candidates) LOOP
      INSERT INTO public.duplicate_logs (
        registration_id,
        candidate_registration_id,
        candidate_alumni_id,
        match_score,
        match_signals,
        status
      ) VALUES (
        v_reg_uuid,
        NULLIF(v_cand->>'candidate_registration_id', '')::uuid,
        NULLIF(v_cand->>'candidate_alumni_id', '')::uuid,
        COALESCE((v_cand->>'match_score')::numeric, 0),
        COALESCE(v_cand->'match_signals', '{}'::jsonb),
        COALESCE(NULLIF(v_cand->>'status', ''), 'possible_match')
      );
    END LOOP;
  END IF;

  -- Audit log (NO QR token ever logged!)
  INSERT INTO public.audit_logs (actor_id, actor_role, action, target_table, target_id, after_data, request_id, ip_hash)
  VALUES (
    p_created_by, p_actor_role, 'registration.create', 'event_registrations', v_reg_uuid::text,
    jsonb_build_object(
      'registration_id', v_reg_code,
      'source', p_source,
      'status', p_initial_status,
      'duplicate_review_status', p_duplicate_review_status,
      'school_id', p_school_id,
      'last_study_year', p_last_study_year
    ),
    p_request_id, p_ip_hash
  );

  -- Outbox job (Excel failure NEVER rolls back registration)
  v_sync_key := 'reg:' || v_reg_uuid::text || ':create';
  INSERT INTO public.sync_jobs (entity_type, entity_id, operation, idempotency_key, status)
  VALUES ('event_registration', v_reg_uuid, 'upsert', v_sync_key, 'pending')
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN jsonb_build_object(
    'replayed', false,
    'id', v_reg_uuid,
    'registration_id', v_reg_code,
    'qr_token_id', v_qr_id,
    'status', p_initial_status,
    'duplicate_review_status', p_duplicate_review_status,
    'created_at', now()
  );
END;
$$;

-- 5. Atomic Day 1 / Day 2 check-in (Asia/Kolkata date enforcement)
CREATE OR REPLACE FUNCTION public.record_check_in(
  p_registration_uuid  uuid,
  p_event_date         date,
  p_counter_id         uuid,
  p_operator_id        uuid,
  p_actor_role         text,
  p_scan_method        text,
  p_offline_sheet_ref  text DEFAULT NULL,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reg public.event_registrations%ROWTYPE;
  v_existing public.attendance%ROWTYPE;
  v_new_id uuid;
  v_sync_key text;
BEGIN
  SELECT * INTO v_reg FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_reg.status = 'deactivated' THEN
    RETURN jsonb_build_object('outcome', 'deactivated', 'registration_id', v_reg.registration_id);
  END IF;

  INSERT INTO public.attendance (
    registration_id, event_date, counter_id, operator_id, scan_method, status, offline_sheet_ref
  ) VALUES (
    p_registration_uuid, p_event_date, p_counter_id, p_operator_id, p_scan_method, 'checked_in', p_offline_sheet_ref
  )
  ON CONFLICT (registration_id, event_date) WHERE status = 'checked_in' DO NOTHING
  RETURNING id INTO v_new_id;

  IF v_new_id IS NULL THEN
    SELECT * INTO v_existing
      FROM public.attendance
     WHERE registration_id = p_registration_uuid
       AND event_date = p_event_date
       AND status = 'checked_in'
     LIMIT 1;
    RETURN jsonb_build_object(
      'outcome', 'already_checked_in',
      'existing_id', v_existing.id,
      'check_in_time', v_existing.check_in_time,
      'counter_id', v_existing.counter_id,
      'event_date', p_event_date,
      'registration_id', v_reg.registration_id
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, target_table, target_id, after_data, request_id, ip_hash)
  VALUES (
    p_operator_id, p_actor_role, 'attendance.check_in', 'attendance', v_new_id::text,
    jsonb_build_object('registration_id', v_reg.registration_id, 'event_date', p_event_date, 'method', p_scan_method, 'offline_sheet_ref', p_offline_sheet_ref),
    p_request_id, p_ip_hash
  );

  v_sync_key := 'att:' || v_new_id::text || ':create';
  INSERT INTO public.sync_jobs (entity_type, entity_id, operation, idempotency_key, status)
  VALUES ('attendance', v_new_id, 'upsert', v_sync_key, 'pending')
  ON CONFLICT (idempotency_key) DO NOTHING;

  RETURN jsonb_build_object(
    'outcome', 'checked_in',
    'id', v_new_id,
    'event_date', p_event_date,
    'check_in_time', now(),
    'registration_id', v_reg.registration_id
  );
END;
$$;

-- 6. Admin-only attendance correction (mandatory reason + preserved history)
CREATE OR REPLACE FUNCTION public.correct_attendance(
  p_attendance_id  uuid,
  p_action         text, -- 'reverse' | 'move_date'
  p_new_date       date,
  p_reason         text,
  p_actor_id       uuid,
  p_actor_role     text,
  p_request_id     text DEFAULT NULL,
  p_ip_hash        text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_orig public.attendance%ROWTYPE;
  v_new_id uuid;
BEGIN
  IF p_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Forbidden: only admin or super_admin may correct attendance';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'Mandatory correction reason (min 5 chars) required';
  END IF;

  SELECT * INTO v_orig FROM public.attendance WHERE id = p_attendance_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance record not found';
  END IF;

  UPDATE public.attendance
     SET status = 'reversed',
         correction_reason = btrim(p_reason)
   WHERE id = p_attendance_id;

  IF p_action = 'move_date' AND p_new_date IS NOT NULL THEN
    INSERT INTO public.attendance (
      registration_id, event_date, counter_id, operator_id, scan_method, status, corrected_from_id, correction_reason
    ) VALUES (
      v_orig.registration_id, p_new_date, v_orig.counter_id, p_actor_id, 'admin_correction', 'checked_in', p_attendance_id, btrim(p_reason)
    )
    RETURNING id INTO v_new_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, target_table, target_id, reason, before_data, after_data, request_id, ip_hash)
  VALUES (
    p_actor_id, p_actor_role, 'attendance.correct', 'attendance', p_attendance_id::text, btrim(p_reason),
    to_jsonb(v_orig),
    jsonb_build_object('correction_action', p_action, 'new_attendance_id', v_new_id, 'new_date', p_new_date),
    p_request_id, p_ip_hash
  );

  INSERT INTO public.sync_jobs (entity_type, entity_id, operation, idempotency_key, status)
  VALUES ('attendance', p_attendance_id, 'status_change', 'att:' || p_attendance_id::text || ':corr:' || extract(epoch from now())::text, 'pending');

  RETURN jsonb_build_object('reversed_id', p_attendance_id, 'new_id', v_new_id);
END;
$$;

-- 7. Revoke and regenerate QR while retaining Registration ID
CREATE OR REPLACE FUNCTION public.revoke_and_regenerate_qr(
  p_registration_uuid  uuid,
  p_new_token_hash     text,
  p_new_token_enc      text,
  p_reason             text,
  p_actor_id           uuid,
  p_actor_role         text,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reg_code text;
  v_new_qr_id uuid;
BEGIN
  IF p_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  SELECT registration_id INTO v_reg_code FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration not found';
  END IF;

  UPDATE public.qr_tokens
     SET status = 'revoked',
         revoked_at = now(),
         revoked_by = p_actor_id,
         revoke_reason = COALESCE(NULLIF(btrim(p_reason), ''), 'Regenerated by admin')
   WHERE registration_id = p_registration_uuid
     AND status = 'active';

  INSERT INTO public.qr_tokens (registration_id, token_hash, token_encrypted, status, issued_by)
  VALUES (p_registration_uuid, p_new_token_hash, p_new_token_enc, 'active', p_actor_id)
  RETURNING id INTO v_new_qr_id;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, target_table, target_id, reason, after_data, request_id, ip_hash)
  VALUES (
    p_actor_id, p_actor_role, 'qr.regenerate', 'qr_tokens', v_new_qr_id::text,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Regenerated by admin'),
    jsonb_build_object('registration_id', v_reg_code, 'new_qr_token_id', v_new_qr_id),
    p_request_id, p_ip_hash
  );

  RETURN jsonb_build_object('registration_id', v_reg_code, 'qr_token_id', v_new_qr_id);
END;
$$;

-- 8. Durable Lease Outbox Functions (TRD Section 10 — NO short advisory lock!)
CREATE OR REPLACE FUNCTION public.claim_sync_jobs(
  p_owner          text,
  p_lease_seconds  integer DEFAULT 120,
  p_batch_size     integer DEFAULT 50
)
RETURNS SETOF public.sync_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH candidate_ids AS (
    SELECT id
      FROM public.sync_jobs
     WHERE (
       (status IN ('pending', 'retry') AND next_retry_at <= now())
       OR (status = 'leased' AND lease_expires_at <= now())
     )
     ORDER BY created_at ASC
     LIMIT p_batch_size
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.sync_jobs s
     SET status = 'leased',
         lease_owner = p_owner,
         lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         heartbeat_at = now(),
         attempt_count = s.attempt_count + 1
    FROM candidate_ids c
   WHERE s.id = c.id
  RETURNING s.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.heartbeat_sync_lease(
  p_job_ids        uuid[],
  p_owner          text,
  p_lease_seconds  integer DEFAULT 120
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.sync_jobs
     SET heartbeat_at = now(),
         lease_expires_at = now() + make_interval(secs => p_lease_seconds)
   WHERE id = ANY(p_job_ids)
     AND status = 'leased'
     AND lease_owner = p_owner;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_sync_jobs(
  p_job_ids      uuid[],
  p_owner        text,
  p_version_key  text
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.sync_jobs
     SET status = 'completed',
         uploaded_version_key = p_version_key,
         completed_at = now(),
         lease_owner = NULL,
         lease_expires_at = NULL,
         last_error = NULL
   WHERE id = ANY(p_job_ids)
     AND status = 'leased'
     AND lease_owner = p_owner;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_sync_job(
  p_job_id  uuid,
  p_owner   text,
  p_error   text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_job public.sync_jobs%ROWTYPE;
  v_backoff_sec integer;
BEGIN
  SELECT * INTO v_job FROM public.sync_jobs WHERE id = p_job_id AND lease_owner = p_owner;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_job.attempt_count >= v_job.max_attempts THEN
    UPDATE public.sync_jobs
       SET status = 'failed',
           last_error = left(p_error, 2000),
           lease_owner = NULL,
           lease_expires_at = NULL
     WHERE id = p_job_id;
  ELSE
    v_backoff_sec := CASE v_job.attempt_count
      WHEN 1 THEN 30
      WHEN 2 THEN 120
      WHEN 3 THEN 600
      ELSE 1800
    END;
    UPDATE public.sync_jobs
       SET status = 'retry',
           next_retry_at = now() + make_interval(secs => v_backoff_sec),
           last_error = left(p_error, 2000),
           lease_owner = NULL,
           lease_expires_at = NULL
     WHERE id = p_job_id;
  END IF;
END;
$$;
