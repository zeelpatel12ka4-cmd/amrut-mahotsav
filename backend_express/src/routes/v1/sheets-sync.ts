import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getSupabaseAdmin } from '../../config/supabase.js';
import { rateLimit, validateBody } from '../../middleware/index.js';
import { sendSuccess } from '../../utils/response.js';
import { AppError, Errors } from '../../utils/errors.js';
import { normalizePhone } from '../../utils/phone.js';
import { normalizeNameForMatch, trimCollapseSpaces } from '../../utils/normalize.js';
import { sanitizeSpreadsheetCell } from '../../utils/formula-safe.js';
import { hashIp } from '../../utils/qr-crypto.js';
import { fetchAllRows } from '../../utils/paginate.js';

const LIVE_SHEET_BATCH_FILENAME = 'google_sheet_live_sync';

export const SheetsImportRowSchema = z.object({
  rowNumber: z.coerce.number().int().min(2).max(1_000_000),
  fullName: z.string().trim().min(1).max(200),
  mobile: z.string().trim().max(40).optional().nullable(),
  whatsapp: z.string().trim().max(40).optional().nullable(),
  school: z.string().trim().max(250).optional().nullable(),
  lastStudyYear: z.union([z.string(), z.number()]).optional().nullable(),
  birthPlace: z.string().trim().max(150).optional().nullable(),
  currentCity: z.string().trim().max(150).optional().nullable(),
  currentAddress: z.string().trim().max(500).optional().nullable(),
  yearOfBirth: z.union([z.string(), z.number()]).optional().nullable(),
  qualification: z.string().trim().max(200).optional().nullable(),
  occupation: z.string().trim().max(200).optional().nullable(),
  email: z.string().trim().max(200).optional().nullable(),
  additionalNote: z.string().trim().max(1000).optional().nullable(),
  timestamp: z.string().trim().max(100).optional().nullable(),
  rawRow: z.record(z.string(), z.unknown()).optional(),
});

export const SheetsImportPayloadSchema = z.object({
  sheetName: z.string().trim().min(1).max(120).optional().default('Google Sheet'),
  rows: z.array(SheetsImportRowSchema).min(1).max(250),
});

export function parseYearSafe(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const m = String(raw).match(/(19\d{2}|20[0-2]\d)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1900 && n <= 2026 ? n : null;
}

export function matchCanonicalSchoolId(
  schoolText: string | null | undefined,
  schools: { id: string; code: string; name_en: string; name_gu: string }[],
): string | null {
  if (!schoolText) return null;
  const needle = trimCollapseSpaces(schoolText).toLowerCase();
  if (!needle) return null;
  for (const s of schools) {
    const en = s.name_en.toLowerCase();
    const gu = s.name_gu.toLowerCase();
    const code = s.code.toLowerCase();
    if (needle === code || needle === en || needle === gu) return s.id;
  }
  for (const s of schools) {
    const en = s.name_en.toLowerCase();
    const gu = s.name_gu.toLowerCase();
    if ((en && (needle.includes(en) || en.includes(needle))) || (gu && (needle.includes(gu) || gu.includes(needle)))) {
      return s.id;
    }
  }
  return null;
}

function safeEqualSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireSheetsSecret(req: Request, _res: Response, next: NextFunction) {
  const expected = env.SHEETS_SYNC_SECRET?.trim() ?? '';
  if (!expected || expected.length < 24) {
    return next(new AppError(503, 'SHEETS_SYNC_DISABLED', 'Google Sheets live sync is not configured on the server yet.'));
  }
  const provided = String(req.header('x-sheets-sync-secret') ?? '').trim();
  if (!provided || !safeEqualSecret(provided, expected)) {
    return next(Errors.unauthorized('Invalid or missing X-Sheets-Sync-Secret header.'));
  }
  next();
}

async function getOrCreateLiveSyncBatchId(): Promise<string> {
  const admin = getSupabaseAdmin();
  const { data: existing, error: selErr } = await admin
    .from('import_batches')
    .select('id')
    .eq('import_type', 'alumni_reference')
    .eq('file_name', LIVE_SHEET_BATCH_FILENAME)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (selErr) throw selErr;
  if (existing?.id) return String(existing.id);

  const sha = crypto.createHash('sha256').update(LIVE_SHEET_BATCH_FILENAME).digest('hex');
  const { data: created, error: insErr } = await admin
    .from('import_batches')
    .insert({
      import_type: 'alumni_reference',
      file_name: LIVE_SHEET_BATCH_FILENAME,
      file_sha256: sha,
      column_map: { source: 'google_apps_script_live_sync' },
      status: 'committed',
      committed_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (insErr) throw insErr;
  return String(created.id);
}

export const sheetsSyncRouter = Router();

// 1. Connection & Auth check for Apps Script menu ("Test Connection")
sheetsSyncRouter.get(
  '/integrations/sheets/ping',
  rateLimit('sheets_ping', 60, 60),
  requireSheetsSecret,
  async (_req, res) => {
    const admin = getSupabaseAdmin();
    const [{ count: alumniCount }, { count: regCount }] = await Promise.all([
      admin.from('alumni_master').select('id', { count: 'exact', head: true }),
      admin.from('event_registrations').select('id', { count: 'exact', head: true }).neq('status', 'deactivated'),
    ]);
    sendSuccess(res, {
      connected: true,
      serverTime: new Date().toISOString(),
      alumniMasterCount: alumniCount ?? 0,
      activeRegistrationsCount: regCount ?? 0,
    });
  },
);

// 2. Push new rows from Google Sheet -> Supabase alumni_master (idempotent, supports shared family mobiles!)
sheetsSyncRouter.post(
  '/integrations/sheets/import-alumni',
  rateLimit('sheets_import', 60, 60),
  requireSheetsSecret,
  validateBody(SheetsImportPayloadSchema),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const { sheetName, rows } = req.body as z.infer<typeof SheetsImportPayloadSchema>;

    const [batchId, schoolsRes] = await Promise.all([
      getOrCreateLiveSyncBatchId(),
      admin.from('schools').select('id, code, name_en, name_gu'),
    ]);
    if (schoolsRes.error) throw schoolsRes.error;
    const schools = (schoolsRes.data ?? []) as { id: string; code: string; name_en: string; name_gu: string }[];

    // Normalize candidate rows and collect mobile numbers for existing-record dedup
    const prepared = rows.map((r) => {
      const fullNameRaw = trimCollapseSpaces(r.fullName);
      const fullNameNorm = normalizeNameForMatch(fullNameRaw);
      const phone = r.mobile ? normalizePhone(r.mobile) : null;
      const wa = r.whatsapp ? normalizePhone(r.whatsapp) : null;
      return {
        row: r,
        fullNameRaw,
        fullNameNorm,
        mobileRaw: r.mobile?.trim() || null,
        mobileE164: phone?.e164 ?? null,
        waRaw: r.whatsapp?.trim() || null,
        waE164: wa?.e164 ?? null,
      };
    });

    const uniqueMobiles = [...new Set(prepared.map((p) => p.mobileE164).filter(Boolean) as string[])];
    const existingPairKeys = new Set<string>();
    const existingNoMobileNames = new Set<string>();

    if (uniqueMobiles.length > 0) {
      const { data: existingByPhone, error: phoneErr } = await admin
        .from('alumni_master')
        .select('mobile_e164, full_name_norm')
        .in('mobile_e164', uniqueMobiles);
      if (phoneErr) throw phoneErr;
      for (const e of existingByPhone ?? []) {
        existingPairKeys.add(`${String(e.mobile_e164)}|${String(e.full_name_norm)}`);
      }
    }

    const noPhoneNames = [...new Set(prepared.filter((p) => !p.mobileE164 && p.fullNameNorm).map((p) => p.fullNameNorm))];
    if (noPhoneNames.length > 0) {
      const { data: existingByName } = await admin
        .from('alumni_master')
        .select('full_name_norm, mobile_e164')
        .in('full_name_norm', noPhoneNames);
      for (const e of existingByName ?? []) {
        if (!e.mobile_e164) existingNoMobileNames.add(String(e.full_name_norm));
      }
    }

    // Track already-used source_row_numbers in this live-sync batch so retries never duplicate
    const rowNumbers = prepared.map((p) => p.row.rowNumber);
    const { data: existingBatchRows } = await admin
      .from('alumni_master')
      .select('source_row_number')
      .eq('import_batch_id', batchId)
      .in('source_row_number', rowNumbers);
    const seenBatchRows = new Set((existingBatchRows ?? []).map((r) => Number(r.source_row_number)));

    const toInsert: Record<string, unknown>[] = [];
    let skippedExisting = 0;
    let skippedInvalid = 0;
    const seenInPayload = new Set<string>();

    for (const p of prepared) {
      if (!p.fullNameRaw || !p.fullNameNorm) {
        skippedInvalid++;
        continue;
      }
      if (seenBatchRows.has(p.row.rowNumber)) {
        skippedExisting++;
        continue;
      }
      // Same person + same normalized mobile (preserves shared family mobile numbers with different names!)
      const dedupKey = p.mobileE164 ? `${p.mobileE164}|${p.fullNameNorm}` : `NOMOB|${p.fullNameNorm}`;
      if (
        (p.mobileE164 && existingPairKeys.has(dedupKey))
        || (!p.mobileE164 && existingNoMobileNames.has(p.fullNameNorm))
        || seenInPayload.has(dedupKey)
      ) {
        skippedExisting++;
        continue;
      }
      seenInPayload.add(dedupKey);

      const flags: string[] = ['google_sheet_live_sync'];
      if (!p.mobileE164) flags.push('missing_or_invalid_mobile');
      const schoolId = matchCanonicalSchoolId(p.row.school, schools);
      if (p.row.school && !schoolId) flags.push('unmatched_school');

      toInsert.push({
        import_batch_id: batchId,
        source_row_number: p.row.rowNumber,
        source_file: sheetName,
        raw_row: p.row.rawRow ?? p.row,
        full_name_raw: p.fullNameRaw,
        full_name_norm: p.fullNameNorm,
        mobile_raw: p.mobileRaw,
        mobile_e164: p.mobileE164,
        whatsapp_raw: p.waRaw,
        whatsapp_e164: p.waE164,
        birth_place_raw: p.row.birthPlace ?? null,
        current_city_raw: p.row.currentCity ?? null,
        current_address_raw: p.row.currentAddress ?? null,
        school_raw: p.row.school ?? null,
        school_id: schoolId,
        last_study_year_raw: p.row.lastStudyYear != null ? String(p.row.lastStudyYear) : null,
        last_study_year_num: parseYearSafe(p.row.lastStudyYear),
        year_of_birth_raw: p.row.yearOfBirth != null ? String(p.row.yearOfBirth) : null,
        year_of_birth_num: parseYearSafe(p.row.yearOfBirth),
        qualification_raw: p.row.qualification ?? null,
        occupation_raw: p.row.occupation ?? null,
        email_raw: p.row.email ?? null,
        additional_note_raw: p.row.additionalNote ?? null,
        source_label: 'google_sheet_apps_script',
        quality_flags: flags,
      });
    }

    let inserted = 0;
    if (toInsert.length > 0) {
      const { data: insData, error: insErr } = await admin
        .from('alumni_master')
        .upsert(toInsert, { onConflict: 'import_batch_id,source_row_number', ignoreDuplicates: true })
        .select('id');
      if (insErr) throw insErr;
      inserted = (insData ?? []).length;

      // Update live batch counts (best-effort)
      const { count: batchTotal } = await admin
        .from('alumni_master')
        .select('id', { count: 'exact', head: true })
        .eq('import_batch_id', batchId);
      await admin
        .from('import_batches')
        .update({ total_rows: batchTotal ?? 0, valid_rows: batchTotal ?? 0 })
        .eq('id', batchId);

      await admin.from('audit_logs').insert({
        actor_id: null,
        actor_role: 'system_sheets_sync',
        action: 'sheets_sync.import_alumni',
        target_table: 'alumni_master',
        target_id: batchId,
        after_data: { sheetName, received: rows.length, inserted, skippedExisting, skippedInvalid },
        request_id: req.requestId,
        ip_hash: hashIp(req.ip),
      });
    }

    sendSuccess(res, {
      batchId,
      received: rows.length,
      inserted,
      skippedExisting,
      skippedInvalid,
    }, inserted > 0 ? 201 : 200);
  },
);

// 3. Pull live Supabase data -> Google Sheet dedicated output tabs (formula-safe!)
sheetsSyncRouter.get(
  '/integrations/sheets/snapshot',
  rateLimit('sheets_snapshot', 30, 60),
  requireSheetsSecret,
  async (_req, res) => {
    const admin = getSupabaseAdmin();
    const [regs, attRows, schoolsRes, mealTypesRes, selData, allocData, issueData, alumniCountRes] = await Promise.all([
      fetchAllRows<Record<string, unknown>>((from, to) =>
        admin
          .from('event_registrations')
          .select('id, registration_id, full_name, mobile_e164, school_id, school_other_text, last_study_year, village, current_city, current_address, occupation, source, status, created_at')
          .neq('status', 'deactivated')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      ),
      fetchAllRows<Record<string, unknown>>((from, to) =>
        admin
          .from('attendance')
          .select('registration_id, event_date, check_in_time, scan_method, status')
          .eq('status', 'checked_in')
          .order('check_in_time', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      ),
      admin.from('schools').select('id, name_en, name_gu'),
      admin.from('meal_types').select('id, code, event_date, name_en, sort_order').eq('is_active', true).order('sort_order', { ascending: true }),
      fetchAllRows((from, to) =>
        admin
          .from('meal_selections')
          .select('registration_id, meal_type_id, selected')
          .eq('selected', true)
          .order('id', { ascending: true })
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        admin
          .from('meal_allocations')
          .select('registration_id, meal_type_id, allocated_qty')
          .order('id', { ascending: true })
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        admin
          .from('meal_issuances')
          .select('registration_id, meal_type_id, issued_qty')
          .order('id', { ascending: true })
          .range(from, to),
      ),
      admin.from('alumni_master').select('id', { count: 'exact', head: true }),
    ]);
    const attRes = { data: attRows };
    const selRes = { data: selData };
    const allocRes = { data: allocData };
    const issueRes = { data: issueData };
    const regById = new Map(regs.map((r) => [String(r.id), r]));
    const schoolById = new Map((schoolsRes.data ?? []).map((s) => [String(s.id), String(s.name_en || s.name_gu || '')]));
    const mealTypes = (mealTypesRes.data ?? []) as { id: string; code: string; event_date: string; name_en: string; sort_order: number }[];
    const mtById = new Map(mealTypes.map((m) => [m.id, m]));

    const day1ByReg = new Map<string, Record<string, unknown>>();
    const day2ByReg = new Map<string, Record<string, unknown>>();
    const day1Rows: (string | number | boolean | null)[][] = [
      ['Registration ID', 'Name', 'School', 'Village', 'Check-in Time', 'Method', 'Status'],
    ];
    const day2Rows: (string | number | boolean | null)[][] = [
      ['Registration ID', 'Name', 'School', 'Village', 'Check-in Time', 'Method', 'Status'],
    ];

    for (const a of attRes.data ?? []) {
      const rid = String(a.registration_id);
      const reg = regById.get(rid);
      if (!reg) continue;
      const schoolName = reg.school_id ? (schoolById.get(String(reg.school_id)) ?? '') : String(reg.school_other_text ?? '');
      const row = [
        reg.registration_id,
        reg.full_name,
        schoolName,
        reg.village ?? reg.current_city ?? '',
        a.check_in_time,
        a.scan_method,
        a.status,
      ].map(sanitizeSpreadsheetCell);
      if (String(a.event_date) === env.EVENT_DAY_1) {
        day1ByReg.set(rid, a);
        day1Rows.push(row);
      } else if (String(a.event_date) === env.EVENT_DAY_2) {
        day2ByReg.set(rid, a);
        day2Rows.push(row);
      }
    }

    const selByReg = new Map<string, Set<string>>();
    for (const s of selRes.data ?? []) {
      const rid = String(s.registration_id);
      if (!regById.has(rid)) continue;
      const set = selByReg.get(rid) ?? new Set<string>();
      set.add(String(s.meal_type_id));
      selByReg.set(rid, set);
    }

    const allocMap = new Map<string, number>();
    for (const a of allocRes.data ?? []) {
      const rid = String(a.registration_id);
      if (!regById.has(rid)) continue;
      allocMap.set(`${rid}|${String(a.meal_type_id)}`, Number(a.allocated_qty ?? 0));
    }

    const issueMap = new Map<string, number>();
    for (const i of issueRes.data ?? []) {
      const rid = String(i.registration_id);
      if (!regById.has(rid)) continue;
      const key = `${rid}|${String(i.meal_type_id)}`;
      issueMap.set(key, (issueMap.get(key) ?? 0) + Number(i.issued_qty ?? 0));
    }

    const regRows: (string | number | boolean | null)[][] = [
      ['Registration ID', 'First Name', 'Mobile', 'School', 'Passing Year', 'Village', 'Source', 'Status', 'Day 1', 'Day 2', 'Selected Meals', 'Created At', 'Current Address', 'Current Occupation'],
    ];
    const mealRows: (string | number | boolean | null)[][] = [
      ['Registration ID', 'Name', 'Village', 'Event Date', 'Meal', 'Selected', 'Allocated Qty', 'Issued Qty', 'Remaining Qty'],
    ];

    for (const r of regs) {
      const rid = String(r.id);
      const schoolName = r.school_id ? (schoolById.get(String(r.school_id)) ?? '') : String(r.school_other_text ?? '');
      const selSet = selByReg.get(rid) ?? new Set<string>();
      const selLabels = [...selSet]
        .map((mtId) => mtById.get(mtId))
        .filter((m): m is { id: string; code: string; event_date: string; name_en: string; sort_order: number } => Boolean(m))
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((m) => `${m.event_date === env.EVENT_DAY_1 ? 'D1' : 'D2'} ${m.name_en.replace('Morning ', '')}`)
        .join(', ');

      regRows.push([
        r.registration_id,
        r.full_name,
        r.mobile_e164,
        schoolName,
        r.last_study_year ?? '',
        r.village ?? r.current_city ?? '',
        r.source,
        r.status,
        day1ByReg.has(rid) ? 'YES' : 'NO',
        day2ByReg.has(rid) ? 'YES' : 'NO',
        selLabels,
        r.created_at,
        r.current_address ?? '',
        r.occupation ?? '',
      ].map(sanitizeSpreadsheetCell));

      for (const mt of mealTypes) {
        const key = `${rid}|${mt.id}`;
        const selected = selSet.has(mt.id);
        const allocated = allocMap.get(key) ?? 0;
        const issued = issueMap.get(key) ?? 0;
        if (!selected && allocated === 0 && issued === 0) continue;
        mealRows.push([
          r.registration_id,
          r.full_name,
          r.village ?? r.current_city ?? '',
          mt.event_date,
          mt.name_en,
          selected ? 'YES' : 'NO',
          allocated,
          issued,
          Math.max(0, allocated - issued),
        ].map(sanitizeSpreadsheetCell));
      }
    }

    sendSuccess(res, {
      generatedAt: new Date().toISOString(),
      summary: {
        totalActiveRegistrations: regs.length,
        totalAlumniMaster: alumniCountRes.count ?? 0,
        day1CheckedIn: day1Rows.length - 1,
        day2CheckedIn: day2Rows.length - 1,
        mealPassRows: mealRows.length - 1,
      },
      sheets: {
        registrations: regRows,
        day1Attendance: day1Rows,
        day2Attendance: day2Rows,
        mealPasses: mealRows,
      },
    });
  },
);
