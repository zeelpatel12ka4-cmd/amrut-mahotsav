-- =============================================================================
-- Amrut Mahotsav 2026 — 0010: Attendee Meal Pass Requested Quantities
-- Additive & backward-compatible (ZERO tables/rows/existing columns dropped!):
--   • Adds meal_selections.requested_qty (integer NOT NULL DEFAULT 0, 0..100)
--   • Backfills existing selected rows to requested_qty = 1 (0 if unselected)
--   • Adds atomic service_role-only RPCs:
--       1. public.save_meal_selection_quantities
--       2. public.create_registration_with_meal_qtys
--       3. public.promote_alumni_with_meal_qtys
--   • Updates existing 7-arg save_meal_selections body to keep requested_qty
--     in sync for older APK clients sending only checkbox codes.
--   • Does NOT alter save_meal_allocations or complete_checkin_and_issue_meals.
-- =============================================================================

ALTER TABLE public.meal_selections
  ADD COLUMN IF NOT EXISTS requested_qty integer NOT NULL DEFAULT 0;

ALTER TABLE public.meal_selections
  DROP CONSTRAINT IF EXISTS meal_selections_requested_qty_check;

ALTER TABLE public.meal_selections
  ADD CONSTRAINT meal_selections_requested_qty_check
  CHECK (requested_qty >= 0 AND requested_qty <= 100);

UPDATE public.meal_selections
   SET requested_qty = 1
 WHERE selected = true
   AND requested_qty = 0;

-- Keep legacy 7-arg save_meal_selections in sync with requested_qty
CREATE OR REPLACE FUNCTION public.save_meal_selections(
  p_registration_uuid  uuid,
  p_meal_codes         text[],
  p_actor_id           uuid DEFAULT NULL,
  p_actor_role         text DEFAULT 'student_public',
  p_source             text DEFAULT 'web',
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reg public.event_registrations%ROWTYPE;
  v_cfg jsonb;
  v_deadline_txt text;
  v_allow_edits boolean := true;
  v_clean_codes text[];
  v_after_codes text[];
  v_invalid_code text;
  v_before_codes text[];
  v_has_existing boolean;
  v_blocked_code text;
  v_meal record;
  v_is_sel boolean;
BEGIN
  SELECT * INTO v_reg FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_reg.status = 'deactivated' THEN
    RETURN jsonb_build_object('outcome', 'deactivated');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT btrim(c)), ARRAY[]::text[])
    INTO v_clean_codes
    FROM unnest(COALESCE(p_meal_codes, ARRAY[]::text[])) AS c
   WHERE btrim(c) <> '';

  SELECT c INTO v_invalid_code
    FROM unnest(v_clean_codes) AS c
   WHERE NOT EXISTS (
     SELECT 1 FROM public.meal_types mt WHERE mt.code = c AND mt.is_active = true
   )
   LIMIT 1;
  IF v_invalid_code IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_MEAL_CODE:%', v_invalid_code;
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.meal_selections WHERE registration_id = p_registration_uuid)
    INTO v_has_existing;

  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_before_codes
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true;

  SELECT value INTO v_cfg FROM public.system_settings WHERE key = 'meal_config';
  IF v_cfg IS NOT NULL AND p_actor_role NOT IN ('admin', 'super_admin') THEN
    v_deadline_txt := NULLIF(btrim(COALESCE(v_cfg->>'selectionDeadline', '')), '');
    v_allow_edits := COALESCE((v_cfg->>'allowSelectionEdits')::boolean, true);

    IF v_deadline_txt IS NOT NULL AND now() > v_deadline_txt::timestamptz THEN
      RAISE EXCEPTION 'SELECTION_DEADLINE_PASSED';
    END IF;
    IF v_has_existing AND NOT v_allow_edits THEN
      RAISE EXCEPTION 'SELECTION_EDITS_LOCKED';
    END IF;
  END IF;

  SELECT mt.code INTO v_blocked_code
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true
     AND NOT (mt.code = ANY(v_clean_codes))
     AND (
       EXISTS (SELECT 1 FROM public.meal_allocations ma WHERE ma.registration_id = p_registration_uuid AND ma.meal_type_id = mt.id AND ma.allocated_qty > 0)
       OR EXISTS (SELECT 1 FROM public.meal_issuances mi WHERE mi.registration_id = p_registration_uuid AND mi.meal_type_id = mt.id)
     )
   LIMIT 1;
  IF v_blocked_code IS NOT NULL AND p_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'MEAL_ALREADY_ALLOCATED:%', v_blocked_code;
  END IF;

  FOR v_meal IN SELECT id, code FROM public.meal_types WHERE is_active = true ORDER BY sort_order LOOP
    v_is_sel := (v_meal.code = ANY(v_clean_codes));
    INSERT INTO public.meal_selections (registration_id, meal_type_id, selected, requested_qty, updated_by)
    VALUES (p_registration_uuid, v_meal.id, v_is_sel, CASE WHEN v_is_sel THEN 1 ELSE 0 END, p_actor_id)
    ON CONFLICT (registration_id, meal_type_id) DO UPDATE SET
      selected = EXCLUDED.selected,
      requested_qty = CASE
        WHEN EXCLUDED.selected THEN
          CASE WHEN public.meal_selections.selected = true AND public.meal_selections.requested_qty > 0
            THEN public.meal_selections.requested_qty
            ELSE 1
          END
        ELSE 0
      END,
      updated_by = EXCLUDED.updated_by,
      updated_at = now();
  END LOOP;

  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_after_codes
    FROM public.meal_types mt
   WHERE mt.is_active = true
     AND mt.code = ANY(v_clean_codes);

  IF (NOT v_has_existing) OR (v_before_codes IS DISTINCT FROM v_after_codes) THEN
    INSERT INTO public.meal_selection_audit_logs (
      registration_id, actor_id, actor_role, before_codes, after_codes, source, request_id, ip_hash
    ) VALUES (
      p_registration_uuid, p_actor_id, p_actor_role, v_before_codes, v_after_codes, p_source, p_request_id, p_ip_hash
    );
  END IF;

  RETURN jsonb_build_object(
    'outcome', 'saved',
    'registration_id', v_reg.registration_id,
    'selected_codes', (
      SELECT COALESCE(jsonb_agg(mt.code ORDER BY mt.sort_order), '[]'::jsonb)
        FROM public.meal_selections ms
        JOIN public.meal_types mt ON mt.id = ms.meal_type_id
       WHERE ms.registration_id = p_registration_uuid
         AND ms.selected = true
    ),
    'selected_quantities', (
      SELECT COALESCE(jsonb_object_agg(mt.code, ms.requested_qty ORDER BY mt.sort_order), '{}'::jsonb)
        FROM public.meal_selections ms
        JOIN public.meal_types mt ON mt.id = ms.meal_type_id
       WHERE ms.registration_id = p_registration_uuid
         AND ms.selected = true
         AND ms.requested_qty > 0
    )
  );
END;
$$;

-- New: Save attendee's 6 meal selections WITH requested quantities (0..maxQtyPerMeal)
CREATE OR REPLACE FUNCTION public.save_meal_selection_quantities(
  p_registration_uuid  uuid,
  p_meal_items         jsonb, -- [{ "mealCode": "d1_breakfast", "quantity": 3 }]
  p_actor_id           uuid DEFAULT NULL,
  p_actor_role         text DEFAULT 'student_public',
  p_source             text DEFAULT 'web',
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reg public.event_registrations%ROWTYPE;
  v_cfg jsonb;
  v_max_qty integer := 10;
  v_deadline_txt text;
  v_allow_edits boolean := true;
  v_has_existing boolean := false;
  v_before_codes text[];
  v_after_codes text[];
  v_before_qtys jsonb;
  v_after_qtys jsonb;
  v_item jsonb;
  v_code text;
  v_qty_raw text;
  v_qty integer;
  v_qty_map jsonb := '{}'::jsonb;
  v_meal record;
  v_final_qty integer;
  v_blocked_code text;
BEGIN
  SELECT * INTO v_reg FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_reg.status = 'deactivated' THEN
    RETURN jsonb_build_object('outcome', 'deactivated');
  END IF;

  SELECT value INTO v_cfg FROM public.system_settings WHERE key = 'meal_config';
  IF v_cfg IS NOT NULL AND (v_cfg->>'maxQtyPerMeal') IS NOT NULL THEN
    v_max_qty := GREATEST(1, LEAST(100, (v_cfg->>'maxQtyPerMeal')::integer));
  END IF;

  IF p_meal_items IS NOT NULL AND jsonb_typeof(p_meal_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_MEAL_ITEMS_PAYLOAD';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_meal_items, '[]'::jsonb)) LOOP
    v_code := btrim(COALESCE(v_item->>'mealCode', ''));
    v_qty_raw := v_item->>'quantity';

    IF v_code = '' OR NOT EXISTS (SELECT 1 FROM public.meal_types mt WHERE mt.code = v_code AND mt.is_active = true) THEN
      RAISE EXCEPTION 'INVALID_MEAL_CODE:%', v_code;
    END IF;
    IF v_qty_raw IS NULL OR v_qty_raw !~ '^\d+$' THEN
      RAISE EXCEPTION 'INVALID_QUANTITY:%', v_code;
    END IF;
    v_qty := v_qty_raw::integer;
    IF v_qty < 0 OR v_qty > v_max_qty THEN
      RAISE EXCEPTION 'QUANTITY_OUT_OF_RANGE:%:%', v_code, v_max_qty;
    END IF;

    v_qty_map := jsonb_set(v_qty_map, ARRAY[v_code], to_jsonb(v_qty), true);
  END LOOP;

  SELECT EXISTS(SELECT 1 FROM public.meal_selections WHERE registration_id = p_registration_uuid)
    INTO v_has_existing;

  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_before_codes
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true;

  SELECT COALESCE(jsonb_object_agg(mt.code, ms.requested_qty ORDER BY mt.sort_order), '{}'::jsonb)
    INTO v_before_qtys
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true
     AND ms.requested_qty > 0;

  IF v_cfg IS NOT NULL AND p_actor_role NOT IN ('admin', 'super_admin') THEN
    v_deadline_txt := NULLIF(btrim(COALESCE(v_cfg->>'selectionDeadline', '')), '');
    v_allow_edits := COALESCE((v_cfg->>'allowSelectionEdits')::boolean, true);

    IF v_deadline_txt IS NOT NULL AND now() > v_deadline_txt::timestamptz THEN
      RAISE EXCEPTION 'SELECTION_DEADLINE_PASSED';
    END IF;
    IF v_has_existing AND NOT v_allow_edits THEN
      RAISE EXCEPTION 'SELECTION_EDITS_LOCKED';
    END IF;
  END IF;

  -- Non-admins cannot unselect (set qty=0) a meal that already has allocated (>0) or issued passes
  SELECT mt.code INTO v_blocked_code
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true
     AND COALESCE((v_qty_map->>mt.code)::integer, 0) = 0
     AND (
       EXISTS (SELECT 1 FROM public.meal_allocations ma WHERE ma.registration_id = p_registration_uuid AND ma.meal_type_id = mt.id AND ma.allocated_qty > 0)
       OR EXISTS (SELECT 1 FROM public.meal_issuances mi WHERE mi.registration_id = p_registration_uuid AND mi.meal_type_id = mt.id)
     )
   LIMIT 1;
  IF v_blocked_code IS NOT NULL AND p_actor_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'MEAL_ALREADY_ALLOCATED:%', v_blocked_code;
  END IF;

  FOR v_meal IN SELECT id, code FROM public.meal_types WHERE is_active = true ORDER BY sort_order LOOP
    v_final_qty := COALESCE((v_qty_map->>v_meal.code)::integer, 0);
    INSERT INTO public.meal_selections (registration_id, meal_type_id, selected, requested_qty, updated_by)
    VALUES (p_registration_uuid, v_meal.id, v_final_qty > 0, v_final_qty, p_actor_id)
    ON CONFLICT (registration_id, meal_type_id) DO UPDATE SET
      selected = EXCLUDED.selected,
      requested_qty = EXCLUDED.requested_qty,
      updated_by = EXCLUDED.updated_by,
      updated_at = now();
  END LOOP;

  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_after_codes
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true;

  SELECT COALESCE(jsonb_object_agg(mt.code, ms.requested_qty ORDER BY mt.sort_order), '{}'::jsonb)
    INTO v_after_qtys
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true
     AND ms.requested_qty > 0;

  IF (NOT v_has_existing) OR (v_before_codes IS DISTINCT FROM v_after_codes) THEN
    INSERT INTO public.meal_selection_audit_logs (
      registration_id, actor_id, actor_role, before_codes, after_codes, source, request_id, ip_hash
    ) VALUES (
      p_registration_uuid, p_actor_id, p_actor_role, v_before_codes, v_after_codes, p_source, p_request_id, p_ip_hash
    );
  END IF;

  IF (NOT v_has_existing) OR (v_before_qtys IS DISTINCT FROM v_after_qtys) THEN
    INSERT INTO public.audit_logs (
      actor_id, actor_role, action, target_table, target_id, before_data, after_data, request_id, ip_hash
    ) VALUES (
      p_actor_id, p_actor_role, 'meal_selections.set_quantities', 'meal_selections', p_registration_uuid::text,
      v_before_qtys, v_after_qtys, p_request_id, p_ip_hash
    );
  END IF;

  RETURN jsonb_build_object(
    'outcome', 'saved',
    'registration_id', v_reg.registration_id,
    'max_qty_per_meal', v_max_qty,
    'selected_codes', to_jsonb(COALESCE(v_after_codes, ARRAY[]::text[])),
    'selected_quantities', COALESCE(v_after_qtys, '{}'::jsonb)
  );
END;
$$;

-- New atomic registration + village + meal requested quantities (single transaction)
CREATE OR REPLACE FUNCTION public.create_registration_with_meal_qtys(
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
  p_village                  text,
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
  p_initial_status           text  DEFAULT 'confirmed',
  p_meal_items               jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_res jsonb;
  v_reg_uuid uuid;
  v_meal_res jsonb;
BEGIN
  v_res := public.create_event_registration(
    p_full_name, p_full_name_norm, p_mobile_raw, p_mobile_e164, p_mobile_verified,
    p_whatsapp_raw, p_whatsapp_e164, p_school_id, p_school_other_text, p_last_study_year,
    p_birth_place, COALESCE(NULLIF(btrim(COALESCE(p_current_city, '')), ''), NULLIF(btrim(COALESCE(p_village, '')), '')),
    p_current_address, p_year_of_birth, p_qualification, p_occupation, p_email, p_additional_note,
    p_source, p_idempotency_key, p_token_hash, p_token_encrypted, p_prefix, p_counter_id,
    p_created_by, p_actor_role, p_matched_alumni_id, p_request_id, p_ip_hash,
    p_duplicate_candidates, p_duplicate_review_status, p_initial_status
  );

  v_reg_uuid := (v_res->>'id')::uuid;

  IF COALESCE((v_res->>'replayed')::boolean, false) = false THEN
    UPDATE public.event_registrations
       SET village = NULLIF(btrim(COALESCE(p_village, '')), '')
     WHERE id = v_reg_uuid;

    v_meal_res := public.save_meal_selection_quantities(
      v_reg_uuid,
      COALESCE(p_meal_items, '[]'::jsonb),
      p_created_by,
      p_actor_role,
      p_source,
      p_request_id,
      p_ip_hash
    );

    RETURN v_res || jsonb_build_object(
      'selected_codes', COALESCE(v_meal_res->'selected_codes', '[]'::jsonb),
      'selected_quantities', COALESCE(v_meal_res->'selected_quantities', '{}'::jsonb)
    );
  END IF;

  RETURN v_res || jsonb_build_object(
    'selected_codes', (
      SELECT COALESCE(jsonb_agg(mt.code ORDER BY mt.sort_order), '[]'::jsonb)
        FROM public.meal_selections ms
        JOIN public.meal_types mt ON mt.id = ms.meal_type_id
       WHERE ms.registration_id = v_reg_uuid
         AND ms.selected = true
    ),
    'selected_quantities', (
      SELECT COALESCE(jsonb_object_agg(mt.code, ms.requested_qty ORDER BY mt.sort_order), '{}'::jsonb)
        FROM public.meal_selections ms
        JOIN public.meal_types mt ON mt.id = ms.meal_type_id
       WHERE ms.registration_id = v_reg_uuid
         AND ms.selected = true
         AND ms.requested_qty > 0
    )
  );
END;
$$;

-- New atomic pre-registered promotion + requested meal quantities (single transaction)
CREATE OR REPLACE FUNCTION public.promote_alumni_with_meal_qtys(
  p_alumni_id          uuid,
  p_meal_items         jsonb,
  p_token_hash         text,
  p_token_encrypted    text,
  p_prefix             text,
  p_actor_id           uuid DEFAULT NULL,
  p_actor_role         text DEFAULT 'student_self',
  p_source             text DEFAULT 'web_attend',
  p_override_school_id uuid DEFAULT NULL,
  p_override_year      integer DEFAULT NULL,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_alum public.alumni_master%ROWTYPE;
  v_existing public.event_registrations%ROWTYPE;
  v_reg_res jsonb;
  v_reg_uuid uuid;
  v_reg_code text;
  v_promoted boolean := false;
  v_meal_res jsonb;
  v_resolved_school_id uuid;
  v_resolved_school_other text;
BEGIN
  SELECT * INTO v_alum FROM public.alumni_master WHERE id = p_alumni_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  SELECT * INTO v_existing
    FROM public.event_registrations
   WHERE matched_alumni_id = p_alumni_id
     AND status <> 'deactivated'
   ORDER BY created_at ASC
   LIMIT 1;

  IF FOUND THEN
    v_reg_uuid := v_existing.id;
    v_reg_code := v_existing.registration_id;
  ELSE
    v_resolved_school_id := COALESCE(p_override_school_id, v_alum.school_id);
    v_resolved_school_other := CASE
      WHEN v_resolved_school_id IS NULL
        THEN COALESCE(NULLIF(btrim(COALESCE(v_alum.school_raw, '')), ''), 'Not specified (Pre-registered)')
      ELSE NULL
    END;

    BEGIN
      v_reg_res := public.create_event_registration(
        v_alum.full_name_raw,
        v_alum.full_name_norm,
        COALESCE(v_alum.mobile_raw, ''),
        COALESCE(v_alum.mobile_e164, COALESCE(v_alum.mobile_raw, '')),
        false,
        v_alum.whatsapp_raw,
        v_alum.whatsapp_e164,
        v_resolved_school_id,
        v_resolved_school_other,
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
        'promote:' || p_alumni_id::text,
        p_token_hash,
        p_token_encrypted,
        p_prefix,
        NULL,
        p_actor_id,
        p_actor_role,
        p_alumni_id,
        p_request_id,
        p_ip_hash,
        '[]'::jsonb,
        'new',
        'confirmed'
      );
      v_reg_uuid := (v_reg_res->>'id')::uuid;
      v_reg_code := v_reg_res->>'registration_id';
      v_promoted := NOT COALESCE((v_reg_res->>'replayed')::boolean, false);
    EXCEPTION WHEN unique_violation THEN
      SELECT * INTO v_existing
        FROM public.event_registrations
       WHERE matched_alumni_id = p_alumni_id
         AND status <> 'deactivated'
       ORDER BY created_at ASC
       LIMIT 1;
      IF NOT FOUND THEN RAISE; END IF;
      v_reg_uuid := v_existing.id;
      v_reg_code := v_existing.registration_id;
      v_promoted := false;
    END;

    IF v_promoted THEN
      UPDATE public.event_registrations
         SET village = NULLIF(btrim(COALESCE(v_alum.current_city_raw, '')), '')
       WHERE id = v_reg_uuid AND village IS NULL;
    END IF;
  END IF;

  v_meal_res := public.save_meal_selection_quantities(
    v_reg_uuid,
    COALESCE(p_meal_items, '[]'::jsonb),
    p_actor_id,
    p_actor_role,
    p_source,
    p_request_id,
    p_ip_hash
  );

  RETURN jsonb_build_object(
    'outcome', 'ok',
    'promoted', v_promoted,
    'id', v_reg_uuid,
    'registration_id', v_reg_code,
    'selected_codes', COALESCE(v_meal_res->'selected_codes', '[]'::jsonb),
    'selected_quantities', COALESCE(v_meal_res->'selected_quantities', '{}'::jsonb)
  );
END;
$$;

-- Strict least-privilege: service_role ONLY (matches 0006, 0008, 0009 security model)
REVOKE ALL ON FUNCTION public.save_meal_selections(uuid, text[], uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_meal_selections(uuid, text[], uuid, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.save_meal_selection_quantities(uuid, jsonb, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_meal_selection_quantities(uuid, jsonb, uuid, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.create_registration_with_meal_qtys(
  text, text, text, text, boolean, text, text, uuid, text, integer, text, text, text, text,
  integer, text, text, text, text, text, text, text, text, text, uuid, uuid, text, uuid,
  text, text, jsonb, text, text, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_registration_with_meal_qtys(
  text, text, text, text, boolean, text, text, uuid, text, integer, text, text, text, text,
  integer, text, text, text, text, text, text, text, text, text, uuid, uuid, text, uuid,
  text, text, jsonb, text, text, jsonb
) TO service_role;

REVOKE ALL ON FUNCTION public.promote_alumni_with_meal_qtys(
  uuid, jsonb, text, text, text, uuid, text, text, uuid, integer, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_alumni_with_meal_qtys(
  uuid, jsonb, text, text, text, uuid, text, text, uuid, integer, text, text
) TO service_role;
