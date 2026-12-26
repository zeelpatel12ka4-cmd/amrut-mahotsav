import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { buildMasterWorkbookBuffer } from '../integrations/excel/master-workbook.js';
import { fetchAllRows } from '../utils/paginate.js';

interface SyncJobRow {
  id: string;
  entity_type: string;
  entity_id: string | null;
  operation: string;
  attempt_count: number;
  max_attempts: number;
}

/**
 * Uploads a fresh versioned 7-sheet master workbook snapshot to private Supabase Storage
 * and updates `system_settings['master_excel_latest']` pointer ONLY after upload succeeds.
 * Reconciliation compares authoritative DB counts/UUIDs directly against snapshot metadata.
 */
export async function rebuildAndUploadMasterWorkbook(batchLabel: string): Promise<{ versionKey: string; regCount: number; attCount: number }> {
  const admin = getSupabaseAdmin();

  const [schoolsRes, regs, att, dups, jobs] = await Promise.all([
    admin.from('schools').select('id, name_en, name_gu'),
    fetchAllRows<Record<string, unknown>>((from, to) =>
      admin
        .from('event_registrations')
        .select('*')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<Record<string, unknown>>((from, to) =>
      admin
        .from('attendance')
        .select('*')
        .order('check_in_time', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<Record<string, unknown>>((from, to) =>
      admin
        .from('duplicate_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<Record<string, unknown>>(
      (from, to) =>
        admin
          .from('sync_jobs')
          .select('*')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      2000,
    ),
  ]);

  const schoolsById = new Map<string, { nameEn: string; nameGu: string }>();
  for (const s of schoolsRes.data ?? []) {
    schoolsById.set(String(s.id), { nameEn: String(s.name_en), nameGu: String(s.name_gu) });
  }

  const nowIso = new Date().toISOString();
  const buffer = await buildMasterWorkbookBuffer({
    eventDay1: env.EVENT_DAY_1,
    eventDay2: env.EVENT_DAY_2,
    generatedAtIso: nowIso,
    registrations: regs,
    attendance: att,
    duplicates: dups,
    syncJobs: jobs,
    schoolsById,
  });

  const ts = nowIso.replace(/[:.]/g, '-');
  const versionKey = `snapshots/${ts}_${batchLabel}.xlsx`;

  const { error: uploadErr } = await admin.storage
    .from(env.SYNC_STORAGE_BUCKET)
    .upload(versionKey, buffer, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      upsert: false,
    });
  if (uploadErr) throw uploadErr;

  // Flip latest pointer ONLY after durable upload succeeds (TRD §10 step 4)
  const { error: ptrErr } = await admin.from('system_settings').upsert({
    key: 'master_excel_latest',
    value: {
      versionKey,
      bucket: env.SYNC_STORAGE_BUCKET,
      generatedAt: nowIso,
      registrationCount: regs.length,
      attendanceCount: att.length,
      bytes: buffer.byteLength,
    },
  });
  if (ptrErr) throw ptrErr;

  return {
    versionKey,
    regCount: regs.length,
    attCount: att.length,
  };
}

/**
 * Single-upload manual reconcile: claims runnable outbox jobs once, uploads ONE snapshot,
 * and marks all claimed jobs completed (fixes double-upload redundancy on /admin/sync/reconcile).
 */
export async function reconcileAndCompletePending(workerOwner: string): Promise<{ versionKey: string; regCount: number; attCount: number; completedJobs: number }> {
  const admin = getSupabaseAdmin();
  const { data: claimed } = await admin.rpc('claim_sync_jobs', {
    p_owner: workerOwner,
    p_lease_seconds: env.SYNC_LEASE_SECONDS,
    p_batch_size: 200,
  });
  const jobIds = ((claimed ?? []) as SyncJobRow[]).map((j) => j.id);
  const result = await rebuildAndUploadMasterWorkbook('manual_reconcile');
  if (jobIds.length > 0) {
    await admin.rpc('complete_sync_jobs', {
      p_job_ids: jobIds,
      p_owner: workerOwner,
      p_version_key: result.versionKey,
    });
  }
  return { ...result, completedJobs: jobIds.length };
}

/**
 * Processes one leased batch with heartbeat timer (TRD §10 + R4 debounce coalescing).
 */
export async function runOnce(workerOwner = env.WORKER_ID): Promise<{ claimed: number; versionKey?: string }> {
  const admin = getSupabaseAdmin();
  const { data: claimed, error } = await admin.rpc('claim_sync_jobs', {
    p_owner: workerOwner,
    p_lease_seconds: env.SYNC_LEASE_SECONDS,
    p_batch_size: env.SYNC_MAX_BATCH,
  });
  if (error) throw error;

  const jobs = (claimed ?? []) as SyncJobRow[];
  if (jobs.length === 0) return { claimed: 0 };

  const jobIds = jobs.map((j) => j.id);
  const heartbeat = setInterval(() => {
    void admin.rpc('heartbeat_sync_lease', {
      p_job_ids: jobIds,
      p_owner: workerOwner,
      p_lease_seconds: env.SYNC_LEASE_SECONDS,
    }).then(({ error: hbErr }) => {
      if (hbErr) logger.warn({ err: hbErr }, 'Sync lease heartbeat warning');
    });
  }, Math.max(10_000, Math.floor((env.SYNC_LEASE_SECONDS * 1000) / 4)));

  try {
    const batchLabel = `b${jobs.length}`;
    const result = await rebuildAndUploadMasterWorkbook(batchLabel);
    await admin.rpc('complete_sync_jobs', {
      p_job_ids: jobIds,
      p_owner: workerOwner,
      p_version_key: result.versionKey,
    });
    logger.info({ claimed: jobs.length, ...result }, 'Master Excel snapshot synchronized');
    return { claimed: jobs.length, versionKey: result.versionKey };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ err: msg, claimed: jobs.length }, 'Master Excel sync batch failed; scheduling retries');
    for (const id of jobIds) {
      await admin.rpc('fail_sync_job', { p_job_id: id, p_owner: workerOwner, p_error: msg });
    }
    throw err;
  } finally {
    clearInterval(heartbeat);
  }
}

async function main(): Promise<void> {
  if (!env.isConfigured) {
    logger.error('Supabase env vars missing; cannot start sync worker.');
    process.exit(1);
  }
  if (process.argv.includes('--once')) {
    await runOnce();
    return;
  }
  logger.info({ workerId: env.WORKER_ID, debounceMs: env.SYNC_DEBOUNCE_MS }, 'Leased Excel outbox worker started');
  let shuttingDown = false;
  process.on('SIGINT', () => { shuttingDown = true; });
  process.on('SIGTERM', () => { shuttingDown = true; });

  while (!shuttingDown) {
    try {
      const { data: peek } = await getSupabaseAdmin()
        .from('sync_jobs')
        .select('id')
        .in('status', ['pending', 'retry'])
        .lte('next_retry_at', new Date().toISOString())
        .limit(1);
      if (peek && peek.length > 0 && env.SYNC_DEBOUNCE_MS > 0) {
        // R4: coalesce bursts across concurrent counters into one atomic snapshot upload
        await new Promise((r) => setTimeout(r, env.SYNC_DEBOUNCE_MS));
      }
      await runOnce();
    } catch (err) {
      logger.error({ err }, 'Worker loop error');
    }
    await new Promise((r) => setTimeout(r, env.SYNC_POLL_INTERVAL_MS));
  }
  logger.info('Worker stopped cleanly');
}

const isEntrypoint = process.argv[1]?.includes('sync-worker');
if (isEntrypoint) {
  void main();
}
