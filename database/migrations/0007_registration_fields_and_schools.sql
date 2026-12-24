-- =============================================================================
-- Amrut Mahotsav 2026 — 0007: Deactivate 3 External Schools from Registration
-- Keeps the 4 canonical Mandal schools active (SRSV, SJKV, DNPP_POLY, DNPP_ITI).
-- Uses is_active = false instead of DELETE to preserve historical alumni_master FKs.
-- =============================================================================

UPDATE public.schools
   SET is_active = false,
       updated_at = now()
 WHERE code IN ('EXT_SARV_JAK', 'EXT_SID_JAK_PRATH', 'EXT_MANGAL_MUD');
