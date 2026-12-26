import { Errors, AppError } from './errors.js';

export const MEAL_CODES = [
  'd1_breakfast',
  'd1_lunch',
  'd1_dinner',
  'd2_breakfast',
  'd2_lunch',
  'd2_dinner',
] as const;

export type MealCode = (typeof MEAL_CODES)[number];

export interface CanonicalMealType {
  code: MealCode;
  event_date: string;
  meal_slot: 'breakfast' | 'lunch' | 'dinner';
  name_en: string;
  name_gu: string;
  subtitle_en: string | null;
  subtitle_gu: string | null;
  sort_order: number;
  is_active: boolean;
}

export const MEAL_COPY = {
  headingGu: 'અમૃતપર્વ 2026 – ભોજન પાસ પસંદગી',
  headingEn: 'Amrutparv 2026 – Meal Pass Selection',
  instructionGu: 'આપને જે ભોજનના પાસ જોઈતા હોય તે પસંદ કરો અને કેટલા પાસ જોઈએ તેની સંખ્યા દાખલ કરો. રજિસ્ટ્રેશન ડેસ્ક પરથી પાસ મેળવી લેવા.',
  instructionEn: 'Select the meal passes you need and choose the quantity for each. Confirm and collect your passes at the registration desk.',
} as const;

export const CANONICAL_MEAL_TYPES: CanonicalMealType[] = [
  { code: 'd1_breakfast', event_date: '2026-12-26', meal_slot: 'breakfast', name_en: 'Morning Breakfast', name_gu: 'સવારનો નાસ્તો', subtitle_en: 'Up to 9:00 AM', subtitle_gu: 'સવારે ૯:૦૦ વાગ્યા સુધી', sort_order: 1, is_active: true },
  { code: 'd1_lunch', event_date: '2026-12-26', meal_slot: 'lunch', name_en: 'Lunch', name_gu: 'બપોરનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 2, is_active: true },
  { code: 'd1_dinner', event_date: '2026-12-26', meal_slot: 'dinner', name_en: 'Dinner', name_gu: 'રાત્રિનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 3, is_active: true },
  { code: 'd2_breakfast', event_date: '2026-12-27', meal_slot: 'breakfast', name_en: 'Morning Breakfast', name_gu: 'સવારનો નાસ્તો', subtitle_en: 'Up to 9:00 AM', subtitle_gu: 'સવારે ૯:૦૦ વાગ્યા સુધી', sort_order: 4, is_active: true },
  { code: 'd2_lunch', event_date: '2026-12-27', meal_slot: 'lunch', name_en: 'Lunch', name_gu: 'બપોરનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 5, is_active: true },
  { code: 'd2_dinner', event_date: '2026-12-27', meal_slot: 'dinner', name_en: 'Dinner', name_gu: 'રાત્રિનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 6, is_active: true },
];

export interface MealConfig {
  maxQtyPerMeal: number;
  selectionDeadline: string | null;
  allowSelectionEdits: boolean;
}

export const DEFAULT_MEAL_CONFIG: MealConfig = {
  maxQtyPerMeal: 10,
  selectionDeadline: null,
  allowSelectionEdits: true,
};

export function normalizeMealConfig(raw: unknown): MealConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const maxQty = Number(obj.maxQtyPerMeal);
  const deadline = typeof obj.selectionDeadline === 'string' && obj.selectionDeadline.trim()
    ? obj.selectionDeadline.trim()
    : null;
  return {
    maxQtyPerMeal: Number.isInteger(maxQty) && maxQty >= 1 && maxQty <= 100 ? maxQty : 10,
    selectionDeadline: deadline,
    allowSelectionEdits: obj.allowSelectionEdits !== false,
  };
}

export function isMealSelectionEditingAllowed(
  cfg: MealConfig,
  hasExistingSelections: boolean,
  isStaffAdmin: boolean,
  nowMs = Date.now(),
): { allowed: boolean; reason?: 'deadline_passed' | 'edits_locked' } {
  if (isStaffAdmin) return { allowed: true };
  if (cfg.selectionDeadline) {
    const dlMs = Date.parse(cfg.selectionDeadline);
    if (!Number.isNaN(dlMs) && nowMs > dlMs) {
      return { allowed: false, reason: 'deadline_passed' };
    }
  }
  if (hasExistingSelections && !cfg.allowSelectionEdits) {
    return { allowed: false, reason: 'edits_locked' };
  }
  return { allowed: true };
}

/**
 * Translates PostgreSQL RAISE EXCEPTION tokens from meal RPCs into clean bilingual AppErrors.
 */
export function mapMealRpcError(err: unknown): AppError {
  const msg = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
  if (msg.includes('SELECTION_DEADLINE_PASSED')) {
    return Errors.forbidden('Meal selection deadline has passed.');
  }
  if (msg.includes('SELECTION_EDITS_LOCKED')) {
    return Errors.forbidden('Meal selections are locked and cannot be edited.');
  }
  if (msg.includes('MEAL_ALREADY_ALLOCATED:')) {
    const code = msg.split('MEAL_ALREADY_ALLOCATED:')[1]?.split(/\s/)[0] ?? '';
    return Errors.conflict(
      'MEAL_ALREADY_ALLOCATED',
      `Cannot unselect ${code} because passes have already been allocated or issued.`,
      `${code} માટે પાસ ફાળવાઈ ગયા હોવાથી રદ કરી શકાય નહીં.`,
    );
  }
  if (msg.includes('INVALID_MEAL_CODE')) {
    return Errors.badRequest('INVALID_MEAL_CODE', 'One or more meal codes are invalid.', 'ભોજનની પસંદગી અમાન્ય છે.');
  }
  if (msg.includes('MEAL_NOT_SELECTED:')) {
    const code = msg.split('MEAL_NOT_SELECTED:')[1]?.split(/\s/)[0] ?? '';
    return Errors.badRequest(
      'MEAL_NOT_SELECTED',
      `Cannot allocate quantity for unselected meal: ${code}.`,
      `પસંદ ન કરેલા ભોજન (${code}) માટે સંખ્યા દાખલ કરી શકાય નહીં.`,
    );
  }
  if (msg.includes('QUANTITY_OUT_OF_RANGE:')) {
    const parts = msg.split('QUANTITY_OUT_OF_RANGE:')[1]?.split(/\s/)[0]?.split(':') ?? [];
    return Errors.badRequest(
      'QUANTITY_OUT_OF_RANGE',
      `Quantity for ${parts[0] ?? 'meal'} must be between 0 and ${parts[1] ?? 'max'}.`,
      `પાસની સંખ્યા 0 થી ${parts[1] ?? 'મર્યાદા'} વચ્ચે હોવી જોઈએ.`,
    );
  }
  if (msg.includes('INVALID_QUANTITY')) {
    return Errors.badRequest('INVALID_QUANTITY', 'Quantity must be a non-negative integer.');
  }
  if (msg.includes('BELOW_ISSUED_QTY:')) {
    const parts = msg.split('BELOW_ISSUED_QTY:')[1]?.split(/\s/)[0]?.split(':') ?? [];
    return Errors.conflict(
      'BELOW_ISSUED_QTY',
      `Cannot reduce ${parts[0] ?? 'meal'} below already issued quantity (${parts[1] ?? '0'}).`,
      `પહેલેથી આપેલા પાસ (${parts[1] ?? '0'}) કરતા ઓછી સંખ્યા કરી શકાય નહીં.`,
    );
  }
  if (msg.includes('OTHER_VOLUNTEER_ALLOCATION:')) {
    return Errors.forbidden("You cannot overwrite another volunteer's historical allocation. Contact an Admin.");
  }
  if (msg.includes('EDIT_REASON_REQUIRED:')) {
    return Errors.badRequest(
      'EDIT_REASON_REQUIRED',
      'A reason (min 3 characters) is required when changing an existing allocation.',
      'અગાઉની ફાળવણીમાં ફેરફાર કરવા માટે કારણ લખવું ફરજિયાત છે.',
    );
  }
  if (msg.includes('COUNTER_NOT_ASSIGNED')) {
    return Errors.forbidden('You are not assigned to this meal counter.');
  }
  if (msg.includes('INVALID_OR_INACTIVE_COUNTER')) {
    return Errors.badRequest('INVALID_COUNTER', 'Selected meal counter is invalid or inactive.');
  }
  if (msg.includes('NO_ALLOCATION_FOR_MEAL:')) {
    return Errors.badRequest(
      'NO_ALLOCATION',
      'No meal pass quantity has been allocated for this meal yet.',
      'આ ભોજન માટે હજુ પાસની ફાળવણી થયેલ નથી.',
    );
  }
  if (msg.includes('ALREADY_FULLY_ISSUED:')) {
    return Errors.conflict(
      'ALREADY_FULLY_ISSUED',
      'All allocated passes for this meal have already been issued.',
      'આ ભોજનના તમામ ફાળવેલ પાસ પહેલેથી આપી દેવાયા છે.',
    );
  }
  if (msg.includes('EXCEEDS_REMAINING:')) {
    const parts = msg.split('EXCEEDS_REMAINING:')[1]?.split(/\s/)[0]?.split(':') ?? [];
    return Errors.conflict(
      'EXCEEDS_REMAINING',
      `Cannot issue more than remaining allocated passes (${parts[1] ?? '0'}).`,
      `બાકી રહેલા પાસ (${parts[1] ?? '0'}) કરતાં વધુ પાસ આપી શકાય નહીં.`,
    );
  }
  if (msg.includes('INVALID_ISSUE_QTY')) {
    return Errors.badRequest('INVALID_ISSUE_QTY', 'Issue quantity must be a positive integer.');
  }
  if (msg.includes('FORBIDDEN_ROLE')) {
    return Errors.forbidden();
  }
  return Errors.badRequest('MEAL_OPERATION_FAILED', msg);
}

export interface MealSummaryRow {
  mealTypeId: string;
  code: string;
  eventDate: string;
  mealSlot: string;
  nameEn: string;
  nameGu: string;
  subtitleEn: string | null;
  subtitleGu: string | null;
  totalAttendeesSelecting: number;
  totalRequestedQty: number;
  totalAllocatedQty: number;
  totalIssuedQty: number;
  remainingAllocatedQty: number;
  registrationCount: number;
  issuancePercent: number;
}

export interface NormalizedMealItem {
  mealCode: MealCode;
  quantity: number;
}

/**
 * Normalizes attendee meal preference input from either:
 *  - new `mealSelections: [{ mealCode, quantity }]`
 *  - legacy `selectedMealCodes: string[]` (each treated as quantity = 1)
 * Validates every quantity is an integer within 0..maxQtyPerMeal.
 */
export function resolveRequestedMealItems(
  selectedMealCodes: readonly string[] | undefined,
  mealSelections: readonly { mealCode: string; quantity: number }[] | undefined,
  maxQtyPerMeal = 10,
): { items: NormalizedMealItem[]; selectedCodes: MealCode[]; quantities: Record<string, number> } {
  const cap = Math.max(1, Math.min(100, Number(maxQtyPerMeal) || 10));
  const map = new Map<MealCode, number>();

  if (mealSelections !== undefined) {
    for (const row of mealSelections) {
      const code = row.mealCode as MealCode;
      const qty = Number(row.quantity);
      if (!MEAL_CODES.includes(code)) {
        throw Errors.badRequest('INVALID_MEAL_CODE', `Invalid meal code: ${row.mealCode}`, 'ભોજનની પસંદગી અમાન્ય છે.');
      }
      if (!Number.isInteger(qty) || qty < 0 || qty > cap) {
        throw Errors.badRequest(
          'QUANTITY_OUT_OF_RANGE',
          `Quantity for ${code} must be between 0 and ${cap}.`,
          `પાસની સંખ્યા 0 થી ${cap} વચ્ચે હોવી જોઈએ.`,
        );
      }
      if (qty > 0) map.set(code, qty);
    }
  } else {
    for (const raw of selectedMealCodes ?? []) {
      const code = raw as MealCode;
      if (!MEAL_CODES.includes(code)) {
        throw Errors.badRequest('INVALID_MEAL_CODE', `Invalid meal code: ${raw}`, 'ભોજનની પસંદગી અમાન્ય છે.');
      }
      map.set(code, 1);
    }
  }

  const items = MEAL_CODES
    .filter((c) => (map.get(c) ?? 0) > 0)
    .map((c) => ({ mealCode: c, quantity: map.get(c)! }));
  const quantities: Record<string, number> = {};
  for (const it of items) quantities[it.mealCode] = it.quantity;

  return {
    items,
    selectedCodes: items.map((i) => i.mealCode),
    quantities,
  };
}

export function buildMealSummaryMatrix(input: {
  mealTypes: { id: string; code: string; event_date: string; meal_slot: string; name_en: string; name_gu: string; subtitle_en: string | null; subtitle_gu: string | null; sort_order: number }[];
  allowedRegIds: Set<string>;
  selections: { registration_id: string; meal_type_id: string; selected: boolean; requested_qty?: number | null }[];
  allocations: { registration_id: string; meal_type_id: string; allocated_qty: number }[];
  issuances: { registration_id: string; meal_type_id: string; issued_qty: number }[];
}): MealSummaryRow[] {
  const ordered = [...input.mealTypes].sort((a, b) => a.sort_order - b.sort_order);
  return ordered.map((mt) => {
    const selectingRegs = new Set<string>();
    const touchedRegs = new Set<string>();
    let requested = 0;
    let allocated = 0;
    let issued = 0;

    for (const s of input.selections) {
      if (s.meal_type_id === mt.id && s.selected && input.allowedRegIds.has(s.registration_id)) {
        selectingRegs.add(s.registration_id);
        touchedRegs.add(s.registration_id);
        requested += Number(s.requested_qty ?? 1);
      }
    }
    for (const a of input.allocations) {
      if (a.meal_type_id === mt.id && input.allowedRegIds.has(a.registration_id)) {
        allocated += Number(a.allocated_qty || 0);
        if (Number(a.allocated_qty || 0) > 0) touchedRegs.add(a.registration_id);
      }
    }
    for (const i of input.issuances) {
      if (i.meal_type_id === mt.id && input.allowedRegIds.has(i.registration_id)) {
        issued += Number(i.issued_qty || 0);
        touchedRegs.add(i.registration_id);
      }
    }
    const remaining = Math.max(0, allocated - issued);
    const pct = allocated > 0 ? Number(((issued / allocated) * 100).toFixed(1)) : 0;

    return {
      mealTypeId: mt.id,
      code: mt.code,
      eventDate: mt.event_date,
      mealSlot: mt.meal_slot,
      nameEn: mt.name_en,
      nameGu: mt.name_gu,
      subtitleEn: mt.subtitle_en,
      subtitleGu: mt.subtitle_gu,
      totalAttendeesSelecting: selectingRegs.size,
      totalRequestedQty: requested,
      totalAllocatedQty: allocated,
      totalIssuedQty: issued,
      remainingAllocatedQty: remaining,
      registrationCount: touchedRegs.size,
      issuancePercent: pct,
    };
  });
}

export function buildRegistrationMealStatus(input: {
  mealTypes: { id: string; code: string; event_date: string; meal_slot: string; name_en: string; name_gu: string; subtitle_en: string | null; subtitle_gu: string | null; sort_order: number }[];
  selections: { meal_type_id: string; selected: boolean; requested_qty?: number | null }[];
  allocations: { id?: string; meal_type_id: string; allocated_qty: number; allocated_by: string | null; allocated_at: string | null; counter_id: string | null; updated_at?: string | null }[];
  issuances: { meal_type_id: string; issued_qty: number }[];
  actorId?: string | null;
  actorRole?: string | null;
  profileNames?: Map<string, string>;
}) {
  const ordered = [...input.mealTypes].sort((a, b) => a.sort_order - b.sort_order);
  const selMap = new Map(input.selections.map((s) => [s.meal_type_id, s]));
  const allocMap = new Map(input.allocations.map((a) => [a.meal_type_id, a]));
  const issueMap = new Map<string, number>();
  for (const i of input.issuances) {
    issueMap.set(i.meal_type_id, (issueMap.get(i.meal_type_id) ?? 0) + Number(i.issued_qty || 0));
  }

  return ordered.map((mt) => {
    const selRow = selMap.get(mt.id);
    const selected = Boolean(selRow?.selected);
    const requestedQty = selected ? Math.max(1, Number(selRow?.requested_qty ?? 1)) : 0;
    const alloc = allocMap.get(mt.id);
    // Treat an allocation row as processed when it has a real volunteer/timestamp (even if qty = 0!)
    // or a positive qty; unallocated placeholder rows (null actor & timestamp, qty 0) fall back to requestedQty.
    const hasAllocation = Boolean(alloc && (alloc.allocated_by !== null || alloc.allocated_at !== null || Number(alloc.allocated_qty ?? 0) > 0));
    const allocatedQty = Number(alloc?.allocated_qty ?? 0);
    const issuedQty = issueMap.get(mt.id) ?? 0;
    const remainingQty = Math.max(0, allocatedQty - issuedQty);
    const allocatedBy = alloc?.allocated_by ?? null;
    const isAdmin = input.actorRole === 'admin' || input.actorRole === 'super_admin';
    // Once a meal_allocations row exists (even with allocated_qty = 0), keep the saved
    // allocatedQty instead of snapping back to the attendee's original requestedQty!
    const defaultQty = hasAllocation ? allocatedQty : (selected ? requestedQty : 0);

    return {
      mealTypeId: mt.id,
      code: mt.code,
      eventDate: mt.event_date,
      mealSlot: mt.meal_slot,
      nameEn: mt.name_en,
      nameGu: mt.name_gu,
      subtitleEn: mt.subtitle_en,
      subtitleGu: mt.subtitle_gu,
      selected,
      hasAllocation,
      requestedQty,
      defaultQty,
      allocatedQty,
      issuedQty,
      remainingQty,
      allocatedBy,
      allocatedByName: allocatedBy ? (input.profileNames?.get(allocatedBy) ?? null) : null,
      allocatedAt: alloc?.allocated_at ?? null,
      deskCounterId: alloc?.counter_id ?? null,
      canEditAllocation: true,
      requiresReasonToEdit: isAdmin && issuedQty > 0,
      lockedByOtherVolunteer: false,
    };
  });
}

/**
 * Pure mirror of PostgreSQL `auto_mark_day2_checkin_from_meals`:
 * returns true when at least one active meal on Day 2 (2026-12-27)
 * has a positive net issued quantity.
 */
export function shouldAutoCheckInDay2(
  meals: { eventDate: string; issuedQty: number }[],
  day2Date = '2026-12-27',
): boolean {
  return meals.some((m) => m.eventDate === day2Date && Number(m.issuedQty) > 0);
}
