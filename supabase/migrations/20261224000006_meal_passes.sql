-- =============================================================================
-- Amrut Mahotsav 2026 — Migration 0006: Simplified Registration + Meal Passes
-- ADDITIVE & NON-DESTRUCTIVE:
--   • Preserves all existing registrations, alumni_master, QR tokens & attendance.
--   • Adds optional `village` column to `event_registrations` & relaxes
--     `last_study_year` check so new simplified registrations may leave year NULL.
--   • Adds 8 RLS-hardened tables:
--       meal_types, meal_counters, meal_counter_assignments,
--       meal_selections, meal_allocations, meal_issuances,
--       meal_selection_audit_logs, meal_allocation_audit_logs
--   • Seeds 6 canonical meals (26 & 27 Dec 2026), 6 meal counters & meal_config.
--   • Adds atomic service_role-only RPCs with FOR UPDATE concurrency locks.
--
-- DO NOT APPLY TO PRODUCTION WITHOUT EXPLICIT USER APPROVAL.
-- =============================================================================

-- 1. Additive column & relaxed year constraint on event_registrations
ALTER TABLE public.event_registrations
  ADD COLUMN IF NOT EXISTS village text;

ALTER TABLE public.event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_last_study_year_check;

ALTER TABLE public.event_registrations
  ADD CONSTRAINT event_registrations_last_study_year_check
  CHECK (last_study_year IS NULL OR (last_study_year BETWEEN 1930 AND 2026));

CREATE INDEX IF NOT EXISTS idx_event_reg_village
  ON public.event_registrations (lower(btrim(village)))
  WHERE village IS NOT NULL AND btrim(village) <> '';

-- -----------------------------------------------------------------------------
-- 2. meal_types — Six canonical meal options (26 & 27 December 2026)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_types (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  event_date   date NOT NULL,
  meal_slot    text NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner')),
  name_en      text NOT NULL,
  name_gu      text NOT NULL,
  subtitle_en  text,
  subtitle_gu  text,
  sort_order   integer NOT NULL DEFAULT 100,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_date, meal_slot)
);

-- -----------------------------------------------------------------------------
-- 3. meal_counters — Six configurable meal distribution counters
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_counters (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE,
  meal_type_id  uuid NOT NULL REFERENCES public.meal_types(id) ON DELETE RESTRICT,
  name          text NOT NULL,
  location      text,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meal_counters_meal_type ON public.meal_counters (meal_type_id);

-- -----------------------------------------------------------------------------
-- 4. meal_counter_assignments — Volunteer assignment to specific meal counters
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_counter_assignments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_counter_id  uuid NOT NULL REFERENCES public.meal_counters(id) ON DELETE CASCADE,
  profile_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meal_counter_id, profile_id)
);

CREATE INDEX IF NOT EXISTS idx_meal_counter_assign_profile ON public.meal_counter_assignments (profile_id);

-- -----------------------------------------------------------------------------
-- 5. meal_selections — Attendee checkbox preferences ONLY (NO quantity field!)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_selections (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id  uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  meal_type_id     uuid NOT NULL REFERENCES public.meal_types(id) ON DELETE RESTRICT,
  selected         boolean NOT NULL DEFAULT true,
  updated_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (registration_id, meal_type_id)
);

CREATE INDEX IF NOT EXISTS idx_meal_selections_meal_type ON public.meal_selections (meal_type_id, selected);
CREATE INDEX IF NOT EXISTS idx_meal_selections_reg ON public.meal_selections (registration_id);

-- -----------------------------------------------------------------------------
-- 6. meal_allocations — Volunteer-entered pass quantities (separate from issue!)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_allocations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id  uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  meal_type_id     uuid NOT NULL REFERENCES public.meal_types(id) ON DELETE RESTRICT,
  allocated_qty    integer NOT NULL DEFAULT 0 CHECK (allocated_qty >= 0),
  allocated_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  counter_id       uuid REFERENCES public.counters(id) ON DELETE SET NULL,
  allocated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (registration_id, meal_type_id)
);

CREATE INDEX IF NOT EXISTS idx_meal_allocations_meal_type ON public.meal_allocations (meal_type_id);
CREATE INDEX IF NOT EXISTS idx_meal_allocations_reg ON public.meal_allocations (registration_id);
CREATE INDEX IF NOT EXISTS idx_meal_allocations_actor ON public.meal_allocations (allocated_by) WHERE allocated_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_meal_allocations_counter ON public.meal_allocations (counter_id) WHERE counter_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 7. meal_issuances — Append-only physical counter distribution ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_issuances (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id  uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  meal_type_id     uuid NOT NULL REFERENCES public.meal_types(id) ON DELETE RESTRICT,
  meal_counter_id  uuid NOT NULL REFERENCES public.meal_counters(id) ON DELETE RESTRICT,
  issued_qty       integer NOT NULL CHECK (issued_qty > 0),
  issued_by        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  idempotency_key  text UNIQUE,
  note             text,
  issued_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meal_issuances_reg_meal ON public.meal_issuances (registration_id, meal_type_id);
CREATE INDEX IF NOT EXISTS idx_meal_issuances_counter ON public.meal_issuances (meal_counter_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_meal_issuances_actor ON public.meal_issuances (issued_by, issued_at DESC) WHERE issued_by IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 8. Immutable Meal Audit Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.meal_selection_audit_logs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id  uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  actor_id         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role       text NOT NULL,
  before_codes     text[] NOT NULL DEFAULT '{}',
  after_codes      text[] NOT NULL DEFAULT '{}',
  source           text NOT NULL,
  request_id       text,
  ip_hash          text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meal_sel_audit_reg ON public.meal_selection_audit_logs (registration_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.meal_allocation_audit_logs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id  uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  meal_type_id     uuid NOT NULL REFERENCES public.meal_types(id) ON DELETE RESTRICT,
  action           text NOT NULL CHECK (action IN ('allocate', 'update_allocation', 'issue')),
  actor_id         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role       text NOT NULL,
  desk_counter_id  uuid REFERENCES public.counters(id) ON DELETE SET NULL,
  meal_counter_id  uuid REFERENCES public.meal_counters(id) ON DELETE SET NULL,
  before_qty       integer,
  after_qty        integer,
  delta_qty        integer,
  reason           text,
  request_id       text,
  ip_hash          text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meal_alloc_audit_reg ON public.meal_allocation_audit_logs (registration_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meal_alloc_audit_meal ON public.meal_allocation_audit_logs (meal_type_id, action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meal_alloc_audit_desk ON public.meal_allocation_audit_logs (desk_counter_id) WHERE desk_counter_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_meal_alloc_audit_mcounter ON public.meal_allocation_audit_logs (meal_counter_id) WHERE meal_counter_id IS NOT NULL;

-- Triggers: updated_at + immutability guards
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['meal_types', 'meal_counters', 'meal_selections', 'meal_allocations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t, t);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_immutable_meal_record()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION '% is immutable: % is forbidden', TG_TABLE_NAME, TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_meal_issuances_immutable ON public.meal_issuances;
CREATE TRIGGER trg_meal_issuances_immutable
  BEFORE UPDATE OR DELETE ON public.meal_issuances
  FOR EACH ROW EXECUTE FUNCTION public.protect_immutable_meal_record();

DROP TRIGGER IF EXISTS trg_meal_sel_audit_immutable ON public.meal_selection_audit_logs;
CREATE TRIGGER trg_meal_sel_audit_immutable
  BEFORE UPDATE OR DELETE ON public.meal_selection_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.protect_immutable_meal_record();

DROP TRIGGER IF EXISTS trg_meal_alloc_audit_immutable ON public.meal_allocation_audit_logs;
CREATE TRIGGER trg_meal_alloc_audit_immutable
  BEFORE UPDATE OR DELETE ON public.meal_allocation_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.protect_immutable_meal_record();

-- -----------------------------------------------------------------------------
-- 9. Seed 6 canonical meals, 6 meal counters & meal_config (idempotent)
-- -----------------------------------------------------------------------------
INSERT INTO public.meal_types (code, event_date, meal_slot, name_en, name_gu, subtitle_en, subtitle_gu, sort_order, is_active) VALUES
  ('d1_breakfast', '2026-12-26', 'breakfast', 'Morning Breakfast', 'સવારનો નાસ્તો', 'Up to 9:00 AM', 'સવારે ૯:૦૦ વાગ્યા સુધી', 1, true),
  ('d1_lunch',     '2026-12-26', 'lunch',     'Lunch',             'બપોરનું ભોજન',  NULL,            NULL,                      2, true),
  ('d1_dinner',    '2026-12-26', 'dinner',    'Dinner',            'રાત્રિનું ભોજન', NULL,            NULL,                      3, true),
  ('d2_breakfast', '2026-12-27', 'breakfast', 'Morning Breakfast', 'સવારનો નાસ્તો', 'Up to 9:00 AM', 'સવારે ૯:૦૦ વાગ્યા સુધી', 4, true),
  ('d2_lunch',     '2026-12-27', 'lunch',     'Lunch',             'બપોરનું ભોજન',  NULL,            NULL,                      5, true),
  ('d2_dinner',    '2026-12-27', 'dinner',    'Dinner',            'રાત્રિનું ભોજન', NULL,            NULL,                      6, true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.meal_counters (code, meal_type_id, name, location, status)
SELECT v.code, mt.id, v.name, v.location, 'active'
FROM (VALUES
  ('MC-D1-BF', 'd1_breakfast', '26 Dec – Breakfast Counter', 'Dining Hall Gate A'),
  ('MC-D1-LN', 'd1_lunch',     '26 Dec – Lunch Counter',     'Dining Hall Gate B'),
  ('MC-D1-DN', 'd1_dinner',    '26 Dec – Dinner Counter',    'Dining Hall Gate C'),
  ('MC-D2-BF', 'd2_breakfast', '27 Dec – Breakfast Counter', 'Dining Hall Gate A'),
  ('MC-D2-LN', 'd2_lunch',     '27 Dec – Lunch Counter',     'Dining Hall Gate B'),
  ('MC-D2-DN', 'd2_dinner',    '27 Dec – Dinner Counter',    'Dining Hall Gate C')
) AS v(code, meal_code, name, location)
JOIN public.meal_types mt ON mt.code = v.meal_code
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.system_settings (key, value) VALUES
  ('meal_config', jsonb_build_object(
    'maxQtyPerMeal', 10,
    'selectionDeadline', NULL,
    'allowSelectionEdits', true
  ))
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 10. Defense-in-Depth RLS Policies (matches Migration 0004 hardening standards)
-- -----------------------------------------------------------------------------
ALTER TABLE public.meal_types                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_counters               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_counter_assignments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_selections             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_allocations            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_issuances              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_selection_audit_logs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_allocation_audit_logs  ENABLE ROW LEVEL SECURITY;

-- meal_types: public read of active catalog (zero PII); admin/super writes
CREATE POLICY meal_types_anon_read ON public.meal_types
  FOR SELECT TO anon USING (is_active = true);

CREATE POLICY meal_types_auth_read ON public.meal_types
  FOR SELECT TO authenticated USING (is_active = true OR public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_types_admin_insert ON public.meal_types
  FOR INSERT TO authenticated WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_types_admin_update ON public.meal_types
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'))
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

-- meal_counters: staff read; admin/super writes
CREATE POLICY meal_counters_staff_read ON public.meal_counters
  FOR SELECT TO authenticated USING (public.current_staff_role() IN ('volunteer', 'admin', 'super_admin'));

CREATE POLICY meal_counters_admin_insert ON public.meal_counters
  FOR INSERT TO authenticated WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_counters_admin_update ON public.meal_counters
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'))
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

-- meal_counter_assignments: own rows or admin/super read; admin/super write
CREATE POLICY meal_assign_staff_read ON public.meal_counter_assignments
  FOR SELECT TO authenticated
  USING (profile_id = (select auth.uid()) OR public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_assign_admin_insert ON public.meal_counter_assignments
  FOR INSERT TO authenticated WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_assign_admin_delete ON public.meal_counter_assignments
  FOR DELETE TO authenticated USING (public.current_staff_role() IN ('admin', 'super_admin'));

-- Sensitive meal records: admin/super read directly; all mutations via Express service_role RPCs
CREATE POLICY meal_selections_admin_read ON public.meal_selections
  FOR SELECT TO authenticated USING (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_allocations_admin_read ON public.meal_allocations
  FOR SELECT TO authenticated USING (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_issuances_admin_read ON public.meal_issuances
  FOR SELECT TO authenticated USING (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_sel_audit_admin_read ON public.meal_selection_audit_logs
  FOR SELECT TO authenticated USING (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY meal_alloc_audit_admin_read ON public.meal_allocation_audit_logs
  FOR SELECT TO authenticated USING (public.current_staff_role() IN ('admin', 'super_admin'));

-- -----------------------------------------------------------------------------
-- 11. Atomic service_role-only RPCs
-- -----------------------------------------------------------------------------

-- 11a. Save attendee's 6 checkbox meal preferences (ZERO quantities allowed!)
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
BEGIN
  SELECT * INTO v_reg FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_reg.status = 'deactivated' THEN
    RETURN jsonb_build_object('outcome', 'deactivated');
  END IF;

  -- Deduplicate requested codes
  SELECT COALESCE(array_agg(DISTINCT btrim(c)), ARRAY[]::text[])
    INTO v_clean_codes
    FROM unnest(COALESCE(p_meal_codes, ARRAY[]::text[])) AS c
   WHERE btrim(c) <> '';

  -- Reject unknown or inactive meal codes
  SELECT c INTO v_invalid_code
    FROM unnest(v_clean_codes) AS c
   WHERE NOT EXISTS (
     SELECT 1 FROM public.meal_types mt WHERE mt.code = c AND mt.is_active = true
   )
   LIMIT 1;
  IF v_invalid_code IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_MEAL_CODE:%', v_invalid_code;
  END IF;

  -- Existing selections state
  SELECT EXISTS(SELECT 1 FROM public.meal_selections WHERE registration_id = p_registration_uuid)
    INTO v_has_existing;

  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_before_codes
    FROM public.meal_selections ms
    JOIN public.meal_types mt ON mt.id = ms.meal_type_id
   WHERE ms.registration_id = p_registration_uuid
     AND ms.selected = true;

  -- Enforce deadline & edit lock for non-admin callers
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

  -- Prevent deselecting a meal that already has allocated (>0) or issued passes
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

  -- Upsert all active meal_types explicitly so unselected rows are recorded accurately (no duplicates!)
  FOR v_meal IN SELECT id, code FROM public.meal_types WHERE is_active = true ORDER BY sort_order LOOP
    INSERT INTO public.meal_selections (registration_id, meal_type_id, selected, updated_by)
    VALUES (p_registration_uuid, v_meal.id, v_meal.code = ANY(v_clean_codes), p_actor_id)
    ON CONFLICT (registration_id, meal_type_id) DO UPDATE SET
      selected = EXCLUDED.selected,
      updated_by = EXCLUDED.updated_by,
      updated_at = now();
  END LOOP;

  -- Sort after_codes deterministically by meal_types.sort_order so ordering never triggers spurious audits
  SELECT COALESCE(array_agg(mt.code ORDER BY mt.sort_order), ARRAY[]::text[])
    INTO v_after_codes
    FROM public.meal_types mt
   WHERE mt.is_active = true
     AND mt.code = ANY(v_clean_codes);

  -- Immutable audit log (always logs initial submit or actual change)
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
    )
  );
END;
$$;

-- 11b. Atomic registration + village + meal preferences (single transaction!)
CREATE OR REPLACE FUNCTION public.create_registration_with_meals(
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
  p_meal_codes               text[] DEFAULT ARRAY[]::text[]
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

    v_meal_res := public.save_meal_selections(
      v_reg_uuid,
      COALESCE(p_meal_codes, ARRAY[]::text[]),
      p_created_by,
      p_actor_role,
      p_source,
      p_request_id,
      p_ip_hash
    );

    RETURN v_res || jsonb_build_object('selected_codes', COALESCE(v_meal_res->'selected_codes', '[]'::jsonb));
  END IF;

  RETURN v_res || jsonb_build_object(
    'selected_codes', (
      SELECT COALESCE(jsonb_agg(mt.code ORDER BY mt.sort_order), '[]'::jsonb)
        FROM public.meal_selections ms
        JOIN public.meal_types mt ON mt.id = ms.meal_type_id
       WHERE ms.registration_id = v_reg_uuid
         AND ms.selected = true
    )
  );
END;
$$;

-- 11b-2. Atomic pre-registered alumni promotion (if not yet promoted) + meal selection save
--        Validates meal codes & deadline first; preserves existing registration_id and QR token identity!
CREATE OR REPLACE FUNCTION public.promote_alumni_with_meals(
  p_alumni_id          uuid,
  p_meal_codes         text[],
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

  -- Check if already promoted (preserve existing Registration ID & QR token!)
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

  -- Save meal selections in the SAME transaction — any error rolls back promotion atomically!
  v_meal_res := public.save_meal_selections(
    v_reg_uuid,
    COALESCE(p_meal_codes, ARRAY[]::text[]),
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
    'selected_codes', COALESCE(v_meal_res->'selected_codes', '[]'::jsonb)
  );
END;
$$;

-- 11c. Volunteer meal quantity allocation (ONLY selected meals; strict audit + ownership)
CREATE OR REPLACE FUNCTION public.save_meal_allocations(
  p_registration_uuid  uuid,
  p_allocations        jsonb, -- [{ "mealCode": "d1_breakfast", "quantity": 2 }]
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
  v_selected boolean;
  v_existing public.meal_allocations%ROWTYPE;
  v_has_existing boolean := false;
  v_saved_id uuid;
  v_issued integer;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF p_actor_role NOT IN ('volunteer', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;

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

    -- STRICT BUSINESS RULE: only selected meals can receive a quantity!
    SELECT COALESCE(ms.selected, false) INTO v_selected
      FROM public.meal_selections ms
     WHERE ms.registration_id = p_registration_uuid
       AND ms.meal_type_id = v_mt.id;
    IF NOT COALESCE(v_selected, false) THEN
      RAISE EXCEPTION 'MEAL_NOT_SELECTED:%', v_code;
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

    IF v_qty < v_issued THEN
      RAISE EXCEPTION 'BELOW_ISSUED_QTY:%:%', v_code, v_issued;
    END IF;

    -- IMPORTANT: check v_has_existing (NOT bare FOUND, which the SUM() query above overwrites to true!)
    IF v_has_existing THEN
      IF v_existing.allocated_qty <> v_qty THEN
        -- Prevent volunteer from silently overwriting another volunteer's historical allocation
        IF p_actor_role = 'volunteer'
           AND v_existing.allocated_qty > 0
           AND v_existing.allocated_by IS NOT NULL
           AND v_existing.allocated_by <> p_actor_id THEN
          RAISE EXCEPTION 'OTHER_VOLUNTEER_ALLOCATION:%', v_code;
        END IF;

        IF v_existing.allocated_qty > 0 AND (p_reason IS NULL OR char_length(btrim(p_reason)) < 3) THEN
          RAISE EXCEPTION 'EDIT_REASON_REQUIRED:%', v_code;
        END IF;

        UPDATE public.meal_allocations
           SET allocated_qty = v_qty,
               allocated_by = CASE WHEN v_existing.allocated_qty = 0 AND v_qty > 0 THEN p_actor_id ELSE v_existing.allocated_by END,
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
          0, v_qty, v_qty,
          NULLIF(btrim(COALESCE(p_reason, '')), ''), p_request_id, p_ip_hash
        );
      END IF;
    END IF;

    v_results := v_results || jsonb_build_object(
      'allocationId', v_saved_id,
      'mealCode', v_code,
      'allocatedQty', v_qty,
      'issuedQty', v_issued,
      'remainingQty', v_qty - v_issued,
      'updatedAt', now()
    );
  END LOOP;

  RETURN jsonb_build_object(
    'outcome', 'saved',
    'registration_id', v_reg.registration_id,
    'max_qty_per_meal', v_max_qty,
    'updated', v_results
  );
END;
$$;

-- 11d. Atomic counter pass issuance (FOR UPDATE lock prevents concurrent over-issuance!)
CREATE OR REPLACE FUNCTION public.issue_meal_passes(
  p_registration_uuid  uuid,
  p_meal_counter_id    uuid,
  p_issue_qty          integer,
  p_actor_id           uuid,
  p_actor_role         text,
  p_idempotency_key    text,
  p_note               text DEFAULT NULL,
  p_request_id         text DEFAULT NULL,
  p_ip_hash            text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing_issue public.meal_issuances%ROWTYPE;
  v_counter public.meal_counters%ROWTYPE;
  v_mt public.meal_types%ROWTYPE;
  v_reg public.event_registrations%ROWTYPE;
  v_alloc public.meal_allocations%ROWTYPE;
  v_issued_before integer := 0;
  v_remaining integer := 0;
  v_new_issue_id uuid;
  v_assigned boolean := false;
BEGIN
  IF p_actor_role NOT IN ('volunteer', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;
  IF p_issue_qty IS NULL OR p_issue_qty <= 0 THEN
    RAISE EXCEPTION 'INVALID_ISSUE_QTY';
  END IF;

  -- Idempotency replay check (prevents duplicate issuance on repeated scans/retries!)
  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing_issue FROM public.meal_issuances WHERE idempotency_key = btrim(p_idempotency_key);
    IF FOUND THEN
      SELECT * INTO v_reg FROM public.event_registrations WHERE id = v_existing_issue.registration_id;
      SELECT * INTO v_mt FROM public.meal_types WHERE id = v_existing_issue.meal_type_id;
      SELECT * INTO v_alloc FROM public.meal_allocations WHERE registration_id = v_existing_issue.registration_id AND meal_type_id = v_existing_issue.meal_type_id;
      SELECT COALESCE(SUM(issued_qty), 0)::integer INTO v_issued_before
        FROM public.meal_issuances
       WHERE registration_id = v_existing_issue.registration_id
         AND meal_type_id = v_existing_issue.meal_type_id;
      RETURN jsonb_build_object(
        'outcome', 'issued',
        'replayed', true,
        'issuance_id', v_existing_issue.id,
        'registration_id', v_reg.registration_id,
        'meal_code', v_mt.code,
        'allocated_qty', COALESCE(v_alloc.allocated_qty, 0),
        'previously_issued', GREATEST(0, v_issued_before - v_existing_issue.issued_qty),
        'issued_now', v_existing_issue.issued_qty,
        'total_issued', v_issued_before,
        'remaining_qty', GREATEST(0, COALESCE(v_alloc.allocated_qty, 0) - v_issued_before)
      );
    END IF;
  END IF;

  SELECT * INTO v_reg FROM public.event_registrations WHERE id = p_registration_uuid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;
  IF v_reg.status = 'deactivated' THEN
    RETURN jsonb_build_object('outcome', 'deactivated');
  END IF;

  SELECT * INTO v_counter FROM public.meal_counters WHERE id = p_meal_counter_id;
  IF NOT FOUND OR v_counter.status <> 'active' THEN
    RAISE EXCEPTION 'INVALID_OR_INACTIVE_COUNTER';
  END IF;

  -- Enforce counter assignment for volunteers (admin/super_admin can issue on any active counter)
  IF p_actor_role = 'volunteer' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.meal_counter_assignments
       WHERE meal_counter_id = p_meal_counter_id
         AND profile_id = p_actor_id
    ) INTO v_assigned;
    IF NOT v_assigned THEN
      RAISE EXCEPTION 'COUNTER_NOT_ASSIGNED';
    END IF;
  END IF;

  SELECT * INTO v_mt FROM public.meal_types WHERE id = v_counter.meal_type_id;

  -- Row-level lock serializes concurrent issuances for the same attendee + meal!
  SELECT * INTO v_alloc
    FROM public.meal_allocations
   WHERE registration_id = p_registration_uuid
     AND meal_type_id = v_counter.meal_type_id
   FOR UPDATE;

  IF NOT FOUND OR v_alloc.allocated_qty <= 0 THEN
    RAISE EXCEPTION 'NO_ALLOCATION_FOR_MEAL:%', v_mt.code;
  END IF;

  SELECT COALESCE(SUM(issued_qty), 0)::integer INTO v_issued_before
    FROM public.meal_issuances
   WHERE registration_id = p_registration_uuid
     AND meal_type_id = v_counter.meal_type_id;

  v_remaining := v_alloc.allocated_qty - v_issued_before;
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'ALREADY_FULLY_ISSUED:%', v_mt.code;
  END IF;
  IF p_issue_qty > v_remaining THEN
    RAISE EXCEPTION 'EXCEEDS_REMAINING:%:%', v_mt.code, v_remaining;
  END IF;

  INSERT INTO public.meal_issuances (
    registration_id, meal_type_id, meal_counter_id, issued_qty, issued_by, idempotency_key, note
  ) VALUES (
    p_registration_uuid, v_counter.meal_type_id, p_meal_counter_id, p_issue_qty, p_actor_id,
    NULLIF(btrim(COALESCE(p_idempotency_key, '')), ''),
    NULLIF(btrim(COALESCE(p_note, '')), '')
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_new_issue_id;

  IF v_new_issue_id IS NULL THEN
    -- Exact-millisecond duplicate retry with same idempotency_key: replay winner without double audit!
    SELECT * INTO v_existing_issue FROM public.meal_issuances WHERE idempotency_key = btrim(p_idempotency_key);
    SELECT COALESCE(SUM(issued_qty), 0)::integer INTO v_issued_before
      FROM public.meal_issuances
     WHERE registration_id = p_registration_uuid
       AND meal_type_id = v_counter.meal_type_id;
    RETURN jsonb_build_object(
      'outcome', 'issued',
      'replayed', true,
      'issuance_id', v_existing_issue.id,
      'registration_id', v_reg.registration_id,
      'meal_code', v_mt.code,
      'allocated_qty', v_alloc.allocated_qty,
      'previously_issued', GREATEST(0, v_issued_before - v_existing_issue.issued_qty),
      'issued_now', v_existing_issue.issued_qty,
      'total_issued', v_issued_before,
      'remaining_qty', GREATEST(0, v_alloc.allocated_qty - v_issued_before)
    );
  END IF;

  INSERT INTO public.meal_allocation_audit_logs (
    registration_id, meal_type_id, action, actor_id, actor_role, meal_counter_id,
    before_qty, after_qty, delta_qty, reason, request_id, ip_hash
  ) VALUES (
    p_registration_uuid, v_counter.meal_type_id, 'issue',
    p_actor_id, p_actor_role, p_meal_counter_id,
    v_issued_before, v_issued_before + p_issue_qty, p_issue_qty,
    NULLIF(btrim(COALESCE(p_note, '')), ''), p_request_id, p_ip_hash
  );

  RETURN jsonb_build_object(
    'outcome', 'issued',
    'replayed', false,
    'issuance_id', v_new_issue_id,
    'registration_id', v_reg.registration_id,
    'meal_code', v_mt.code,
    'allocated_qty', v_alloc.allocated_qty,
    'previously_issued', v_issued_before,
    'issued_now', p_issue_qty,
    'total_issued', v_issued_before + p_issue_qty,
    'remaining_qty', v_remaining - p_issue_qty
  );
END;
$$;

-- Restrict RPC execution strictly to backend service_role
REVOKE EXECUTE ON FUNCTION public.save_meal_selections FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_registration_with_meals FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.promote_alumni_with_meals FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_meal_allocations FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.issue_meal_passes FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_immutable_meal_record FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_meal_selections TO service_role;
GRANT EXECUTE ON FUNCTION public.create_registration_with_meals TO service_role;
GRANT EXECUTE ON FUNCTION public.promote_alumni_with_meals TO service_role;
GRANT EXECUTE ON FUNCTION public.save_meal_allocations TO service_role;
GRANT EXECUTE ON FUNCTION public.issue_meal_passes TO service_role;
