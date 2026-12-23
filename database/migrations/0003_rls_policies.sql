-- =============================================================================
-- Amrut Mahotsav 2026 — Migration 0003: Defense-in-Depth RLS Policies
-- NOTE: Express backend uses service_role server-side ONLY. Direct anon /
--       client access to sensitive tables is strictly denied by default.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND status = 'active' LIMIT 1;
$$;

-- Enable RLS on ALL 13 tables
ALTER TABLE public.schools             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.counters            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_batches      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alumni_master       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_tokens           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_logs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_jobs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits         ENABLE ROW LEVEL SECURITY;

-- Public read ONLY on active canonical school labels (no PII)
DROP POLICY IF EXISTS schools_public_read ON public.schools;
CREATE POLICY schools_public_read ON public.schools
  FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS schools_admin_write ON public.schools;
CREATE POLICY schools_admin_write ON public.schools
  FOR ALL USING (public.current_staff_role() IN ('admin', 'super_admin'))
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

-- Counters: active staff can read; super_admin writes
DROP POLICY IF EXISTS counters_staff_read ON public.counters;
CREATE POLICY counters_staff_read ON public.counters
  FOR SELECT USING (public.current_staff_role() IN ('volunteer', 'admin', 'super_admin'));

DROP POLICY IF EXISTS counters_super_write ON public.counters;
CREATE POLICY counters_super_write ON public.counters
  FOR ALL USING (public.current_staff_role() = 'super_admin')
  WITH CHECK (public.current_staff_role() = 'super_admin');

-- Profiles: own profile or admin/super_admin read; super_admin writes
DROP POLICY IF EXISTS profiles_self_or_super_read ON public.profiles;
CREATE POLICY profiles_self_or_super_read ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS profiles_super_write ON public.profiles;
CREATE POLICY profiles_super_write ON public.profiles
  FOR ALL USING (public.current_staff_role() = 'super_admin')
  WITH CHECK (public.current_staff_role() = 'super_admin');

-- Sensitive tables: ZERO anon access; admin/super_admin read where appropriate
DROP POLICY IF EXISTS alumni_master_admin_only ON public.alumni_master;
CREATE POLICY alumni_master_admin_only ON public.alumni_master
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS event_reg_admin_read ON public.event_registrations;
CREATE POLICY event_reg_admin_read ON public.event_registrations
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS event_reg_admin_update ON public.event_registrations;
CREATE POLICY event_reg_admin_update ON public.event_registrations
  FOR UPDATE USING (public.current_staff_role() IN ('admin', 'super_admin'))
  WITH CHECK (public.current_staff_role() IN ('admin', 'super_admin'));

-- qr_tokens: NEVER directly readable by anon or volunteer clients
DROP POLICY IF EXISTS qr_tokens_admin_read ON public.qr_tokens;
CREATE POLICY qr_tokens_admin_read ON public.qr_tokens
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

-- attendance: admin/super_admin read; volunteers operate exclusively via Express API
DROP POLICY IF EXISTS attendance_admin_read ON public.attendance;
CREATE POLICY attendance_admin_read ON public.attendance
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

-- duplicate_logs, import_batches, sync_jobs, audit_logs: admin/super_admin read only
DROP POLICY IF EXISTS duplicate_logs_admin_read ON public.duplicate_logs;
CREATE POLICY duplicate_logs_admin_read ON public.duplicate_logs
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS import_batches_admin_read ON public.import_batches;
CREATE POLICY import_batches_admin_read ON public.import_batches
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS sync_jobs_admin_read ON public.sync_jobs;
CREATE POLICY sync_jobs_admin_read ON public.sync_jobs
  FOR SELECT USING (public.current_staff_role() IN ('admin', 'super_admin'));

DROP POLICY IF EXISTS audit_logs_super_or_admin_read ON public.audit_logs;
CREATE POLICY audit_logs_super_or_admin_read ON public.audit_logs
  FOR SELECT USING (public.current_staff_role() IN ('super_admin', 'admin'));

-- system_settings: super_admin only (public config comes via Express /api/v1/config/public)
DROP POLICY IF EXISTS settings_super_only ON public.system_settings;
CREATE POLICY settings_super_only ON public.system_settings
  FOR ALL USING (public.current_staff_role() = 'super_admin')
  WITH CHECK (public.current_staff_role() = 'super_admin');

-- rate_limits: no direct client access (RPC only via service_role)
DROP POLICY IF EXISTS rate_limits_deny_all ON public.rate_limits;
CREATE POLICY rate_limits_deny_all ON public.rate_limits
  FOR ALL USING (false) WITH CHECK (false);

-- Revoke public execute on sensitive RPCs so ONLY service_role invokes them
REVOKE EXECUTE ON FUNCTION public.create_event_registration FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_check_in FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.correct_attendance FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.revoke_and_regenerate_qr FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_sync_jobs FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.heartbeat_sync_lease FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_sync_jobs FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fail_sync_job FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_event_registration TO service_role;
GRANT EXECUTE ON FUNCTION public.record_check_in TO service_role;
GRANT EXECUTE ON FUNCTION public.correct_attendance TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_and_regenerate_qr TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_sync_jobs TO service_role;
GRANT EXECUTE ON FUNCTION public.heartbeat_sync_lease TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_sync_jobs TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_sync_job TO service_role;
GRANT EXECUTE ON FUNCTION public.check_rate_limit TO service_role;
