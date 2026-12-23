import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { mergeAndScoreCandidates } from '../src/utils/duplicate.js';
import { parseCsvMatrix, matrixToObjects, isCsvUpload } from '../src/utils/csv.js';
import { resolveCustomExportColumns, buildSchoolWiseSummary } from '../src/utils/exports.js';
import { parseSettingValue } from '../src/validators/schemas.js';
import { auditEnvironmentConfig } from '../scripts/check-env.js';
import { createApp } from '../src/app.js';

describe('Priority 1 — Secondary duplicate detection & deduplication', () => {
  it('flags duplicate person with DIFFERENT mobile number via school+year+fuzzy name', () => {
    const scored = mergeAndScoreCandidates(
      { fullName: 'Rameshbhai Patel', mobileE164: '+919999999999', schoolId: 'sch-1', lastStudyYear: 2005, yearOfBirth: 1989 },
      [
        [], // phone match returned nothing
        [
          {
            id: 'reg-diff-phone',
            kind: 'event_registration',
            registrationId: 'AM26-000010',
            fullName: 'Rameshbhai Patel',
            mobileE164: '+918888888888',
            schoolId: 'sch-1',
            lastStudyYear: 2005,
            yearOfBirth: 1989,
          },
        ],
      ],
    );
    expect(scored).toHaveLength(1);
    expect(scored[0].signals.samePhone).toBe(false);
    expect(scored[0].signals.exactName).toBe(true);
    expect(scored[0].score).toBe(85); // 45 name + 15 school + 15 year + 10 birth year
    expect(scored[0].status).toBe('possible_match');
  });

  it('deduplicates same candidate appearing in both phone and school+year queries', () => {
    const cand = {
      id: 'reg-same',
      kind: 'event_registration' as const,
      registrationId: 'AM26-000001',
      fullName: 'Anita Patel',
      mobileE164: '+919876543210',
      schoolId: 'sch-1',
      lastStudyYear: 2012,
      yearOfBirth: 1996,
    };
    const scored = mergeAndScoreCandidates(
      { fullName: 'Anita Patel', mobileE164: '+919876543210', schoolId: 'sch-1', lastStudyYear: 2012, yearOfBirth: 1996 },
      [[cand], [cand]],
    );
    expect(scored).toHaveLength(1);
    expect(scored[0].score).toBe(100);
  });
});

describe('Priority 1 — OpenAPI 3.1 parity & cwd-independent Swagger', () => {
  it('includes PATCH /admin/settings/{key} and GET /admin/imports/{id}/errors.xlsx', () => {
    const specPath = path.resolve(process.cwd(), '../docs/API/openapi.json');
    const spec = JSON.parse(fs.readFileSync(specPath, 'utf8')) as { paths: Record<string, Record<string, unknown>> };
    expect(spec.paths['/admin/settings/{key}']?.patch).toBeDefined();
    expect(spec.paths['/admin/imports/{id}/errors.xlsx']?.get).toBeDefined();
    const totalOps = Object.values(spec.paths).reduce((acc, p) => acc + Object.keys(p).length, 0);
    expect(totalOps).toBe(46);
  });

  it('serves Swagger UI /api/docs/ cleanly', async () => {
    const app = createApp();
    const res = await request(app).get('/api/docs/').redirects(1);
    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger');
  });
});

describe('Priority 1 — Strict Settings validation', () => {
  it('accepts valid event_config and id_card_layout (photo disabled)', () => {
    const ev = parseSettingValue('event_config', {
      eventNameEn: 'Amrut Mahotsav 2026',
      eventNameGu: 'અમૃત મહોત્સવ ૨૦૨૬',
      legacyPeriod: '1952–2026',
      day1Date: '2026-12-26',
      day2Date: '2026-12-27',
      timezone: 'Asia/Kolkata',
      registrationPrefix: 'AM26',
      selfRegistrationOpen: true,
      otpEnabled: false,
      volunteerEditEnabled: false,
    });
    expect(ev).toBeTruthy();
    expect(() => parseSettingValue('id_card_layout', {
      preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148, orientation: 'portrait', marginMm: 0, showPhoto: true,
    })).toThrow();
    expect(() => parseSettingValue('master_excel_latest', { hacked: true })).toThrow();
  });
});

describe('Priority 2 — RFC-4180 CSV parser (Gujarati + BOM + quotes)', () => {
  it('parses UTF-8 BOM, quoted commas, escaped quotes, and Gujarati cells', () => {
    const csv = '\uFEFFFull Name,Full Number,School\r\n"પટેલ, રમેશ ""R""",+919876543210,"શ્રી રામ સર્વ વિદ્યાલય"\r\n\r\n';
    const matrix = parseCsvMatrix(csv);
    const { headers, rows } = matrixToObjects(matrix);
    expect(headers).toEqual(['Full Name', 'Full Number', 'School']);
    expect(rows).toHaveLength(1);
    expect(rows[0]['Full Name']).toBe('પટેલ, રમેશ "R"');
    expect(rows[0].School).toBe('શ્રી રામ સર્વ વિદ્યાલય');
    expect(isCsvUpload('alumni.CSV')).toBe(true);
    expect(isCsvUpload('alumni.xlsx')).toBe(false);
  });
});

describe('Priority 2 — Custom export allowlist & school-wise D1/D2 summary', () => {
  it('honors selected columns and strips forbidden internal keys', () => {
    const cols = resolveCustomExportColumns(['registration_id', 'full_name', 'token_hash', 'token_encrypted']);
    expect(cols.map((c) => c.key)).toEqual(['registration_id', 'full_name']);
  });

  it('computes school-wise registrations, Day 1, Day 2, and Both Days excluding deactivated', () => {
    const summary = buildSchoolWiseSummary(
      [
        { id: 'r1', school: 'SRSV', status: 'confirmed' },
        { id: 'r2', school: 'SRSV', status: 'confirmed' },
        { id: 'r3', school: 'SRSV', status: 'deactivated' },
        { id: 'r4', school: 'SJKV', status: 'confirmed' },
      ],
      [
        { registration_id: 'r1', event_date: '2026-12-26', status: 'checked_in' },
        { registration_id: 'r1', event_date: '2026-12-27', status: 'checked_in' },
        { registration_id: 'r2', event_date: '2026-12-26', status: 'checked_in' },
        { registration_id: 'r4', event_date: '2026-12-27', status: 'checked_in' },
      ],
      '2026-12-26',
      '2026-12-27',
    );
    expect(summary).toEqual([
      { school: 'SRSV', registrations: 2, day1Attended: 2, day2Attended: 1, bothDays: 1 },
      { school: 'SJKV', registrations: 1, day1Attended: 0, day2Attended: 1, bothDays: 0 },
    ]);
  });
});

describe('Priority 3 — Read-only env checker exposes ZERO secrets', () => {
  it('returns only status labels, never raw values', () => {
    const rows = auditEnvironmentConfig(path.resolve(process.cwd(), '..'));
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const r of rows) {
      expect(['SET', 'MISSING', 'PLACEHOLDER', 'OPTIONAL_OFF']).toContain(r.status);
    }
  });
});
