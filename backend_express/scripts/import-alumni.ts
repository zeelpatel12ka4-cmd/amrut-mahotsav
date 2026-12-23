/**
 * Phase 1 Staging Importer: Loads Jotana Alumni Data Collection into `alumni_master` ONLY.
 * Guarantees ZERO rows are inserted into `event_registrations` (PRD §6.3 / TR-FR-006).
 * Dry-run by default! Pass `--commit` only after committee approval.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { env } from '../src/config/env.js';
import { getSupabaseAdmin } from '../src/config/supabase.js';
import { normalizePhone } from '../src/utils/phone.js';
import { normalizeNameForMatch, trimCollapseSpaces } from '../src/utils/normalize.js';

function getArg(flag: string, fallback = ''): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const filePath = getArg('--file', 'C:\\Users\\zeelp\\Downloads\\Jotana Alumni Data Collection (2).xlsx');
const shouldCommit = process.argv.includes('--commit');

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('text' in val && val.text !== undefined) return String(val.text);
    if ('result' in val && val.result !== undefined) return String(val.result);
    if ('richText' in val && Array.isArray(val.richText)) return val.richText.map((r) => r.text).join('');
    return JSON.stringify(val);
  }
  return String(val);
}

function parseYear(raw: string, min: number, max: number): { num: number | null; outlier: boolean } {
  if (!raw) return { num: null, outlier: false };
  const m = raw.trim().match(/^(\d{4})(?:\.0+)?$/);
  if (!m) return { num: null, outlier: true };
  const n = Number(m[1]);
  if (n < min || n > max) return { num: null, outlier: true };
  return { num: n, outlier: false };
}

async function run(): Promise<void> {
  const bytes = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('No worksheets in workbook');

  const headers: string[] = [];
  for (let c = 1; c <= ws.columnCount; c++) {
    headers.push(cellToString(ws.getRow(1).getCell(c).value).trim());
  }

  let schoolAliasMap = new Map<string, string>();
  if (shouldCommit && env.isConfigured) {
    const { data: schools } = await getSupabaseAdmin().from('schools').select('id, name_gu, name_en, aliases');
    for (const s of schools ?? []) {
      const names = [s.name_gu, s.name_en, ...(Array.isArray(s.aliases) ? s.aliases : [])];
      for (const n of names) schoolAliasMap.set(normalizeNameForMatch(String(n)), String(s.id));
    }
  }

  const prepared: Record<string, unknown>[] = [];
  let flaggedCount = 0;

  for (let r = 2; r <= ws.rowCount; r++) {
    const rawObj: Record<string, string> = {};
    headers.forEach((h, i) => { rawObj[h] = cellToString(ws.getRow(r).getCell(i + 1).value).trim(); });

    const fullName = trimCollapseSpaces(rawObj['Full Name'] ?? '');
    if (!fullName) continue;

    const phoneNorm = normalizePhone(rawObj['Full Number'] || rawObj['Mobile / WhatsApp Number'] || '');
    const waNorm = rawObj['Different WhatsApp Number'] ? normalizePhone(rawObj['Different WhatsApp Number']) : null;
    const ly = parseYear(rawObj['Last Study Year'] ?? '', 1930, 2026);
    const by = parseYear(rawObj['Year of Birth'] ?? '', 1920, 2025);
    const schoolRaw = rawObj['School'] ?? '';
    const schoolId = schoolRaw ? (schoolAliasMap.get(normalizeNameForMatch(schoolRaw)) ?? null) : null;

    const flags: string[] = [];
    if (!phoneNorm.isValid) flags.push('phone_needs_check');
    if (!rawObj['GR Number']) flags.push('missing_gr');
    if (!schoolRaw) flags.push('missing_school');
    if (ly.outlier) flags.push('last_study_year_outlier');
    if (by.outlier) flags.push('birth_year_outlier');
    if (!rawObj['Last Study Year']) flags.push('missing_last_study_year');
    if (flags.length > 0) flaggedCount++;

    prepared.push({
      source_row_number: r,
      source_file: path.basename(filePath),
      raw_row: rawObj,
      full_name_raw: fullName,
      full_name_norm: normalizeNameForMatch(fullName),
      country_code_raw: rawObj['Country Code'] || null,
      mobile_raw: rawObj['Full Number'] || rawObj['Mobile / WhatsApp Number'] || null,
      mobile_e164: phoneNorm.e164,
      whatsapp_raw: rawObj['Different WhatsApp Number'] || null,
      whatsapp_e164: waNorm?.e164 ?? null,
      birth_place_raw: rawObj['Birth Place / Native Place'] || null,
      current_city_raw: rawObj['Current Village / City'] || null,
      current_address_raw: rawObj['Current Address'] || null,
      gr_number_raw: rawObj['GR Number'] || null,
      school_raw: schoolRaw || null,
      school_id: schoolId,
      last_study_year_raw: rawObj['Last Study Year'] || null,
      last_study_year_num: ly.num,
      year_of_birth_raw: rawObj['Year of Birth'] || null,
      year_of_birth_num: by.num,
      qualification_raw: rawObj['Highest Educational Qualification'] || null,
      occupation_raw: rawObj['Current Occupation / Job / Business'] || null,
      email_raw: rawObj['Email ID'] || null,
      reunion_intention: rawObj['Reunion Attendance Intention'] || null,
      additional_note_raw: rawObj['Additional Information / Note'] || null,
      source_label: rawObj['Source'] || null,
      quality_flags: flags,
    });
  }

  console.log(`Prepared ${prepared.length} rows (sha256=${sha256.slice(0, 12)}..., rowsWithFlags=${flaggedCount}).`);
  if (!shouldCommit) {
    console.log('DRY RUN complete — nothing written to database. Pass --commit after committee approval.');
    return;
  }
  if (!env.isConfigured) {
    throw new Error('Cannot commit: Supabase env vars not configured in backend_express/.env');
  }

  const admin = getSupabaseAdmin();
  const { data: batch, error: bErr } = await admin
    .from('import_batches')
    .insert({
      import_type: 'alumni_reference',
      file_name: path.basename(filePath),
      file_sha256: sha256,
      total_rows: prepared.length,
      valid_rows: prepared.length,
      error_rows: 0,
      status: 'committed',
      committed_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (bErr || !batch) throw bErr ?? new Error('Failed to create import_batch');

  const CHUNK = 250;
  for (let i = 0; i < prepared.length; i += CHUNK) {
    const slice = prepared.slice(i, i + CHUNK).map((row) => ({ ...row, import_batch_id: batch.id }));
    const { error } = await admin.from('alumni_master').insert(slice);
    if (error) throw error;
    console.log(`Inserted alumni_master rows ${i + 1}..${Math.min(i + CHUNK, prepared.length)}`);
  }

  console.log(`COMMIT complete into alumni_master ONLY (import_batch_id=${batch.id}). event_registrations untouched.`);
}

void run().catch((err) => { console.error(err); process.exit(1); });
