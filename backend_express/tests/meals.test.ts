import { describe, it, expect } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { normalizePhone, isValidRegistrationPhone } from '../src/utils/phone.js';
import {
  CANONICAL_MEAL_TYPES,
  buildMealSummaryMatrix,
  buildRegistrationMealStatus,
  isMealSelectionEditingAllowed,
  mapMealRpcError,
  normalizeMealConfig,
  shouldAutoCheckInDay2,
} from '../src/utils/meals.js';
import {
  MealAllocationsSchema,
  MealConfigSettingSchema,
  MealIssuanceSchema,
  QuickCheckInConfirmSchema,
  RegistrationInputSchema,
  parseSettingValue,
} from '../src/validators/schemas.js';
import { buildExportBuffer } from '../src/integrations/excel/master-workbook.js';
import { createApp } from '../src/app.js';

describe('Simplified Registration Form validation (Parts 2, 3, 5)', () => {
  it('accepts valid fields with mandatory currentAddress, optional blank year, occupation & zero meals', () => {
    const parsed = RegistrationInputSchema.safeParse({
      fullName: '  Ramesh  ',
      mobile: '9876543210',
      schoolOtherText: 'Shree Ram Sarva Vidyalaya',
      lastStudyYear: '',
      currentAddress: '  12, Sardar Patel Society, Jotana  ',
      occupation: '',
      selectedMealCodes: [],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.fullName).toBe('Ramesh');
      expect(parsed.data.lastStudyYear).toBeNull();
      expect(parsed.data.currentAddress).toBe('12, Sardar Patel Society, Jotana');
      expect(parsed.data.occupation).toBeNull();
      expect(parsed.data.selectedMealCodes).toEqual([]);
    }
  });

  it('accepts Gujarati first name, Gujarati address, occupation, and all 6 meal options', () => {
    const parsed = RegistrationInputSchema.safeParse({
      fullName: 'રમેશભાઈ',
      mobile: '+91 98765 43210',
      schoolOtherText: 'શ્રી રામ સર્વ વિદ્યાલય',
      currentAddress: 'જોટાણા, મહેસાણા, ગુજરાત',
      occupation: 'શિક્ષક',
      selectedMealCodes: ['d1_breakfast', 'd1_lunch', 'd1_dinner', 'd2_breakfast', 'd2_lunch', 'd2_dinner'],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.occupation).toBe('શિક્ષક');
    }
  });

  it('rejects missing currentAddress, missing school, duplicate meal codes, or quantity tampering', () => {
    expect(RegistrationInputSchema.safeParse({
      fullName: 'Ramesh',
      mobile: '9876543210',
      schoolOtherText: 'SRSV',
    }).success).toBe(false);

    expect(RegistrationInputSchema.safeParse({
      fullName: 'Ramesh',
      mobile: '9876543210',
      currentAddress: 'Jotana, Mehsana',
    }).success).toBe(false);

    expect(RegistrationInputSchema.safeParse({
      fullName: 'Ramesh',
      mobile: '9876543210',
      schoolOtherText: 'SRSV',
      currentAddress: 'Jotana, Mehsana',
      selectedMealCodes: ['d1_lunch', 'd1_lunch'],
    }).success).toBe(false);

    // Attendee CANNOT inject pass quantities in registration payload!
    expect(RegistrationInputSchema.safeParse({
      fullName: 'Ramesh',
      mobile: '9876543210',
      schoolOtherText: 'SRSV',
      currentAddress: 'Jotana, Mehsana',
      mealQuantities: { d1_lunch: 5 },
    }).success).toBe(false);
  });

  it('strictly validates Indian mobile numbers while preserving valid NRI numbers', () => {
    expect(isValidRegistrationPhone(normalizePhone('9876543210'))).toBe(true);
    expect(isValidRegistrationPhone(normalizePhone('+91 9123456789'))).toBe(true);
    // Invalid Indian 10-digit number starting with 1 (previously slipped through fallback!)
    expect(isValidRegistrationPhone(normalizePhone('1234567890'))).toBe(false);
    expect(isValidRegistrationPhone(normalizePhone('5555555555'))).toBe(false);
    // Valid NRI international number
    expect(isValidRegistrationPhone(normalizePhone('+1 415 555 2671'))).toBe(true);
    expect(isValidRegistrationPhone(normalizePhone('+44 7911 123456'))).toBe(true);
  });
});

describe('Pre-registration, Volunteer Allocation & Issuance schemas (Parts 4, 6, 7)', () => {
  it('defaults QuickCheckInConfirmSchema mode to pass_only and rejects duplicate meal codes', () => {
    const ok = QuickCheckInConfirmSchema.safeParse({
      kind: 'preregistered',
      id: '11111111-1111-4111-8111-111111111111',
      selectedMealCodes: ['d1_breakfast', 'd2_dinner'],
      mealSelectionsSubmitted: true,
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.mode).toBe('pass_only');

    expect(QuickCheckInConfirmSchema.safeParse({
      kind: 'preregistered',
      id: '11111111-1111-4111-8111-111111111111',
      selectedMealCodes: ['d1_breakfast', 'd1_breakfast'],
    }).success).toBe(false);
  });

  it('validates non-negative integer allocation quantities without requiring desk counter', () => {
    expect(MealAllocationsSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      allocations: [
        { mealCode: 'd1_breakfast', quantity: 0 },
        { mealCode: 'd1_lunch', quantity: 3 },
      ],
    }).success).toBe(true);

    expect(MealAllocationsSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      allocations: [{ mealCode: 'd1_lunch', quantity: -1 }],
    }).success).toBe(false);

    expect(MealAllocationsSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      allocations: [{ mealCode: 'd1_lunch', quantity: 1.5 }],
    }).success).toBe(false);

    expect(MealAllocationsSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      allocations: [
        { mealCode: 'd1_lunch', quantity: 2 },
        { mealCode: 'd1_lunch', quantity: 4 },
      ],
    }).success).toBe(false);
  });

  it('requires positive integer & mandatory mealCounterId for pass issuance', () => {
    expect(MealIssuanceSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      mealCounterId: '22222222-2222-4222-8222-222222222222',
      issueQty: 2,
    }).success).toBe(true);

    expect(MealIssuanceSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      mealCounterId: '22222222-2222-4222-8222-222222222222',
      issueQty: 0,
    }).success).toBe(false);

    expect(MealIssuanceSchema.safeParse({
      registrationUuid: '11111111-1111-4111-8111-111111111111',
      issueQty: 1,
    }).success).toBe(false);
  });

  it('validates meal_config settings via parseSettingValue', () => {
    const cfg = parseSettingValue('meal_config', {
      maxQtyPerMeal: 8,
      selectionDeadline: '2026-12-25T18:00:00Z',
      allowSelectionEdits: false,
    });
    expect(cfg).toEqual({
      maxQtyPerMeal: 8,
      selectionDeadline: '2026-12-25T18:00:00Z',
      allowSelectionEdits: false,
    });
    expect(MealConfigSettingSchema.safeParse({ maxQtyPerMeal: 0, allowSelectionEdits: true }).success).toBe(false);
  });
});

describe('Meal deadline, edit lock, ownership & RPC error mapping', () => {
  it('enforces selection deadline and allowSelectionEdits for students only', () => {
    const past = normalizeMealConfig({ maxQtyPerMeal: 10, selectionDeadline: '2026-12-01T00:00:00Z', allowSelectionEdits: true });
    expect(isMealSelectionEditingAllowed(past, false, false, Date.parse('2026-12-24T00:00:00Z'))).toEqual({
      allowed: false,
      reason: 'deadline_passed',
    });
    expect(isMealSelectionEditingAllowed(past, true, true, Date.parse('2026-12-24T00:00:00Z'))).toEqual({
      allowed: true,
    });

    const locked = normalizeMealConfig({ maxQtyPerMeal: 10, selectionDeadline: null, allowSelectionEdits: false });
    expect(isMealSelectionEditingAllowed(locked, false, false).allowed).toBe(true);
    expect(isMealSelectionEditingAllowed(locked, true, false)).toEqual({ allowed: false, reason: 'edits_locked' });
  });

  it('allows any volunteer to edit all 6 meals with defaultQty 1 for selected and 0 for unselected', () => {
    const mealTypes = CANONICAL_MEAL_TYPES.map((m, idx) => ({ ...m, id: `mt-${idx}` }));
    const selections = [
      { meal_type_id: 'mt-0', selected: true },
      { meal_type_id: 'mt-1', selected: true },
      { meal_type_id: 'mt-2', selected: false },
    ];
    const allocations = [
      { meal_type_id: 'mt-0', allocated_qty: 3, allocated_by: 'vol-A', allocated_at: '2026-12-26T03:00:00Z', counter_id: null },
      { meal_type_id: 'mt-1', allocated_qty: 0, allocated_by: null, allocated_at: null, counter_id: null },
    ];
    const issuances = [{ meal_type_id: 'mt-0', issued_qty: 3 }];

    const asVolB = buildRegistrationMealStatus({ mealTypes, selections, allocations, issuances, actorId: 'vol-B', actorRole: 'volunteer' });
    expect(asVolB[0].defaultQty).toBe(3); // already allocated
    expect(asVolB[0].canEditAllocation).toBe(true);
    expect(asVolB[0].lockedByOtherVolunteer).toBe(false);
    expect(asVolB[1].defaultQty).toBe(1); // selected, not yet allocated -> defaults to 1!
    expect(asVolB[1].canEditAllocation).toBe(true);
    expect(asVolB[2].defaultQty).toBe(0); // not selected -> defaults to 0 AND STILL editable!
    expect(asVolB[2].canEditAllocation).toBe(true);

    const asAdmin = buildRegistrationMealStatus({ mealTypes, selections, allocations, issuances, actorId: 'adm-1', actorRole: 'admin' });
    expect(asAdmin[0].requiresReasonToEdit).toBe(true);
    expect(asAdmin[2].canEditAllocation).toBe(true);
  });

  it('maps PostgreSQL RPC exceptions cleanly', () => {
    expect(mapMealRpcError(new Error('MEAL_NOT_SELECTED:d1_dinner')).code).toBe('MEAL_NOT_SELECTED');
    expect(mapMealRpcError(new Error('OTHER_VOLUNTEER_ALLOCATION:d1_lunch')).statusCode).toBe(403);
    expect(mapMealRpcError(new Error('EXCEEDS_REMAINING:d1_breakfast:1')).code).toBe('EXCEEDS_REMAINING');
    expect(mapMealRpcError(new Error('COUNTER_NOT_ASSIGNED')).statusCode).toBe(403);
    expect(mapMealRpcError(new Error('BELOW_ISSUED_QTY:d1_breakfast:2')).statusCode).toBe(409);
  });

  it('computes accurate 6-meal summary matrix & exports XLSX cleanly', async () => {
    const mealTypes = CANONICAL_MEAL_TYPES.map((m, idx) => ({ ...m, id: `mt-${idx}` }));
    const summary = buildMealSummaryMatrix({
      mealTypes,
      allowedRegIds: new Set(['r1', 'r2']),
      selections: [
        { registration_id: 'r1', meal_type_id: 'mt-0', selected: true },
        { registration_id: 'r2', meal_type_id: 'mt-0', selected: true },
        { registration_id: 'r3', meal_type_id: 'mt-0', selected: true }, // filtered out
      ],
      allocations: [
        { registration_id: 'r1', meal_type_id: 'mt-0', allocated_qty: 3 },
        { registration_id: 'r2', meal_type_id: 'mt-0', allocated_qty: 2 },
      ],
      issuances: [
        { registration_id: 'r1', meal_type_id: 'mt-0', issued_qty: 2 },
      ],
    });
    expect(summary).toHaveLength(6);
    expect(summary[0].totalAttendeesSelecting).toBe(2);
    expect(summary[0].totalAllocatedQty).toBe(5);
    expect(summary[0].totalIssuedQty).toBe(2);
    expect(summary[0].remainingAllocatedQty).toBe(3);
    expect(summary[0].issuancePercent).toBe(40);

    const buf = await buildExportBuffer(
      'meals_summary',
      [{ key: 'code', label: 'Meal' }, { key: 'totalIssuedQty', label: 'Issued' }],
      summary as unknown as Record<string, unknown>[],
      'xlsx',
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets[0].rowCount).toBe(7); // header + 6 meals
  });

  it('auto-marks Day 2 (27 Dec) checked in when ANY 27 Dec meal has issuedQty > 0', () => {
    expect(shouldAutoCheckInDay2([
      { eventDate: '2026-12-26', issuedQty: 2 },
      { eventDate: '2026-12-27', issuedQty: 0 },
    ])).toBe(false);
    expect(shouldAutoCheckInDay2([
      { eventDate: '2026-12-27', issuedQty: 1 },
    ])).toBe(true);
    expect(shouldAutoCheckInDay2([
      { eventDate: '2026-12-27', issuedQty: 0 },
      { eventDate: '2026-12-27', issuedQty: 0 },
      { eventDate: '2026-12-27', issuedQty: 3 },
    ])).toBe(true);
    expect(shouldAutoCheckInDay2([])).toBe(false);
  });
});

describe('Meal API RBAC & public endpoints', () => {
  const app = createApp();
  it('returns public 6-meal catalog with Gujarati heading', async () => {
    const res = await request(app).get('/api/v1/meals/types');
    expect(res.status).toBe(200);
    expect(res.body.data.mealTypes).toHaveLength(6);
    expect(res.body.data.copy.headingGu).toBe('અમૃતપર્વ 2026 – ભોજન પાસ પસંદગી');
  });

  it('blocks unauthenticated volunteer/admin meal routes with 401', async () => {
    expect((await request(app).post('/api/v1/meals/allocations').send({})).status).toBe(401);
    expect((await request(app).post('/api/v1/meals/issuances').send({})).status).toBe(401);
    expect((await request(app).get('/api/v1/meals/counters')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/meals/summary')).status).toBe(401);
    expect((await request(app).post('/api/v1/admin/meals/export').send({ reportType: 'summary' })).status).toBe(401);
  });
});
