/**
 * Formula-injection sanitizer for CSV/XLSX cell exports (TRD §10 / §10.1).
 * Any untrusted string beginning with =, +, -, @, tab, or CR is prefixed with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const s = String(value);
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function csvEscape(value: unknown): string {
  const safe = String(sanitizeSpreadsheetCell(value) ?? '');
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
