-- =============================================================================
-- Amrut Mahotsav 2026 — 0009: Auto Day 2 (27 Dec) Check-in From Meal Passes
-- Additive & backward-compatible (ZERO tables/columns/rows/constraints altered!):
--   • Adds public.auto_mark_day2_checkin_from_meals: whenever an attendee has
--     net issued_qty > 0 for ANY active meal on Day 2 (2026-12-27: breakfast,
--     lunch, or dinner), idempotently marks 2026-12-27 as checked_in via
--     public.record_check_in (preserving audit_logs + sync_jobs outbox).
--   • Extracts public._save_meal_allocations_core so BOTH:
--       1. public.save_meal_allocations (exact 8-arg signature)
--       2. public.complete_checkin_and_issue_meals (exact 10-arg signature,
--          preserving real p_scan_method on the Day 2 attendance row)
--     automatically trigger Day 2 check-in inside the same atomic transaction.
--   • Does NOT auto-reverse existing Day 2 check-ins if an Admin later reduces
--     all 27 Dec meals to 0 (manual reversal with reason on /admin/attendance).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.auto_mark_day2_checkin_from_meals(
  p_registration_uuid  uuid,
  p_counter_id         uuid,
  p_actor_id           uuid,
  p_actor_role         text,
  p_scan_method        text,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_day2_date date;
  v_has_day2_pass boolean := false;
  v_already_checked_in boolean := false;
  v_method text;
  v_res jsonb;
BEGIN
  IF p_actor_role NOT IN ('volunteer', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;

  SELECT COALESCE(NULLIF(btrim(COALESCE(value->>'day2Date', '')), '')::date, DATE '2026-12-27')
    INTO v_day2_date
    FROM public.system_settings
   WHERE key = 'event_config';
  v_day2_date := COALESCE(v_day2_date, DATE '2026-12-27');

  SELECT EXISTS (
    SELECT 1
      FROM public.meal_issuances mi
      JOIN public.meal_types mt ON mt.id = mi.meal_type_id
     WHERE mi.registration_id = p_registration_uuid
       AND mt.event_date = v_day2_date
       AND mt.is_active = true
     GROUP BY mi.meal_type_id
    HAVING COALESCE(SUM(mi.issued_qty), 0) > 0
  ) INTO v_has_day2_pass;

  IF NOT v_has_day2_pass THEN
    SELECT EXISTS (
      SELECT 1
        FROM public.attendance
       WHERE registration_id = p_registration_uuid
         AND event_date = v_day2_date
         AND status = 'checked_in'
    ) INTO v_already_checked_in;

    RETURN jsonb_build_object(
      'day2_date', v_day2_date,
      'triggered', false,
      'outcome', CASE WHEN v_already_checked_in THEN 'already_checked_in' ELSE 'not_triggered' END,
      'day2_checked_in', v_already_checked_in,
      'day2_checked_in_now', false
    );
  END IF;

  v_method := CASE
    WHEN p_scan_method IN (
      'qr_flutter', 'qr_web', 'manual_flutter', 'manual_web',
      'self_mobile_checkin', 'volunteer_mobile_checkin',
      'offline_sheet', 'admin_correction'
    ) THEN p_scan_method
    ELSE 'manual_web'
  END;

  v_res := public.record_check_in(
    p_registration_uuid,
    v_day2_date,
    p_counter_id,
    p_actor_id,
    p_actor_role,
    v_method,
    NULL,
    p_request_id,
    p_ip_hash
  );

  IF (v_res->>'outcome') = 'checked_in' THEN
    INSERT INTO public.audit_logs (actor_id, actor_role, action, target_table, target_id, after_data, request_id, ip_hash)
    VALUES (
      p_actor_id,
      p_actor_role,
      'attendance.auto_day2_from_meals',
      'attendance',
      v_res->>'id',
      jsonb_build_object(
        'registration_id', v_res->>'registration_id',
        'event_date', v_day2_date,
        'trigger', 'day2_meal_pass',
        'scan_method', v_method
      ),
      p_request_id,
      p_ip_hash
    );
  END IF;

  RETURN jsonb_build_object(
    'day2_date', v_day2_date,
    'triggered', true,
    'outcome', v_res->>'outcome',
    'day2_checked_in', (v_res->>'outcome') IN ('checked_in', 'already_checked_in'),
    'day2_checked_in_now', (v_res->>'outcome') = 'checked_in'
  );
END;
$$;

-- Internal shared core (NOT overloaded; preserves exact 8-arg save_meal_allocations)
CREATE OR REPLACE FUNCTION public._save_meal_allocations_core(
  p_registration_uuid  uuid,
  p_allocations        jsonb,
  p_counter_id         uuid,
  p_actor_id           uuid,
  p_actor_role         text,
  p_reason             text,
  p_request_id         text,
  p_ip_hash            text,
  p_scan_method        text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reg public.event_registrations%ROWTYPE;
  v_cfg jsonb;
  v_max_qty integer := 10;
  v_item jsonb;
  v_code text;
  v_qty_raw text;
  v_qty integer;
  v_mt public.meal_types%ROWTYPE;
  v_sel_before text[];
  v_sel_after text[];
  v_existing public.meal_allocations%ROWTYPE;
  v_has_existing boolean := false;
  v_saved_id uuid;
  v_issued integer;
  v_delta_issue integer;
  v_is_admin boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_selection_changed boolean := false;
  v_day2 jsonb;
BEGIN
  IF p_actor_role NOT IN ('volunteer', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;
  v_is_admin := p_actor_role IN ('admin', 'super_admin');

  SELECT * INTO v_reg FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_reg.status = 'deactivated' THEN
    RETURN jsonb_build_object('outcome', 'deactivated');
  END IF;

  SELECT value INTO v_cfg FROM public.system_settings WHERE key = 'meal_config';
  IF v_cfg IS NOT NULL AND (v_cfg->>'maxQtyPerMeal') IS NOT NULL THEN
    v_max_qty := GREATEST(1, (v_cfg->>'maxQtyPerMeal')::integer);
  END IF;

  IF jsonb_typeof(p_allocations) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ALLOCATIONS_PAYLOAD';
  END IF;

  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_sel_before
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_allocations) LOOP
    v_code := btrim(COALESCE(v_item->>'mealCode', ''));
    v_qty_raw := v_item->>'quantity';

    IF v_qty_raw IS NULL OR v_qty_raw !~ '^\d+$' THEN
      RAISE EXCEPTION 'INVALID_QUANTITY:%', v_code;
    END IF;
    v_qty := v_qty_raw::integer;

    IF v_qty < 0 OR v_qty > v_max_qty THEN
      RAISE EXCEPTION 'QUANTITY_OUT_OF_RANGE:%:%', v_code, v_max_qty;
    END IF;

    SELECT * INTO v_mt FROM public.meal_types WHERE code = v_code AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_MEAL_CODE:%', v_code;
    END IF;

    -- Auto-select meal if volunteer adds qty > 0 even when attendee hadn't pre-selected it!
    IF v_qty > 0 THEN
      INSERT INTO public.meal_selections (registration_id, meal_type_id, selected, updated_by)
      VALUES (p_registration_uuid, v_mt.id, true, p_actor_id)
      ON CONFLICT (registration_id, meal_type_id)
      DO UPDATE SET selected = true, updated_by = p_actor_id, updated_at = now()
      WHERE public.meal_selections.selected IS DISTINCT FROM true;
      IF FOUND THEN
        v_selection_changed := true;
      END IF;
    END IF;

    SELECT * INTO v_existing
      FROM public.meal_allocations
     WHERE registration_id = p_registration_uuid
       AND meal_type_id = v_mt.id
     FOR UPDATE;
    v_has_existing := FOUND;

    SELECT COALESCE(SUM(issued_qty), 0)::integer INTO v_issued
      FROM public.meal_issuances
     WHERE registration_id = p_registration_uuid
       AND meal_type_id = v_mt.id;

    -- Reducing already-issued quantity requires Admin / Super Admin + reason
    IF v_qty < v_issued THEN
      IF NOT v_is_admin THEN
        RAISE EXCEPTION 'BELOW_ISSUED_QTY:%:%', v_code, v_issued;
      END IF;
      IF p_reason IS NULL OR char_length(btrim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'EDIT_REASON_REQUIRED:%', v_code;
      END IF;
    END IF;

    IF v_has_existing THEN
      IF v_existing.allocated_qty <> v_qty THEN
        UPDATE public.meal_allocations
           SET allocated_qty = v_qty,
               allocated_by = COALESCE(v_existing.allocated_by, p_actor_id),
               allocated_at = CASE WHEN v_existing.allocated_qty = 0 AND v_qty > 0 THEN now() ELSE v_existing.allocated_at END,
               counter_id = COALESCE(p_counter_id, v_existing.counter_id),
               updated_by = p_actor_id,
               updated_at = now()
         WHERE id = v_existing.id
         RETURNING id INTO v_saved_id;

        INSERT INTO public.meal_allocation_audit_logs (
          registration_id, meal_type_id, action, actor_id, actor_role, desk_counter_id,
          before_qty, after_qty, delta_qty, reason, request_id, ip_hash
        ) VALUES (
          p_registration_uuid, v_mt.id,
          CASE WHEN v_existing.allocated_qty = 0 THEN 'allocate' ELSE 'update_allocation' END,
          p_actor_id, p_actor_role, p_counter_id,
          v_existing.allocated_qty, v_qty, v_qty - v_existing.allocated_qty,
          NULLIF(btrim(COALESCE(p_reason, '')), ''), p_request_id, p_ip_hash
        );
      ELSE
        v_saved_id := v_existing.id;
      END IF;
    ELSE
      INSERT INTO public.meal_allocations (
        registration_id, meal_type_id, allocated_qty, allocated_by, counter_id, allocated_at, updated_by
      ) VALUES (
        p_registration_uuid, v_mt.id, v_qty, p_actor_id, p_counter_id, now(), p_actor_id
      )
      RETURNING id INTO v_saved_id;

      IF v_qty > 0 THEN
        INSERT INTO public.meal_allocation_audit_logs (
          registration_id, meal_type_id, action, actor_id, actor_role, desk_counter_id,
          before_qty, after_qty, delta_qty, reason, request_id, ip_hash
        ) VALUES (
          p_registration_uuid, v_mt.id, 'allocate',
          p_actor_id, p_actor_role, p_counter_id,
          0, v_qty, v_qty, NULLIF(btrim(COALESCE(p_reason, '')), ''), p_request_id, p_ip_hash
        );
      END IF;
    END IF;

    -- Auto-issue exact delta into meal_issuances (no separate meal counter required!)
    v_delta_issue := v_qty - v_issued;
    IF v_delta_issue <> 0 THEN
      INSERT INTO public.meal_issuances (
        registration_id, meal_type_id, meal_counter_id, issued_qty, issued_by, note
      ) VALUES (
        p_registration_uuid,
        v_mt.id,
        NULL,
        v_delta_issue,
        p_actor_id,
        CASE
          WHEN v_delta_issue > 0 THEN 'Auto-issued at check-in desk'
          ELSE 'Admin adjustment: ' || btrim(COALESCE(p_reason, 'Correction'))
        END
      );

      INSERT INTO public.meal_allocation_audit_logs (
        registration_id, meal_type_id, action, actor_id, actor_role, desk_counter_id, meal_counter_id,
        before_qty, after_qty, delta_qty, reason, request_id, ip_hash
      ) VALUES (
        p_registration_uuid, v_mt.id, 'issue',
        p_actor_id, p_actor_role, p_counter_id, NULL,
        v_issued, v_qty, v_delta_issue,
        CASE
          WHEN v_delta_issue > 0 THEN COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Auto-issued at check-in desk')
          ELSE btrim(COALESCE(p_reason, 'Admin adjustment'))
        END,
        p_request_id, p_ip_hash
      );
    END IF;

    v_results := v_results || jsonb_build_object(
      'meal_code', v_code,
      'allocated_qty', v_qty,
      'issued_qty', v_qty,
      'allocation_id', v_saved_id
    );
  END LOOP;

  IF v_selection_changed THEN
    SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
      INTO v_sel_after
      FROM public.meal_selections ms
      JOIN public.meal_types mt ON mt.id = ms.meal_type_id
     WHERE ms.registration_id = p_registration_uuid
       AND ms.selected = true;

    INSERT INTO public.meal_selection_audit_logs (
      registration_id, actor_id, actor_role, before_codes, after_codes, source, request_id, ip_hash
    ) VALUES (
      p_registration_uuid, p_actor_id, p_actor_role,
      COALESCE(v_sel_before, ARRAY[]::text[]),
      COALESCE(v_sel_after, ARRAY[]::text[]),
      'volunteer_desk_allocation',
      p_request_id, p_ip_hash
    );
  END IF;

  -- Auto-mark Day 2 (27 Dec) checked in if ANY 27 Dec meal has net issued_qty > 0
  v_day2 := public.auto_mark_day2_checkin_from_meals(
    p_registration_uuid,
    p_counter_id,
    p_actor_id,
    p_actor_role,
    p_scan_method,
    p_request_id,
    p_ip_hash
  );

  RETURN jsonb_build_object(
    'outcome', 'ok',
    'registration_id', v_reg.registration_id,
    'max_qty_per_meal', v_max_qty,
    'updated', v_results,
    'day2_date', v_day2->'day2_date',
    'day2_checked_in', COALESCE((v_day2->>'day2_checked_in')::boolean, false),
    'day2_checked_in_now', COALESCE((v_day2->>'day2_checked_in_now')::boolean, false)
  );
END;
$$;

-- Preserves exact 8-arg signature for PostgREST / POST /api/v1/meals/allocations
CREATE OR REPLACE FUNCTION public.save_meal_allocations(
  p_registration_uuid  uuid,
  p_allocations        jsonb,
  p_counter_id         uuid,
  p_actor_id           uuid,
  p_actor_role         text,
  p_reason             text DEFAULT NULL,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN public._save_meal_allocations_core(
    p_registration_uuid,
    p_allocations,
    p_counter_id,
    p_actor_id,
    p_actor_role,
    p_reason,
    p_request_id,
    p_ip_hash,
    'manual_web'
  );
END;
$$;

-- Preserves exact 10-arg signature; forwards real p_scan_method for Day 2 attendance
CREATE OR REPLACE FUNCTION public.complete_checkin_and_issue_meals(
  p_registration_uuid  uuid,
  p_allocations        jsonb,
  p_event_date         date,
  p_counter_id         uuid,
  p_actor_id           uuid,
  p_actor_role         text,
  p_scan_method        text,
  p_reason             text DEFAULT NULL,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_checkin jsonb;
  v_meals jsonb;
  v_outcome text;
BEGIN
  IF p_actor_role NOT IN ('volunteer', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;

  v_checkin := public.record_check_in(
    p_registration_uuid,
    p_event_date,
    p_counter_id,
    p_actor_id,
    p_actor_role,
    p_scan_method,
    NULL,
    p_request_id,
    p_ip_hash
  );

  v_outcome := v_checkin->>'outcome';
  IF v_outcome IN ('not_found', 'deactivated') THEN
    RETURN v_checkin;
  END IF;

  v_meals := public._save_meal_allocations_core(
    p_registration_uuid,
    COALESCE(p_allocations, '[]'::jsonb),
    p_counter_id,
    p_actor_id,
    p_actor_role,
    p_reason,
    p_request_id,
    p_ip_hash,
    p_scan_method
  );

  IF (v_meals->>'outcome') IN ('not_found', 'deactivated') THEN
    RETURN v_meals;
  END IF;

  RETURN jsonb_build_object(
    'outcome', 'ok',
    'registration_id', v_meals->>'registration_id',
    'checked_in_now', (v_outcome = 'checked_in'),
    'event_date', p_event_date,
    'check_in_time', v_checkin->>'check_in_time',
    'day2_date', v_meals->'day2_date',
    'day2_checked_in', COALESCE((v_meals->>'day2_checked_in')::boolean, false),
    'day2_checked_in_now', COALESCE((v_meals->>'day2_checked_in_now')::boolean, false),
    'max_qty_per_meal', v_meals->'max_qty_per_meal',
    'updated', v_meals->'updated'
  );
END;
$$;

-- Strict least-privilege: service_role ONLY (matches 0006 & 0008 security model)
REVOKE ALL ON FUNCTION public.auto_mark_day2_checkin_from_meals(uuid, uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_mark_day2_checkin_from_meals(uuid, uuid, uuid, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public._save_meal_allocations_core(uuid, jsonb, uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._save_meal_allocations_core(uuid, jsonb, uuid, uuid, text, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.save_meal_allocations(uuid, jsonb, uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_meal_allocations(uuid, jsonb, uuid, uuid, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.complete_checkin_and_issue_meals(uuid, jsonb, date, uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_checkin_and_issue_meals(uuid, jsonb, date, uuid, uuid, text, text, text, text, text) TO service_role;
