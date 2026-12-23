-- =============================================================================
-- Amrut Mahotsav 2026 — Migration 0005: Pre-registered Alumni Mobile Check-in
-- Supports promoting an alumni_master row to event_registrations + marking
-- attendance in ONE atomic click, without fabricating missing legacy years!
-- =============================================================================

-- 1. Allow 'alumni_preregistered' source (distinguishes promoted Excel alumni)
ALTER TABLE public.event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_source_check;

ALTER TABLE public.event_registrations
  ADD CONSTRAINT event_registrations_source_check
  CHECK (source IN (
    'self_web', 'self_flutter',
    'volunteer_web', 'volunteer_flutter',
    'admin_manual', 'bulk_import',
    'alumni_preregistered'
  ));

-- 2. Allow NULL last_study_year ONLY for promoted legacy alumni rows whose
--    source workbook row was blank/outlier (never invent fake years!).
ALTER TABLE public.event_registrations
  ALTER COLUMN last_study_year DROP NOT NULL;

ALTER TABLE public.event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_last_study_year_check;

ALTER TABLE public.event_registrations
  ADD CONSTRAINT event_registrations_last_study_year_check
  CHECK (
    (last_study_year IS NOT NULL AND last_study_year BETWEEN 1930 AND 2026)
    OR (last_study_year IS NULL AND source = 'alumni_preregistered')
  );

-- 3. Ensure one alumni_master record can be promoted at most once (idempotent!)
CREATE UNIQUE INDEX IF NOT EXISTS idx_event_reg_unique_promoted_alumni
  ON public.event_registrations (matched_alumni_id)
  WHERE matched_alumni_id IS NOT NULL AND source = 'alumni_preregistered';

-- 4. Allow 'self_mobile_checkin' & 'volunteer_mobile_checkin' scan methods
ALTER TABLE public.attendance
  DROP CONSTRAINT IF EXISTS attendance_scan_method_check;

ALTER TABLE public.attendance
  ADD CONSTRAINT attendance_scan_method_check
  CHECK (scan_method IN (
    'qr_flutter', 'qr_web',
    'manual_flutter', 'manual_web',
    'self_mobile_checkin', 'volunteer_mobile_checkin',
    'offline_sheet', 'admin_correction'
  ));

-- 5. Enable selfCheckInByMobileEnabled flag inside system_settings['event_config']
UPDATE public.system_settings
   SET value = value || '{"selfCheckInByMobileEnabled": true}'::jsonb
 WHERE key = 'event_config';

-- 6. Atomic RPC: promote alumni_master -> event_registrations (if not yet promoted)
--    AND record Day 1 / Day 2 attendance in ONE transaction!
CREATE OR REPLACE FUNCTION public.promote_and_check_in_alumni(
  p_alumni_id         uuid,
  p_event_date        date,
  p_token_hash        text,
  p_token_encrypted   text,
  p_prefix            text,
  p_scan_method       text,
  p_counter_id        uuid,
  p_operator_id       uuid,
  p_actor_role        text,
  p_override_school_id uuid DEFAULT NULL,
  p_override_year     integer DEFAULT NULL,
  p_request_id        text DEFAULT NULL,
  p_ip_hash           text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_alum public.alumni_master%ROWTYPE;
  v_reg public.event_registrations%ROWTYPE;
  v_seq bigint;
  v_reg_code text;
  v_reg_uuid uuid;
  v_qr_id uuid;
  v_att jsonb;
  v_promoted boolean := false;
BEGIN
  SELECT * INTO v_alum FROM public.alumni_master WHERE id = p_alumni_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  -- Check if this alumni_master row was already promoted
  SELECT * INTO v_reg
    FROM public.event_registrations
   WHERE matched_alumni_id = p_alumni_id
     AND status <> 'deactivated'
   ORDER BY created_at ASC
   LIMIT 1;

  IF NOT FOUND THEN
    v_seq := nextval('public.registration_seq');
    v_reg_code := COALESCE(NULLIF(btrim(p_prefix), ''), 'AM26') || '-' || lpad(v_seq::text, 6, '0');

    INSERT INTO public.event_registrations (
      registration_id, full_name, full_name_norm,
      mobile_raw, mobile_e164, mobile_verified,
      whatsapp_raw, whatsapp_e164,
      school_id, school_other_text, last_study_year,
      birth_place, current_city, current_address, year_of_birth,
      qualification, occupation, email, additional_note,
      source, status, duplicate_review_status, matched_alumni_id,
      counter_id, created_by
    ) VALUES (
      v_reg_code,
      v_alum.full_name_raw,
      v_alum.full_name_norm,
      COALESCE(v_alum.mobile_raw, ''),
      COALESCE(v_alum.mobile_e164, COALESCE(v_alum.mobile_raw, '')),
      false,
      v_alum.whatsapp_raw,
      v_alum.whatsapp_e164,
      COALESCE(p_override_school_id, v_alum.school_id),
      CASE
        WHEN COALESCE(p_override_school_id, v_alum.school_id) IS NULL
          THEN COALESCE(NULLIF(btrim(COALESCE(v_alum.school_raw, '')), ''), 'Not specified (Pre-registered)')
        ELSE NULL
      END,
      COALESCE(p_override_year, v_alum.last_study_year_num),
      v_alum.birth_place_raw,
      v_alum.current_city_raw,
      v_alum.current_address_raw,
      v_alum.year_of_birth_num,
      v_alum.qualification_raw,
      v_alum.occupation_raw,
      v_alum.email_raw,
      v_alum.additional_note_raw,
      'alumni_preregistered',
      'confirmed',
      'new',
      v_alum.id,
      p_counter_id,
      p_operator_id
    )
    ON CONFLICT (matched_alumni_id) WHERE matched_alumni_id IS NOT NULL AND source = 'alumni_preregistered'
    DO NOTHING
    RETURNING id INTO v_reg_uuid;

    IF v_reg_uuid IS NULL THEN
      -- Lost concurrent race; reuse winner
      SELECT * INTO v_reg
        FROM public.event_registrations
       WHERE matched_alumni_id = p_alumni_id
         AND source = 'alumni_preregistered'
       LIMIT 1;
      v_reg_uuid := v_reg.id;
      v_reg_code := v_reg.registration_id;
    ELSE
      v_promoted := true;
      INSERT INTO public.qr_tokens (registration_id, token_hash, token_encrypted, status, issued_by)
      VALUES (v_reg_uuid, p_token_hash, p_token_encrypted, 'active', p_operator_id)
      RETURNING id INTO v_qr_id;

      INSERT INTO public.audit_logs (actor_id, actor_role, action, target_table, target_id, after_data, request_id, ip_hash)
      VALUES (
        p_operator_id, p_actor_role, 'alumni.promote_on_checkin', 'event_registrations', v_reg_uuid::text,
        jsonb_build_object('registration_id', v_reg_code, 'alumni_id', p_alumni_id, 'source', 'alumni_preregistered'),
        p_request_id, p_ip_hash
      );

      INSERT INTO public.sync_jobs (entity_type, entity_id, operation, idempotency_key, status)
      VALUES ('event_registration', v_reg_uuid, 'upsert', 'reg:' || v_reg_uuid::text || ':promote', 'pending')
      ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
  ELSE
    v_reg_uuid := v_reg.id;
    v_reg_code := v_reg.registration_id;
  END IF;

  -- Record attendance for active event day (enforces max 1 successful check-in/day)
  v_att := public.record_check_in(
    v_reg_uuid, p_event_date, p_counter_id, p_operator_id, p_actor_role,
    p_scan_method, NULL, p_request_id, p_ip_hash
  );

  RETURN jsonb_build_object(
    'outcome', v_att->>'outcome',
    'promoted', v_promoted,
    'id', v_reg_uuid,
    'registration_id', v_reg_code,
    'event_date', p_event_date,
    'attendance', v_att
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.promote_and_check_in_alumni FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_and_check_in_alumni TO service_role;
