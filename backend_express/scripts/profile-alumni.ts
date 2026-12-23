/**
 * Phase 1 Non-Destructive Profiler for Jotana Alumni Data Collection workbook.
 * Outputs a Committee Validation Report (Markdown + non-PII summary) to docs/reports/.
 * Usage: npm run profile:alumni -- --file "C:\Users\zeelp\Downloads\Jotana Alumni Data Collection (2).xlsx"
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { normalizePhone } from '../src/utils/phone.js';
import { normalizeNameForMatch } from '../src/utils/normalize.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const filePath = getArg(
  '--file',
  'C:\\Users\\zeelp\\Downloads\\Jotana Alumni Data Collection (2).xlsx',
);
const outDir = path.resolve(process.cwd(), '../docs/reports');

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

async function run(): Promise<void> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Workbook not found: ${filePath}`);
  }
  const bytes = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Workbook has no worksheets');

  const headerRow = ws.getRow(1);
  const headers: string[] = [];
  for (let c = 1; c <= ws.columnCount; c++) {
    headers.push(cellToString(headerRow.getCell(c).value).trim());
  }

  const totalDataRows = ws.rowCount - 1;
  const blanks = headers.map(() => 0);
  const phoneGroups = new Map<string, number[]>();
  const schoolCounts = new Map<string, number>();
  const studyYearOutliers: { row: number; raw: string }[] = [];
  const birthYearOutliers: { row: number; raw: string }[] = [];
  const invalidPhones: { row: number; flag: string }[] = [];
  const namePhoneDupes = new Map<string, number[]>();

  const idxOf = (label: string) => headers.findIndex((h) => h.toLowerCase() === label.toLowerCase());
  const iName = idxOf('Full Name');
  const iFullNum = idxOf('Full Number');
  const iMob = idxOf('Mobile / WhatsApp Number');
  const iSchool = idxOf('School');
  const iLastYear = idxOf('Last Study Year');
  const iBirthYear = idxOf('Year of Birth');

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const vals = headers.map((_, c) => cellToString(row.getCell(c + 1).value).trim());
    vals.forEach((v, i) => { if (!v) blanks[i]++; });

    const phoneRaw = vals[iFullNum] || vals[iMob] || '';
    const phone = normalizePhone(phoneRaw);
    if (phone.e164) {
      const list = phoneGroups.get(phone.e164) ?? [];
      list.push(r);
      phoneGroups.set(phone.e164, list);
      if (!phone.isValid) invalidPhones.push({ row: r, flag: 'invalid_format_fallback_used' });
    } else if (phoneRaw) {
      invalidPhones.push({ row: r, flag: 'unparseable_phone' });
    }

    const nameNorm = normalizeNameForMatch(vals[iName] ?? '');
    if (phone.e164 && nameNorm) {
      const key = `${phone.e164}|${nameNorm}`;
      const list = namePhoneDupes.get(key) ?? [];
      list.push(r);
      namePhoneDupes.set(key, list);
    }

    const sch = vals[iSchool] ?? '';
    if (sch) schoolCounts.set(sch, (schoolCounts.get(sch) ?? 0) + 1);

    const checkYear = (raw: string, bucket: { row: number; raw: string }[], min: number, max: number) => {
      if (!raw) return;
      const m = raw.match(/^(\d{4})(?:\.0+)?$/);
      if (!m) { bucket.push({ row: r, raw }); return; }
      const y = Number(m[1]);
      if (y < min || y > max) bucket.push({ row: r, raw });
    };
    if (iLastYear >= 0) checkYear(vals[iLastYear], studyYearOutliers, 1930, 2026);
    if (iBirthYear >= 0) checkYear(vals[iBirthYear], birthYearOutliers, 1920, 2025);
  }

  const repeatedPhoneClusters = [...phoneGroups.entries()].filter(([, rows]) => rows.length > 1);
  const repeatedRowsTotal = repeatedPhoneClusters.reduce((acc, [, rows]) => acc + rows.length, 0);
  const samePhoneSameName = [...namePhoneDupes.entries()].filter(([, rows]) => rows.length > 1);

  fs.mkdirSync(outDir, { recursive: true });
  const mdLines = [
    '# Alumni Reference Workbook — Validation & Profiling Report',
    '',
    `- **Source File:** \`${path.basename(filePath)}\``,
    `- **SHA-256:** \`${sha256}\``,
    `- **Worksheet:** \`${ws.name}\``,
    `- **Data Rows:** **${totalDataRows}** | **Columns:** **${headers.length}**`,
    `- **Generated:** ${new Date().toISOString()}`,
    '- **Policy:** Non-PII report — raw phone numbers and personal names are intentionally redacted. Original workbook untouched.',
    '',
    '## Blank Counts Per Column',
    '| # | Column | Blank Count | % Blank |',
    '| --- | --- | --- | --- |',
    ...headers.map((h, i) => `| ${i + 1} | ${h} | ${blanks[i]} | ${((blanks[i] * 100) / Math.max(1, totalDataRows)).toFixed(1)}% |`),
    '',
    '## Duplicate & Data Quality Signals',
    `- **Unique normalized E.164 phones:** ${phoneGroups.size}`,
    `- **Repeated phone groups (may be shared family mobiles):** **${repeatedPhoneClusters.length}** groups (**${repeatedRowsTotal}** rows)`,
    `- **Exact same normalized phone + exact normalized name clusters:** **${samePhoneSameName.length}** groups`,
    `- **Invalid/fallback phones:** ${invalidPhones.length} rows`,
    `- **Last Study Year outliers / non-4-digit (outside 1930–2026):** **${studyYearOutliers.length}** rows (first 20 row numbers: ${studyYearOutliers.slice(0, 20).map((o) => o.row).join(', ')})`,
    `- **Year of Birth outliers / non-4-digit (outside 1920–2025):** **${birthYearOutliers.length}** rows (first 20 row numbers: ${birthYearOutliers.slice(0, 20).map((o) => o.row).join(', ')})`,
    '',
    '## Distinct Raw School Values',
    '| Count | Raw School String |',
    '| --- | --- |',
    ...[...schoolCounts.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${v} | ${k} |`),
    '',
    '## Candidate Same-Phone + Same-Name Row Numbers (Review Only — Never Auto-Merged)',
    ...samePhoneSameName.slice(0, 50).map(([, rows], i) => `${i + 1}. Rows: ${rows.join(', ')}`),
  ];

  const reportPath = path.join(outDir, 'alumni_validation_report.md');
  fs.writeFileSync(reportPath, mdLines.join('\n'), 'utf8');
  console.log(`Validation report written to: ${reportPath}`);
  console.log(`Summary: rows=${totalDataRows}, cols=${headers.length}, repeatedPhoneGroups=${repeatedPhoneClusters.length}, samePhoneSameName=${samePhoneSameName.length}, lastYearOutliers=${studyYearOutliers.length}, birthYearOutliers=${birthYearOutliers.length}`);
}

void run().catch((err) => { console.error(err); process.exit(1); });
