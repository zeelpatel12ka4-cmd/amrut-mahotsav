import { describe, it, expect } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { normalizePhone, maskPhone } from '../src/utils/phone.js';
import { normalizeNameForMatch, bigramSimilarity } from '../src/utils/normalize.js';
import { scoreDuplicateCandidate, deriveOverallDuplicateStatus, shouldPromptDuplicateConfirmation } from '../src/utils/duplicate.js';
import {
  generateOpaqueQrToken,
  hashQrToken,
  encryptQrToken,
  decryptQrToken,
  signCapabilityToken,
  verifyCapabilityToken,
  extractOpaqueTokenFromScan,
} from '../src/utils/qr-crypto.js';
import { sanitizeSpreadsheetCell, csvEscape } from '../src/utils/formula-safe.js';
import { RegistrationInputSchema } from '../src/validators/schemas.js';
import { CANONICAL_MEAL_TYPES, buildRegistrationMealStatus, resolveRequestedMealItems } from '../src/utils/meals.js';
import { buildMasterWorkbookBuffer } from '../src/integrations/excel/master-workbook.js';
import { createApp } from '../src/app.js';

describe('Phone normalization (IN + NRI)', () => {
  it('normalizes 10-digit Indian number to E.164', () => {
    const r = normalizePhone('98765 43210');
    expect(r.e164).toBe('+919876543210');
    expect(r.countryCode).toBe('+91');
  });
  it('preserves international NRI numbers', () => {
    const r = normalizePhone('+1 (408) 555-0199');
    expect(r.e164).toBe('+14085550199');
    expect(r.isValid).toBe(true);
  });
  it('masks mobile safely', () => {
    expect(maskPhone('+919876543210')).toContain('3210');
    expect(maskPhone('+919876543210')).not.toContain('9876543210');
  });
});

describe('Unicode Gujarati normalization & duplicate scorer', () => {
  it('preserves Gujarati characters while collapsing spaces', () => {
    expect(normalizeNameForMatch('  શ્રી   રામ   સર્વ વિદ્યાલય ')).toBe('શ્રી રામ સર્વ વિદ્યાલય');
    expect(bigramSimilarity('Patel Rajesh', 'Patel Ragesh')).toBeGreaterThan(0.6);
  });

  it('flags shared family phone as possible_match (NEVER auto-blocks)', () => {
    const s = scoreDuplicateCandidate(
      { fullName: 'Ramesh Patel', mobileE164: '+919876543210', schoolId: 's1', lastStudyYear: 2010, yearOfBirth: 1994 },
      { id: 'c1', kind: 'event_registration', registrationId: 'AM26-000001', fullName: 'Anita Patel', mobileE164: '+919876543210', schoolId: 's2', lastStudyYear: 2015, yearOfBirth: 1999 },
    );
    expect(s).not.toBeNull();
    expect(s?.status).toBe('possible_match');
    expect(deriveOverallDuplicateStatus([s!])).toBe('possible_match');
  });

  it('flags identical phone + name + school + year as needs_review', () => {
    const s = scoreDuplicateCandidate(
      { fullName: 'Ramesh Patel', mobileE164: '+919876543210', schoolId: 's1', lastStudyYear: 2010, yearOfBirth: 1994 },
      { id: 'c1', kind: 'event_registration', registrationId: 'AM26-000001', fullName: 'Ramesh Patel', mobileE164: '+919876543210', schoolId: 's1', lastStudyYear: 2010, yearOfBirth: 1994 },
    );
    expect(s?.score).toBe(100);
    expect(s?.status).toBe('needs_review');
  });

  it('prompts confirmation whenever ANY active registration shares the mobile (e.g. Gujarati vs English name, blank year, or Other school)', () => {
    const s = scoreDuplicateCandidate(
      { fullName: 'રમેશભાઈ', mobileE164: '+919876543210', schoolId: 's1', lastStudyYear: null, yearOfBirth: null },
      { id: 'c1', kind: 'event_registration', registrationId: 'AM26-000006', fullName: 'Ramesh', mobileE164: '+919876543210', schoolId: 's1', lastStudyYear: null, yearOfBirth: null },
    );
    expect(s?.status).toBe('possible_match');
    expect(shouldPromptDuplicateConfirmation(s ? [s] : [], 1, false)).toBe(true);
    // Explicitly confirmed family member sharing the mobile proceeds cleanly
    expect(shouldPromptDuplicateConfirmation(s ? [s] : [], 1, true)).toBe(false);
    // No matching phone and no needs_review match proceeds cleanly
    expect(shouldPromptDuplicateConfirmation([], 0, false)).toBe(false);
  });
});

describe('Opaque QR & student capability token security (TR-FR-010, TR-FR-027)', () => {
  it('generates opaque tokens containing zero PII and round-trips AES-256-GCM', () => {
    const t = generateOpaqueQrToken();
    expect(t.length).toBeGreaterThanOrEqual(32);
    expect(hashQrToken(t)).toHaveLength(64);
    expect(decryptQrToken(encryptQrToken(t))).toBe(t);
    expect(extractOpaqueTokenFromScan(`https://amrut.org/v/${t}`)).toBe(t);
  });

  it('validates ownership token strictly against matching registration UUID', () => {
    const cap = signCapabilityToken('uuid-123');
    expect(verifyCapabilityToken(cap, 'uuid-123')).toBe(true);
    expect(verifyCapabilityToken(cap, 'uuid-other')).toBe(false);
    expect(verifyCapabilityToken(`${cap}tamper`, 'uuid-123')).toBe(false);
    expect(verifyCapabilityToken(undefined, 'uuid-123')).toBe(false);
  });
});

describe('Validation schema blocks photo & internal admin spoofing', () => {
  it('rejects photo or role/status spoofing via strict schema', () => {
    const bad = RegistrationInputSchema.safeParse({
      fullName: 'Zeel',
      mobile: '9876543210',
      schoolOtherText: 'SRSV',
      currentAddress: 'Jotana, Mehsana',
      photo: 'data:image/png;base64,abc',
      status: 'confirmed',
    });
    expect(bad.success).toBe(false);
  });
});

describe('ExcelJS 7-sheet master workbook & formula-injection guard', () => {
  it('sanitizes dangerous spreadsheet formulas', () => {
    expect(sanitizeSpreadsheetCell('=HYPERLINK("http://evil")')).toBe(`'=HYPERLINK("http://evil")`);
    expect(csvEscape('+SUM(A1:A2)')).toBe(`'+SUM(A1:A2)`);
  });

  it('builds exact 7 required worksheets with idempotent UUID rows', async () => {
    const buf = await buildMasterWorkbookBuffer({
      eventDay1: '2026-12-26',
      eventDay2: '2026-12-27',
      generatedAtIso: '2026-12-23T10:00:00Z',
      registrations: [
        { id: 'reg-1', registration_id: 'AM26-000001', full_name: 'શ્રી પટેલ', mobile_e164: '+919876543210', school_id: 'sch-1', last_study_year: 2005, source: 'self_web', status: 'confirmed', created_at: '2026-12-23T10:00:00Z' },
      ],
      attendance: [
        { id: 'att-1', registration_id: 'reg-1', event_date: '2026-12-26', check_in_time: '2026-12-26T04:30:00Z', status: 'checked_in', scan_method: 'qr_flutter' },
      ],
      duplicates: [],
      syncJobs: [],
      schoolsById: new Map([['sch-1', { nameEn: 'Shree Ram Sarva Vidyalaya', nameGu: 'શ્રી રામ સર્વ વિદ્યાલય' }]]),
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Registrations',
      'Day 1 Attendance',
      'Day 2 Attendance',
      'New Registrations',
      'Duplicate Review',
      'Summary',
      'Sync Logs',
    ]);
    expect(wb.getWorksheet('Day 1 Attendance')!.rowCount).toBe(2);
    expect(wb.getWorksheet('Day 2 Attendance')!.rowCount).toBe(1);
  });
});

describe('Express 5 REST API contract', () => {
  const app = createApp();
  it('returns structured health envelope', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.meta.requestId).toMatch(/^req_/);
  });
  it('blocks unauthenticated access to admin dashboard', async () => {
    const res = await request(app).get('/api/v1/admin/dashboard');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });
  it('rejects malformed registration payload with Gujarati error message', async () => {
    const res = await request(app).post('/api/v1/registrations').send({ fullName: 'A' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.messageGu).toBeTruthy();
  });
});

describe('Attendee requested meal pass quantities', () => {
  it('normalizes mealSelections quantities and supports legacy selectedMealCodes fallback', () => {
    const res = resolveRequestedMealItems(undefined, [
      { mealCode: 'd1_breakfast', quantity: 3 },
      { mealCode: 'd2_dinner', quantity: 0 },
      { mealCode: 'd2_lunch', quantity: 2 },
    ], 10);
    expect(res.selectedCodes).toEqual(['d1_breakfast', 'd2_lunch']);
    expect(res.quantities).toEqual({ d1_breakfast: 3, d2_lunch: 2 });

    const legacy = resolveRequestedMealItems(['d1_lunch', 'd2_dinner'], undefined, 10);
    expect(legacy.quantities).toEqual({ d1_lunch: 1, d2_dinner: 1 });

    expect(() =>
      resolveRequestedMealItems(undefined, [{ mealCode: 'd1_lunch', quantity: 11 }], 10),
    ).toThrow(/between 0 and 10/);
  });

  it('pre-fills volunteer defaultQty from attendee requestedQty until allocated', () => {
    const mts = CANONICAL_MEAL_TYPES.map((m, i) => ({ ...m, id: `mt-${i}` }));
    const status = buildRegistrationMealStatus({
      mealTypes: mts,
      selections: [
        { meal_type_id: 'mt-0', selected: true, requested_qty: 4 },
        { meal_type_id: 'mt-1', selected: true, requested_qty: 2 },
      ],
      allocations: [
        { meal_type_id: 'mt-1', allocated_qty: 3, allocated_by: 'vol-1', allocated_at: '2026-12-26T04:00:00Z', counter_id: null },
      ],
      issuances: [],
      actorRole: 'volunteer',
    });
    expect(status[0].requestedQty).toBe(4);
    expect(status[0].defaultQty).toBe(4);
    expect(status[0].hasAllocation).toBe(false);
    expect(status[1].requestedQty).toBe(2);
    expect(status[1].defaultQty).toBe(3); // already allocated overrides requested
    expect(status[1].hasAllocation).toBe(true);
    expect(status[2].requestedQty).toBe(0);
    expect(status[2].defaultQty).toBe(0);

    // Explicitly reduced/zeroed allocation (requested 6 -> confirmed 0) MUST stay 0, never snap back to 6!
    const zeroed = buildRegistrationMealStatus({
      mealTypes: mts,
      selections: [{ meal_type_id: 'mt-0', selected: true, requested_qty: 6 }],
      allocations: [{ meal_type_id: 'mt-0', allocated_qty: 0, allocated_by: 'vol-1', allocated_at: '2026-12-26T05:00:00Z', counter_id: null }],
      issuances: [],
      actorRole: 'admin',
    });
    expect(zeroed[0].hasAllocation).toBe(true);
    expect(zeroed[0].requestedQty).toBe(6);
    expect(zeroed[0].defaultQty).toBe(0);
  });
});
