import { describe, it, expect } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { scoreDuplicateCandidate, mergeAndScoreCandidates } from '../src/utils/duplicate.js';
import { buildIdCardDocumentHtml } from '../src/integrations/pdf/id-card-template.js';
import { buildMasterWorkbookBuffer, buildExportBuffer } from '../src/integrations/excel/master-workbook.js';
import { buildSchoolWiseSummary, resolveCustomExportColumns } from '../src/utils/exports.js';
import { resolveEventDate } from '../src/utils/dates.js';
import { renderQrSvg, generateOpaqueQrToken, hashQrToken, decryptQrToken, encryptQrToken, buildQrVerificationUrl } from '../src/utils/qr-crypto.js';
import { RegistrationInputSchema, CheckInCreateSchema, AttendanceCorrectionSchema, DeactivateSchema } from '../src/validators/schemas.js';

describe('Regression — Existing Registration, Alumni Lookup & Historical NULL Compatibility', () => {
  it('accepts historical-style payload with First Name + null passing year without breaking duplicate scoring', () => {
    const parsed = RegistrationInputSchema.safeParse({
      fullName: 'Ramesh',
      mobile: '9876543210',
      schoolId: '11111111-1111-4111-8111-111111111111',
      lastStudyYear: null,
      currentAddress: 'Jotana, Mehsana',
    });
    expect(parsed.success).toBe(true);

    // Duplicate scorer safely handles null lastStudyYear + First Name vs legacy Full Name
    const scored = scoreDuplicateCandidate(
      { fullName: 'Ramesh', mobileE164: '+919876543210', schoolId: '11111111-1111-4111-8111-111111111111', lastStudyYear: null, yearOfBirth: null },
      { id: 'alum-1', kind: 'alumni_master', fullName: 'Rameshbhai Patel', mobileE164: '+919876543210', schoolId: '11111111-1111-4111-8111-111111111111', lastStudyYear: 1998, yearOfBirth: 1982 },
    );
    expect(scored).not.toBeNull();
    expect(scored?.signals.samePhone).toBe(true);
    expect(scored?.signals.sameSchool).toBe(true);
    expect(scored?.signals.studyYearDiff).toBeNull();
    expect(scored?.status).toBe('possible_match'); // Never auto-blocks family members!
  });

  it('merges alumni + existing registrations without losing either identity on shared phone', () => {
    const scored = mergeAndScoreCandidates(
      { fullName: 'Anita', mobileE164: '+919876543210', schoolId: 'sch-2', lastStudyYear: 2005, yearOfBirth: null },
      [
        [{ id: 'reg-1', kind: 'event_registration', registrationId: 'AM26-000001', fullName: 'Rameshbhai Patel', mobileE164: '+919876543210', schoolId: 'sch-1', lastStudyYear: 1998, yearOfBirth: null }],
        [{ id: 'alum-2', kind: 'alumni_master', fullName: 'Anitaben Patel', mobileE164: '+919876543210', schoolId: 'sch-2', lastStudyYear: 2005, yearOfBirth: null }],
      ],
    );
    expect(scored).toHaveLength(2);
    expect(scored.some((s) => s.registrationId === 'AM26-000001')).toBe(true);
    expect(scored.some((s) => s.candidateId === 'alum-2')).toBe(true);
  });
});

describe('Regression — Registration ID, Opaque QR & Photo-Free Gujarati ID Card PDF Template', () => {
  it('generates opaque QR SVG with ZERO PII and renders legacy + null-year cards cleanly', async () => {
    const token = generateOpaqueQrToken();
    const url = buildQrVerificationUrl(token);
    expect(url).toContain('/v/');
    expect(url).not.toContain('Ramesh');
    expect(url).not.toContain('9876543210');
    expect(hashQrToken(token)).toHaveLength(64);
    expect(decryptQrToken(encryptQrToken(token))).toBe(token);

    const qrSvg = await renderQrSvg(url);
    expect(qrSvg).toContain('<svg');

    const html = buildIdCardDocumentHtml(
      [
        {
          registrationId: 'AM26-000001',
          fullName: 'રમેશભાઈ પટેલ',
          schoolNameGu: 'શ્રી રામ સર્વ વિદ્યાલય',
          schoolNameEn: 'Shree Ram Sarva Vidyalaya',
          lastStudyYear: 1998,
          qrSvg,
          eventDay1: '2026-12-26',
          eventDay2: '2026-12-27',
          mobileVerified: false,
        },
        {
          registrationId: 'AM26-000007',
          fullName: 'Anitaben',
          schoolNameGu: 'શ્રી જાનકી કન્યા વિદ્યાલય',
          schoolNameEn: 'Shree Janki Kanya Vidyalaya',
          lastStudyYear: null,
          qrSvg,
          eventDay1: '2026-12-26',
          eventDay2: '2026-12-27',
          mobileVerified: false,
        },
      ],
      { preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148 },
      '',
      true,
    );
    expect(html).toContain('AM26-000001');
    expect(html).toContain('AM26-000007');
    expect(html).toContain('—'); // null year displays cleanly as em-dash
    expect(html).toContain('No Photo Required');
    expect(html).not.toContain('<img');
  });
});

describe('Regression — Attendance, Two-Day Dates & RBAC Route Guards', () => {
  const app = createApp();

  it('resolves Day 1 and Day 2 dates accurately and validates check-in methods', () => {
    expect(resolveEventDate('2026-12-26', '2026-12-27', '2026-12-26')).toBe('2026-12-26');
    expect(resolveEventDate('2026-12-26', '2026-12-27', '2026-12-27')).toBe('2026-12-27');
    expect(CheckInCreateSchema.safeParse({ registrationUuid: '11111111-1111-4111-8111-111111111111', method: 'qr_web' }).success).toBe(true);
    expect(CheckInCreateSchema.safeParse({ registrationUuid: '11111111-1111-4111-8111-111111111111', method: 'manual_flutter' }).success).toBe(true);
    expect(AttendanceCorrectionSchema.safeParse({ action: 'reverse', reason: 'no' }).success).toBe(false);
    expect(DeactivateSchema.safeParse({ reason: 'bad' }).success).toBe(false);
  });

  it('keeps every privileged Admin / Super Admin / Volunteer endpoint blocked when unauthenticated (401)', async () => {
    const protectedGets = [
      '/api/v1/auth/me',
      '/api/v1/registrations/search',
      '/api/v1/admin/dashboard',
      '/api/v1/admin/reports',
      '/api/v1/admin/alumni',
      '/api/v1/admin/duplicates',
      '/api/v1/admin/check-ins',
      '/api/v1/admin/volunteers',
      '/api/v1/admin/counters',
      '/api/v1/admin/schools',
      '/api/v1/admin/settings',
      '/api/v1/admin/sync/jobs',
      '/api/v1/admin/audit',
      '/api/v1/meals/counters',
      '/api/v1/meals/issuances/history',
      '/api/v1/admin/meals/summary',
      '/api/v1/admin/meals/registrations',
      '/api/v1/admin/meals/reports',
    ];
    for (const url of protectedGets) {
      const res = await request(app).get(url);
      expect(res.status, `GET ${url}`).toBe(401);
    }

    const protectedPosts = [
      '/api/v1/check-ins/resolve',
      '/api/v1/check-ins',
      '/api/v1/admin/exports',
      '/api/v1/admin/offline-reconcile',
      '/api/v1/admin/volunteers',
      '/api/v1/admin/id-cards/bulk-pdf',
      '/api/v1/meals/allocations',
      '/api/v1/meals/issuances',
      '/api/v1/admin/meal-counters',
      '/api/v1/admin/meals/export',
    ];
    for (const url of protectedPosts) {
      const res = await request(app).post(url).send({});
      expect(res.status, `POST ${url}`).toBe(401);
    }
  });
});

describe('Regression — Existing 7-Sheet Master Workbook & Exports with Legacy + Null Year Rows', () => {
  it('builds 7-sheet workbook cleanly mixing existing full-year rows and new null-year rows with village', async () => {
    const buf = await buildMasterWorkbookBuffer({
      eventDay1: '2026-12-26',
      eventDay2: '2026-12-27',
      generatedAtIso: '2026-12-24T05:00:00Z',
      registrations: [
        { id: 'r1', registration_id: 'AM26-000001', full_name: 'Rameshbhai Patel', mobile_e164: '+919876543210', school_id: 's1', last_study_year: 1998, current_city: 'Jotana', source: 'alumni_preregistered', status: 'confirmed', created_at: '2026-12-23T11:00:00Z' },
        { id: 'r2', registration_id: 'AM26-000007', full_name: 'Anitaben', mobile_e164: '+919876543211', school_id: 's1', last_study_year: null, village: 'Mehsana', current_city: 'Mehsana', source: 'self_web', status: 'confirmed', created_at: '2026-12-24T04:00:00Z' },
      ],
      attendance: [
        { id: 'a1', registration_id: 'r1', event_date: '2026-12-26', check_in_time: '2026-12-26T04:00:00Z', status: 'checked_in', scan_method: 'qr_flutter' },
      ],
      duplicates: [],
      syncJobs: [],
      schoolsById: new Map([['s1', { nameEn: 'Shree Ram Sarva Vidyalaya', nameGu: 'શ્રી રામ સર્વ વિદ્યાલય' }]]),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets).toHaveLength(7);
    expect(wb.getWorksheet('Registrations')!.rowCount).toBe(3);
    expect(wb.getWorksheet('Day 1 Attendance')!.rowCount).toBe(2);
    expect(wb.getWorksheet('Registrations')!.getRow(3).getCell(8).value).toBe(''); // null year renders blank safely
  });

  it('produces UTF-8 BOM Gujarati CSV safely and preserves school-wise summary', async () => {
    const summary = buildSchoolWiseSummary(
      [{ id: 'r1', school: 'SRSV', status: 'confirmed' }, { id: 'r2', school: 'SRSV', status: 'confirmed' }],
      [{ registration_id: 'r1', event_date: '2026-12-26', status: 'checked_in' }],
      '2026-12-26',
      '2026-12-27',
    );
    expect(summary[0]).toEqual({ school: 'SRSV', registrations: 2, day1Attended: 1, day2Attended: 0, bothDays: 0 });
    const cols = resolveCustomExportColumns(['registration_id', 'full_name', 'current_city', 'last_study_year']);
    expect(cols.map((c) => c.key)).toEqual(['registration_id', 'full_name', 'current_city', 'last_study_year']);
    const csvBuf = await buildExportBuffer('export', cols, [{ registration_id: 'AM26-000007', full_name: 'રમેશ', current_city: 'જોટાણા', last_study_year: null }], 'csv');
    expect(csvBuf.toString('utf8').startsWith('\uFEFF')).toBe(true);
    expect(csvBuf.toString('utf8')).toContain('જોટાણા');
  });
});
