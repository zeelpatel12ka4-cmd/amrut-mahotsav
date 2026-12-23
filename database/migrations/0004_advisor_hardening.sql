-- =============================================================================
-- Amrut Mahotsav 2026 — Migration 0004: Advisor Security & Performance Hardening
-- Fixes Supabase Security & Performance Advisor warnings WITHOUT weakening RLS:
--   1. Explicit safe search_path on set_updated_at() and protect_audit_logs().
--   2. Revoke EXECUTE on current_staff_role() from PUBLIC & anon (keep authenticated + service_role).
--   3. Optimize profiles_self_or_super_read with (select auth.uid()).
--   4. Scope staff/admin RLS policies TO authenticated & split FOR ALL policies
--      into explicit SELECT / INSERT / UPDATE / DELETE policies (removes
--      multiple_permissive_policies AND guarantees anon never invokes current_staff_role()).
--   5. Add justified partial indexes on hot/reporting foreign keys.
-- NOTE: Supabase-managed public.rls_auto_enable() (event_trigger) is intentionally left untouched.
-- =============================================================================

-- 1. Safe explicit search_path on trigger helper functions (clears lint 0011)
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.protect_audit_logs() SET search_path = public;

-- 2. Revoke PUBLIC / anon EXECUTE on current_staff_role() (clears lint 0028 for our fn)
REVOKE EXECUTE ON FUNCTION public.current_staff_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_staff_role() TO authenticated, service_role;

-- 3. Split & scope RLS policies cleanly (clears lint 0003 & 0006 with zero weakened access)

-- 3a. schools: anon reads active only (never calls current_staff_role());
--     authenticated reads active OR admin/super_admin reads all; writes strictly admin/super_admin.
DROP POLICY IF EXISTS schools_public_read ON public.schools;
DROP POLICY IF EXISTS schools_admin_write ON public.schools;

CREATE POLICY schools_anon_read ON public.schools
  FOR SELECT TO anon
  USING (is_active = true);

CREATE POLICY schools_auth_read ON public.schools
  FOR SELECT TO authenticated
  USING (is_active = true OR public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY schools_admin_insert ON public.schools
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY schools_admin_update ON public.schools
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'))
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY schools_admin_delete ON public.schools
  FOR DELETE TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

-- 3b. counters: staff read (authenticated only); super_admin INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS counters_staff_read ON public.counters;
DROP POLICY IF EXISTS counters_super_write ON public.counters;

CREATE POLICY counters_staff_read ON public.counters
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('volunteer', 'admin', 'super_admin'));

CREATE POLICY counters_super_insert ON public.counters
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() = 'super_admin');

CREATE POLICY counters_super_update ON public.counters
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() = 'super_admin')
  WITH CHECK (public.current_staff_role() = 'super_admin');

CREATE POLICY counters_super_delete ON public.counters
  FOR DELETE TO authenticated
  USING (public.current_staff_role() = 'super_admin');

-- 3c. profiles: optimize initplan with (select auth.uid()); split super_admin writes
DROP POLICY IF EXISTS profiles_self_or_super_read ON public.profiles;
DROP POLICY IF EXISTS profiles_super_write ON public.profiles;

CREATE POLICY profiles_self_or_super_read ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (select auth.uid()) OR public.current_staff_role() IN ('admin', 'super_admin'));

CREATE POLICY profiles_super_insert ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() = 'super_admin');

CREATE POLICY profiles_super_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() = 'super_admin')
  WITH CHECK (public.current_staff_role() = 'super_admin');

CREATE POLICY profiles_super_delete ON public.profiles
  FOR DELETE TO authenticated
  USING (public.current_staff_role() = 'super_admin');

-- 3d. Scope remaining admin/staff policies explicitly TO authenticated
--     (anon gets default-deny 0 rows without ever evaluating current_staff_role())
DROP POLICY IF EXISTS alumni_master_admin_only ON public.alumni_master;
CREATE POLICY alumni_master_admin_only ON public.alumni_master
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS event_reg_admin_read ON public.event_registrations;
CREATE POLICY event_reg_admin_read ON public.event_registrations
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS event_reg_admin_update ON public.event_registrations;
CREATE POLICY event_reg_admin_update ON public.event_registrations
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'))
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS qr_tokens_admin_read ON public.qr_tokens;
CREATE POLICY qr_tokens_admin_read ON public.qr_tokens
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS attendance_admin_read ON public.attendance;
CREATE POLICY attendance_admin_read ON public.attendance
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS duplicate_logs_admin_read ON public.duplicate_logs;
CREATE POLICY duplicate_logs_admin_read ON public.duplicate_logs
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS import_batches_admin_read ON public.import_batches;
CREATE POLICY import_batches_admin_read ON public.import_batches
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS sync_jobs_admin_read ON public.sync_jobs;
CREATE POLICY sync_jobs_admin_read ON public.sync_jobs
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS audit_logs_super_or_admin_read ON public.audit_logs;
CREATE POLICY audit_logs_super_or_admin_read ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.current_staff_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS settings_super_only ON public.system_settings;
CREATE POLICY settings_super_only ON public.system_settings
  FOR SELECT TO authenticated
  USING (public.current_staff_role() = 'super_admin');

CREATE POLICY settings_super_insert ON public.system_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() = 'super_admin');

CREATE POLICY settings_super_update ON public.system_settings
  FOR UPDATE TO authenticated
  USING (public.current_staff_role() = 'super_admin')
  WITH CHECK (public.current_staff_role() = 'super_admin');

CREATE POLICY settings_super_delete ON public.system_settings
  FOR DELETE TO authenticated
  USING (public.current_staff_role() = 'super_admin');

-- 4. Justified partial indexes on operational/reporting foreign keys only
--    (Skipping rarely-joined audit actor FKs to avoid unnecessary write overhead.)
CREATE INDEX IF NOT EXISTS idx_duplicate_logs_cand_reg
  ON public.duplicate_logs (candidate_registration_id)
  WHERE candidate_registration_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_duplicate_logs_cand_alumni
  ON public.duplicate_logs (candidate_alumni_id)
  WHERE candidate_alumni_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_reg_matched_alumni
  ON public.event_registrations (matched_alumni_id)
  WHERE matched_alumni_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_reg_bulk_batch
  ON public.event_registrations (bulk_batch_id)
  WHERE bulk_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_event_reg_created_by
  ON public.event_registrations (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_operator
  ON public.attendance (operator_id)
  WHERE operator_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_corrected_from
  ON public.attendance (corrected_from_id)
  WHERE corrected_from_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_counter
  ON public.profiles (assigned_counter_id)
  WHERE assigned_counter_id IS NOT NULL;
