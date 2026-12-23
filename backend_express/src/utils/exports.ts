export interface ExportColumnDef {
  key: string;
  label: string;
}

/**
 * Strict allowlist of exportable columns for `custom` export (prevents leaking internal hashes/tokens).
 */
export const ALLOWED_CUSTOM_EXPORT_COLUMNS: ExportColumnDef[] = [
  { key: 'registration_id', label: 'Registration ID' },
  { key: 'full_name', label: 'Full Name' },
  { key: 'mobile_e164', label: 'Mobile' },
  { key: 'mobile_verified', label: 'Mobile Verified' },
  { key: 'whatsapp_e164', label: 'WhatsApp' },
  { key: 'school', label: 'School / Institute' },
  { key: 'last_study_year', label: 'Last Study Year' },
  { key: 'birth_place', label: 'Birth / Native Place' },
  { key: 'current_city', label: 'Current Village / City' },
  { key: 'current_address', label: 'Current Address' },
  { key: 'year_of_birth', label: 'Year of Birth' },
  { key: 'qualification', label: 'Highest Qualification' },
  { key: 'occupation', label: 'Occupation' },
  { key: 'email', label: 'Email' },
  { key: 'source', label: 'Source' },
  { key: 'status', label: 'Status' },
  { key: 'duplicate_review_status', label: 'Duplicate Review Status' },
  { key: 'created_at', label: 'Created At' },
  { key: 'additional_note', label: 'Additional Note' },
];

const ALLOWLIST_MAP = new Map(ALLOWED_CUSTOM_EXPORT_COLUMNS.map((c) => [c.key, c]));

export function resolveCustomExportColumns(requested?: string[]): ExportColumnDef[] {
  if (!requested || requested.length === 0) {
    return ALLOWED_CUSTOM_EXPORT_COLUMNS.filter((c) =>
      ['registration_id', 'full_name', 'mobile_e164', 'school', 'last_study_year', 'current_city', 'source', 'status', 'created_at'].includes(c.key),
    );
  }
  const picked: ExportColumnDef[] = [];
  const seen = new Set<string>();
  for (const rawKey of requested) {
    const def = ALLOWLIST_MAP.get(rawKey);
    if (def && !seen.has(def.key)) {
      seen.add(def.key);
      picked.push(def);
    }
  }
  return picked.length > 0 ? picked : resolveCustomExportColumns(undefined);
}

export interface SchoolSummaryInput {
  id: string;
  school: string;
  status?: string;
}

export interface AttendanceSummaryInput {
  registration_id: string;
  event_date: string;
  status: string;
}

export function buildSchoolWiseSummary(
  regs: SchoolSummaryInput[],
  attendance: AttendanceSummaryInput[],
  day1Date: string,
  day2Date: string,
): { school: string; registrations: number; day1Attended: number; day2Attended: number; bothDays: number }[] {
  const d1 = new Set(attendance.filter((a) => a.event_date === day1Date && a.status === 'checked_in').map((a) => a.registration_id));
  const d2 = new Set(attendance.filter((a) => a.event_date === day2Date && a.status === 'checked_in').map((a) => a.registration_id));
  const map = new Map<string, { school: string; registrations: number; day1Attended: number; day2Attended: number; bothDays: number }>();

  for (const r of regs) {
    if (r.status === 'deactivated') continue;
    const key = r.school || 'Other';
    const cur = map.get(key) ?? { school: key, registrations: 0, day1Attended: 0, day2Attended: 0, bothDays: 0 };
    cur.registrations++;
    const in1 = d1.has(r.id);
    const in2 = d2.has(r.id);
    if (in1) cur.day1Attended++;
    if (in2) cur.day2Attended++;
    if (in1 && in2) cur.bothDays++;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.registrations - a.registrations);
}
