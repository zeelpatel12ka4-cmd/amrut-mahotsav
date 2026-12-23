-- =============================================================================
-- Amrut Mahotsav 2026 — Migration 0001: Core Schema (13 Tables)
-- Authoritative PostgreSQL Schema (PRD v1 + TRD v1)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Concurrency-safe sequence for human-readable Registration IDs (e.g., AM26-000001)
-- NOTE: Guarantees uniqueness under concurrency; gapless numbers are NOT required.
CREATE SEQUENCE IF NOT EXISTS public.registration_seq START 1 INCREMENT 1 NO CYCLE;

-- -----------------------------------------------------------------------------
-- 1. schools — Canonical institute master (Gujarati + English + aliases)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schools (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name_gu      text NOT NULL,
  name_en      text NOT NULL,
  aliases      text[] NOT NULL DEFAULT '{}',
  is_active    boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 100,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. counters — Physical registration / check-in desks
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.counters (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name         text NOT NULL,
  location     text,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. profiles — Staff accounts linked to auth.users (individual logins only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id                   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name            text NOT NULL,
  email                text NOT NULL UNIQUE,
  role                 text NOT NULL CHECK (role IN ('super_admin', 'admin', 'volunteer')),
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  permissions          jsonb NOT NULL DEFAULT '{}'::jsonb,
  assigned_counter_id  uuid REFERENCES public.counters(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. import_batches — Tracked XLSX/CSV uploads (SHA-256 + approval metadata)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.import_batches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_type   text NOT NULL CHECK (import_type IN ('alumni_reference', 'event_registration', 'offline_attendance')),
  file_name     text NOT NULL,
  file_sha256   text NOT NULL,
  storage_path  text,
  column_map    jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_rows    integer NOT NULL DEFAULT 0,
  valid_rows    integer NOT NULL DEFAULT 0,
  error_rows    integer NOT NULL DEFAULT 0,
  errors_json   jsonb NOT NULL DEFAULT '[]'::jsonb,
  status        text NOT NULL DEFAULT 'previewed' CHECK (status IN ('previewed', 'committed', 'cancelled', 'failed')),
  uploaded_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  committed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. alumni_master — Historical reference dataset ONLY (NOT event registrations!)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.alumni_master (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_batch_id      uuid NOT NULL REFERENCES public.import_batches(id) ON DELETE RESTRICT,
  source_row_number    integer NOT NULL,
  source_file          text NOT NULL,
  raw_row              jsonb NOT NULL,
  full_name_raw        text NOT NULL,
  full_name_norm       text NOT NULL,
  country_code_raw     text,
  mobile_raw           text,
  mobile_e164          text,
  whatsapp_raw         text,
  whatsapp_e164        text,
  birth_place_raw      text,
  current_city_raw     text,
  current_address_raw  text,
  gr_number_raw        text,
  school_raw           text,
  school_id            uuid REFERENCES public.schools(id) ON DELETE SET NULL,
  last_study_year_raw  text,
  last_study_year_num  integer,
  year_of_birth_raw    text,
  year_of_birth_num    integer,
  qualification_raw    text,
  occupation_raw       text,
  email_raw            text,
  reunion_intention    text,
  additional_note_raw  text,
  source_label         text,
  quality_flags        text[] NOT NULL DEFAULT '{}',
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (import_batch_id, source_row_number)
);

CREATE INDEX IF NOT EXISTS idx_alumni_mobile_e164 ON public.alumni_master (mobile_e164);
CREATE INDEX IF NOT EXISTS idx_alumni_name_trgm ON public.alumni_master USING gin (full_name_norm gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_alumni_school ON public.alumni_master (school_id);

-- -----------------------------------------------------------------------------
-- 6. event_registrations — Authoritative event registrations (NO photo field!)
--    NOTE: mobile_e164 is intentionally NOT UNIQUE (shared family phones allowed).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_registrations (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id          text NOT NULL UNIQUE,
  full_name                text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 150),
  full_name_norm           text NOT NULL,
  mobile_raw               text NOT NULL,
  mobile_e164              text NOT NULL,
  mobile_verified          boolean NOT NULL DEFAULT false,
  whatsapp_raw             text,
  whatsapp_e164            text,
  school_id                uuid REFERENCES public.schools(id) ON DELETE RESTRICT,
  school_other_text        text,
  last_study_year          integer NOT NULL CHECK (last_study_year BETWEEN 1930 AND 2026),
  birth_place              text,
  current_city             text,
  current_address          text,
  year_of_birth            integer CHECK (year_of_birth IS NULL OR year_of_birth BETWEEN 1900 AND 2026),
  qualification            text,
  occupation               text,
  email                    text,
  additional_note          text,
  source                   text NOT NULL CHECK (source IN ('self_web', 'self_flutter', 'volunteer_web', 'volunteer_flutter', 'admin_manual', 'bulk_import')),
  status                   text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'pending_review', 'deactivated')),
  duplicate_review_status  text NOT NULL DEFAULT 'new' CHECK (duplicate_review_status IN (
    'new',
    'possible_match',
    'needs_review',
    'confirmed_same_person',
    'different_person_shared_contact',
    'resolved'
  )),
  matched_alumni_id        uuid REFERENCES public.alumni_master(id) ON DELETE SET NULL,
  bulk_batch_id            uuid REFERENCES public.import_batches(id) ON DELETE SET NULL,
  counter_id               uuid REFERENCES public.counters(id) ON DELETE SET NULL,
  created_by               uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  idempotency_key          text UNIQUE,
  deactivation_reason      text,
  deactivated_by           uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  deactivated_at           timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK (school_id IS NOT NULL OR char_length(btrim(COALESCE(school_other_text, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS idx_event_reg_mobile ON public.event_registrations (mobile_e164);
CREATE INDEX IF NOT EXISTS idx_event_reg_name_trgm ON public.event_registrations USING gin (full_name_norm gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_event_reg_school_year ON public.event_registrations (school_id, last_study_year);
CREATE INDEX IF NOT EXISTS idx_event_reg_status ON public.event_registrations (status, duplicate_review_status);
CREATE INDEX IF NOT EXISTS idx_event_reg_created_at ON public.event_registrations (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_event_reg_counter ON public.event_registrations (counter_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 7. qr_tokens — Opaque non-PII QR credentials (hashed lookup + encrypted reprint)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.qr_tokens (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id   uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  token_hash        text NOT NULL UNIQUE,
  token_encrypted   text,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  pdf_storage_path  text,
  issued_at         timestamptz NOT NULL DEFAULT now(),
  issued_by         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at        timestamptz,
  revoked_by        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoke_reason     text
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_tokens_one_active_per_reg
  ON public.qr_tokens (registration_id)
  WHERE status = 'active';

-- -----------------------------------------------------------------------------
-- 8. attendance — Separate check-in per event day (Asia/Kolkata date)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id    uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE RESTRICT,
  event_date         date NOT NULL,
  check_in_time      timestamptz NOT NULL DEFAULT now(),
  counter_id         uuid REFERENCES public.counters(id) ON DELETE SET NULL,
  operator_id        uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  scan_method        text NOT NULL CHECK (scan_method IN ('qr_flutter', 'qr_web', 'manual_flutter', 'manual_web', 'offline_sheet', 'admin_correction')),
  status             text NOT NULL DEFAULT 'checked_in' CHECK (status IN ('checked_in', 'reversed', 'corrected_entry')),
  corrected_from_id  uuid REFERENCES public.attendance(id) ON DELETE RESTRICT,
  correction_reason  text,
  offline_sheet_ref  text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- Enforce AT MOST ONE successful check-in per registration per event day!
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_one_success_per_day
  ON public.attendance (registration_id, event_date)
  WHERE status = 'checked_in';

CREATE INDEX IF NOT EXISTS idx_attendance_event_date ON public.attendance (event_date, check_in_time DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_counter ON public.attendance (counter_id, event_date);

-- -----------------------------------------------------------------------------
-- 9. duplicate_logs — Manual duplicate review pairs/clusters (never auto-merged)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.duplicate_logs (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id            uuid NOT NULL REFERENCES public.event_registrations(id) ON DELETE CASCADE,
  candidate_registration_id  uuid REFERENCES public.event_registrations(id) ON DELETE SET NULL,
  candidate_alumni_id        uuid REFERENCES public.alumni_master(id) ON DELETE SET NULL,
  match_score                numeric(5,2) NOT NULL DEFAULT 0,
  match_signals              jsonb NOT NULL DEFAULT '{}'::jsonb,
  status                     text NOT NULL DEFAULT 'possible_match' CHECK (status IN (
    'possible_match',
    'needs_review',
    'confirmed_same_person',
    'different_person_shared_contact',
    'resolved'
  )),
  reviewed_by                uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  decision_note              text,
  reviewed_at                timestamptz,
  created_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_duplicate_logs_status ON public.duplicate_logs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_duplicate_logs_reg ON public.duplicate_logs (registration_id);

-- -----------------------------------------------------------------------------
-- 10. sync_jobs — Transactional outbox with durable lease, owner, expiry & heartbeat
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_jobs (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type           text NOT NULL CHECK (entity_type IN ('event_registration', 'attendance', 'duplicate_log', 'reconcile')),
  entity_id             uuid,
  operation             text NOT NULL CHECK (operation IN ('upsert', 'status_change', 'reconcile')),
  idempotency_key       text NOT NULL UNIQUE,
  status                text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'leased', 'retry', 'completed', 'failed')),
  lease_owner           text,
  lease_expires_at      timestamptz,
  heartbeat_at          timestamptz,
  attempt_count         integer NOT NULL DEFAULT 0,
  max_attempts          integer NOT NULL DEFAULT 5,
  next_retry_at         timestamptz NOT NULL DEFAULT now(),
  last_error            text,
  uploaded_version_key  text,
  completed_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sync_jobs_runnable ON public.sync_jobs (status, next_retry_at, created_at);
CREATE INDEX IF NOT EXISTS idx_sync_jobs_lease ON public.sync_jobs (lease_expires_at) WHERE status = 'leased';

-- -----------------------------------------------------------------------------
-- 11. audit_logs — Immutable privileged action log
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role    text NOT NULL,
  action        text NOT NULL,
  target_table  text NOT NULL,
  target_id     text,
  reason        text,
  before_data   jsonb,
  after_data    jsonb,
  request_id    text,
  ip_hash       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON public.audit_logs (target_table, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs (actor_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 12. system_settings — Event configuration, card layout, Excel latest pointer
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 13. rate_limits — Shared persistent rate limiter (R6 — zero Redis dependency)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limits (
  bucket_key         text PRIMARY KEY,
  hit_count          integer NOT NULL DEFAULT 1,
  window_expires_at  timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_expiry ON public.rate_limits (window_expires_at);
