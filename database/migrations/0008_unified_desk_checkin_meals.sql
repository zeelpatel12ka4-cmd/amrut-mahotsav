-- =============================================================================
-- Amrut Mahotsav 2026 — 0008: Unified Single Check-in + Auto-Issued 6-Meal Passes
-- Additive & backward-compatible (ZERO tables/rows dropped!):
--   • Makes meal_issuances.meal_counter_id nullable (no meal counters required)
--   • Allows non-zero adjustment rows in meal_issuances for Admin reductions
--   • Updates save_meal_allocations: all 6 meals editable by ANY active volunteer,
--     auto-selects unselected meals when qty > 0, and auto-issues delta into
--     meal_issuances so Admin Meal Pass Management updates immediately.
--   • Adds atomic complete_checkin_and_issue_meals RPC (1-click desk flow).
-- =============================================================================

ALTER TABLE public.meal_issuances
  ALTER COLUMN meal_counter_id DROP NOT NULL;

ALTER TABLE public.meal_issuances
  DROP CONSTRAINT IF EXISTS meal_issuances_issued_qty_check;

ALTER TABLE public.meal_issuances
  ADD CONSTRAINT meal_issuances_issued_qty_check CHECK (issued_qty <> 0);

-- Updated save_meal_allocations: all 6 meals editable, no per-volunteer lock,
-- auto-selects meal when qty > 0, auto-issues delta directly into meal_issuances.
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

  RETURN jsonb_build_object(
    'outcome', 'ok',
    'registration_id', v_reg.registration_id,
    'max_qty_per_meal', v_max_qty,
    'updated', v_results
  );
END;
$$;

-- New atomic single check-in + 6-meal allocation + auto-issue RPC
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

  v_meals := public.save_meal_allocations(
    p_registration_uuid,
    COALESCE(p_allocations, '[]'::jsonb),
    p_counter_id,
    p_actor_id,
    p_actor_role,
    p_reason,
    p_request_id,
    p_ip_hash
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
    'max_qty_per_meal', v_meals->'max_qty_per_meal',
    'updated', v_meals->'updated'
  );
END;
$$;

-- Strict least-privilege: service_role ONLY (matches 0006 security model)
REVOKE ALL ON FUNCTION public.save_meal_allocations(uuid, jsonb, uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_meal_allocations(uuid, jsonb, uuid, uuid, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.complete_checkin_and_issue_meals(uuid, jsonb, date, uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_checkin_and_issue_meals(uuid, jsonb, date, uuid, uuid, text, text, text, text, text) TO service_role;
