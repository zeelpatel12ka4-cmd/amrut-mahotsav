import ExcelJS from 'exceljs';
import { sanitizeSpreadsheetCell, csvEscape } from '../../utils/formula-safe.js';

export interface MasterSnapshotInput {
  eventDay1: string;
  eventDay2: string;
  generatedAtIso: string;
  registrations: Record<string, unknown>[];
  attendance: Record<string, unknown>[];
  duplicates: Record<string, unknown>[];
  syncJobs: Record<string, unknown>[];
  schoolsById: Map<string, { nameEn: string; nameGu: string }>;
}

function styleHeader(sheet: ExcelJS.Worksheet): void {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFF8ED' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B1426' } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: Math.max(1, sheet.columnCount) },
  };
}

function safeRow(values: Record<string, unknown>, keys: string[]): (string | number | boolean | null)[] {
  return keys.map((k) => sanitizeSpreadsheetCell(values[k]));
}

/**
 * Generates the authoritative 7-sheet master workbook (PRD §12.2 / TRD §10),
 * keyed by stable database UUIDs so retrying/rebuilding never produces duplicate rows.
 */
export async function buildMasterWorkbookBuffer(input: MasterSnapshotInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Amrut Mahotsav 2026 System';
  wb.created = new Date(input.generatedAtIso);

  const regByUuid = new Map<string, Record<string, unknown>>();
  for (const r of input.registrations) regByUuid.set(String(r.id), r);

  // Sheet 1: Registrations
  const sReg = wb.addWorksheet('Registrations');
  sReg.columns = [
    { header: 'DB_UUID', key: 'id', width: 38 },
    { header: 'Registration ID', key: 'registration_id', width: 16 },
    { header: 'Full Name', key: 'full_name', width: 28 },
    { header: 'Mobile (E.164)', key: 'mobile_e164', width: 18 },
    { header: 'Mobile Verified', key: 'mobile_verified', width: 14 },
    { header: 'WhatsApp', key: 'whatsapp_e164', width: 18 },
    { header: 'School', key: 'school_name', width: 30 },
    { header: 'Last Study Year', key: 'last_study_year', width: 15 },
    { header: 'Birth Place', key: 'birth_place', width: 20 },
    { header: 'Current City', key: 'current_city', width: 20 },
    { header: 'Current Address', key: 'current_address', width: 30 },
    { header: 'Year of Birth', key: 'year_of_birth', width: 13 },
    { header: 'Qualification', key: 'qualification', width: 22 },
    { header: 'Occupation', key: 'occupation', width: 22 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Source', key: 'source', width: 16 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Duplicate Status', key: 'duplicate_review_status', width: 22 },
    { header: 'Created At', key: 'created_at', width: 22 },
    { header: 'Additional Note', key: 'additional_note', width: 28 },
  ];
  for (const r of input.registrations) {
    const sch = r.school_id ? input.schoolsById.get(String(r.school_id)) : undefined;
    sReg.addRow(safeRow({
      ...r,
      school_name: sch ? `${sch.nameGu} (${sch.nameEn})` : (r.school_other_text ?? ''),
    }, sReg.columns.map((c) => String(c.key))));
  }
  styleHeader(sReg);

  // Helper for Day 1 & Day 2 Attendance sheets
  const buildAttSheet = (sheetName: string, eventDate: string): number => {
    const ws = wb.addWorksheet(sheetName);
    ws.columns = [
      { header: 'Attendance_UUID', key: 'id', width: 38 },
      { header: 'Registration_UUID', key: 'registration_id', width: 38 },
      { header: 'Registration Code', key: 'reg_code', width: 16 },
      { header: 'Full Name', key: 'full_name', width: 28 },
      { header: 'School', key: 'school_name', width: 28 },
      { header: 'Event Date', key: 'event_date', width: 13 },
      { header: 'Check-in Time', key: 'check_in_time', width: 24 },
      { header: 'Status', key: 'status', width: 15 },
      { header: 'Method', key: 'scan_method', width: 18 },
      { header: 'Counter ID', key: 'counter_id', width: 36 },
      { header: 'Operator ID', key: 'operator_id', width: 36 },
      { header: 'Offline Sheet Ref', key: 'offline_sheet_ref', width: 20 },
      { header: 'Correction Reason', key: 'correction_reason', width: 26 },
    ];
    const rows = input.attendance.filter((a) => String(a.event_date) === eventDate);
    for (const a of rows) {
      const reg = regByUuid.get(String(a.registration_id));
      const sch = reg?.school_id ? input.schoolsById.get(String(reg.school_id)) : undefined;
      ws.addRow(safeRow({
        ...a,
        reg_code: reg?.registration_id ?? '',
        full_name: reg?.full_name ?? '',
        school_name: sch?.nameGu ?? reg?.school_other_text ?? '',
      }, ws.columns.map((c) => String(c.key))));
    }
    styleHeader(ws);
    return rows.filter((a) => a.status === 'checked_in').length;
  };

  // Sheet 2 & Sheet 3
  const day1Count = buildAttSheet('Day 1 Attendance', input.eventDay1);
  const day2Count = buildAttSheet('Day 2 Attendance', input.eventDay2);

  // Sheet 4: New Registrations (operational convenience view — sorted newest first)
  const sNew = wb.addWorksheet('New Registrations');
  sNew.columns = [
    { header: 'DB_UUID', key: 'id', width: 38 },
    { header: 'Registration ID', key: 'registration_id', width: 16 },
    { header: 'Full Name', key: 'full_name', width: 28 },
    { header: 'Mobile', key: 'mobile_e164', width: 18 },
    { header: 'School', key: 'school_name', width: 28 },
    { header: 'Last Study Year', key: 'last_study_year', width: 15 },
    { header: 'Source', key: 'source', width: 16 },
    { header: 'Created At', key: 'created_at', width: 24 },
  ];
  const recent = [...input.registrations].sort((a, b) =>
    String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
  );
  for (const r of recent) {
    const sch = r.school_id ? input.schoolsById.get(String(r.school_id)) : undefined;
    sNew.addRow(safeRow({
      ...r,
      school_name: sch?.nameGu ?? r.school_other_text ?? '',
    }, sNew.columns.map((c) => String(c.key))));
  }
  styleHeader(sNew);

  // Sheet 5: Duplicate Review
  const sDup = wb.addWorksheet('Duplicate Review');
  sDup.columns = [
    { header: 'Duplicate_UUID', key: 'id', width: 38 },
    { header: 'Registration_UUID', key: 'registration_id', width: 38 },
    { header: 'Candidate_Reg_UUID', key: 'candidate_registration_id', width: 38 },
    { header: 'Candidate_Alumni_UUID', key: 'candidate_alumni_id', width: 38 },
    { header: 'Match Score', key: 'match_score', width: 13 },
    { header: 'Status', key: 'status', width: 28 },
    { header: 'Decision Note', key: 'decision_note', width: 30 },
    { header: 'Reviewed At', key: 'reviewed_at', width: 24 },
  ];
  for (const d of input.duplicates) {
    sDup.addRow(safeRow(d, sDup.columns.map((c) => String(c.key))));
  }
  styleHeader(sDup);

  // Sheet 6: Summary
  const sSum = wb.addWorksheet('Summary');
  sSum.columns = [
    { header: 'Metric', key: 'metric', width: 38 },
    { header: 'Value', key: 'value', width: 24 },
  ];
  const activeRegs = input.registrations.filter((r) => r.status !== 'deactivated');
  const unresolvedDupes = input.duplicates.filter((d) =>
    d.status === 'possible_match' || d.status === 'needs_review',
  );
  const summaryRows: [string, string | number][] = [
    ['Snapshot Generated At (UTC)', input.generatedAtIso],
    ['Event Day 1', input.eventDay1],
    ['Event Day 2', input.eventDay2],
    ['Total Registrations (all)', input.registrations.length],
    ['Active Registrations', activeRegs.length],
    ['Self Registrations (Web + Flutter)', activeRegs.filter((r) => String(r.source).startsWith('self_')).length],
    ['Volunteer Registrations (Web + Flutter)', activeRegs.filter((r) => String(r.source).startsWith('volunteer_')).length],
    ['Day 1 Checked In', day1Count],
    ['Day 2 Checked In', day2Count],
    ['Unresolved Duplicate Flags', unresolvedDupes.length],
    ['Sync Jobs Pending/Retry', input.syncJobs.filter((j) => j.status === 'pending' || j.status === 'retry').length],
    ['Sync Jobs Failed', input.syncJobs.filter((j) => j.status === 'failed').length],
  ];
  for (const [m, v] of summaryRows) sSum.addRow([sanitizeSpreadsheetCell(m), sanitizeSpreadsheetCell(v)]);
  styleHeader(sSum);

  // Sheet 7: Sync Logs
  const sSync = wb.addWorksheet('Sync Logs');
  sSync.columns = [
    { header: 'Job_UUID', key: 'id', width: 38 },
    { header: 'Entity Type', key: 'entity_type', width: 20 },
    { header: 'Operation', key: 'operation', width: 15 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Attempts', key: 'attempt_count', width: 10 },
    { header: 'Version Key', key: 'uploaded_version_key', width: 34 },
    { header: 'Last Error', key: 'last_error', width: 40 },
    { header: 'Completed At', key: 'completed_at', width: 24 },
    { header: 'Created At', key: 'created_at', width: 24 },
  ];
  for (const j of input.syncJobs.slice(0, 2000)) {
    sSync.addRow(safeRow(j, sSync.columns.map((c) => String(c.key))));
  }
  styleHeader(sSync);

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/** Generate single-sheet XLSX or formula-safe CSV for any of the 8 PRD exports. */
export async function buildExportBuffer(
  sheetName: string,
  headers: { key: string; label: string }[],
  rows: Record<string, unknown>[],
  format: 'xlsx' | 'csv',
): Promise<Buffer> {
  if (format === 'csv') {
    const lines = [
      headers.map((h) => csvEscape(h.label)).join(','),
      ...rows.map((r) => headers.map((h) => csvEscape(r[h.key])).join(',')),
    ];
    // UTF-8 BOM so Excel opens Gujarati CSV cleanly on Windows!
    return Buffer.from(`\uFEFF${lines.join('\r\n')}`, 'utf8');
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.columns = headers.map((h) => ({ header: h.label, key: h.key, width: 22 }));
  for (const r of rows) {
    ws.addRow(headers.map((h) => sanitizeSpreadsheetCell(r[h.key])));
  }
  styleHeader(ws);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
