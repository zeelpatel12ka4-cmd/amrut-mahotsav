/**
 * Same-origin API client: relies strictly on HttpOnly session cookies proxied via Next.js rewrites.
 * Zero JWTs stored in sessionStorage or localStorage!
 */
export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') || '/api/v1';

export class ApiError extends Error {
  code: string;
  messageGu?: string;
  status: number;
  details?: unknown;

  constructor(status: number, code: string, message: string, messageGu?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.messageGu = messageGu;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    ...((options.headers as Record<string, string>) ?? {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const err = json.error ?? {};
    throw new ApiError(res.status, err.code ?? 'REQUEST_FAILED', err.message ?? `HTTP ${res.status}`, err.messageGu, err.details);
  }
  return json.data as T;
}

export interface PublicSchool {
  id: string;
  code: string;
  name_gu: string;
  name_en: string;
}

export interface MealType {
  id?: string;
  code: string;
  event_date: string;
  meal_slot: 'breakfast' | 'lunch' | 'dinner';
  name_en: string;
  name_gu: string;
  subtitle_en: string | null;
  subtitle_gu: string | null;
  sort_order: number;
}

export interface MealConfig {
  maxQtyPerMeal: number;
  selectionDeadline: string | null;
  allowSelectionEdits: boolean;
}

export interface MealCopy {
  headingGu: string;
  headingEn: string;
  instructionGu: string;
  instructionEn: string;
}

export interface MealStatusRow {
  mealTypeId: string;
  code: string;
  eventDate: string;
  mealSlot: string;
  nameEn: string;
  nameGu: string;
  subtitleEn: string | null;
  subtitleGu: string | null;
  selected: boolean;
  hasAllocation?: boolean;
  requestedQty?: number;
  defaultQty?: number;
  allocatedQty: number;
  issuedQty: number;
  remainingQty: number;
  allocatedBy: string | null;
  allocatedByName: string | null;
  allocatedAt: string | null;
  deskCounterId: string | null;
  canEditAllocation: boolean;
  requiresReasonToEdit: boolean;
  lockedByOtherVolunteer: boolean;
}

export interface MealCounter {
  id: string;
  code: string;
  name: string;
  location: string | null;
  status: 'active' | 'inactive';
  meal_type_id: string;
  assignedToMe?: boolean;
  meal_types?: MealType | null;
  volunteers?: { profileId: string; fullName: string; email: string; role: string }[];
}

export const DEFAULT_MEAL_COPY: MealCopy = {
  headingGu: 'અમૃતપર્વ 2026 – ભોજન પાસ પસંદગી',
  headingEn: 'Amrutparv 2026 – Meal Pass Selection',
  instructionGu: 'આપને જે ભોજનના પાસ જોઈતા હોય તે પસંદ કરો. પસંદ કરેલા ભોજનના જરૂરી પાસ સંબંધિત કાઉન્ટર પરથી મેળવી લેવા.',
  instructionEn: 'Select the meal passes you need. Collect the required passes for selected meals from the respective counters.',
};

export const FALLBACK_MEAL_TYPES: MealType[] = [
  { code: 'd1_breakfast', event_date: '2026-12-26', meal_slot: 'breakfast', name_en: 'Morning Breakfast', name_gu: 'સવારનો નાસ્તો', subtitle_en: 'Up to 9:00 AM', subtitle_gu: 'સવારે ૯:૦૦ વાગ્યા સુધી', sort_order: 1 },
  { code: 'd1_lunch', event_date: '2026-12-26', meal_slot: 'lunch', name_en: 'Lunch', name_gu: 'બપોરનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 2 },
  { code: 'd1_dinner', event_date: '2026-12-26', meal_slot: 'dinner', name_en: 'Dinner', name_gu: 'રાત્રિનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 3 },
  { code: 'd2_breakfast', event_date: '2026-12-27', meal_slot: 'breakfast', name_en: 'Morning Breakfast', name_gu: 'સવારનો નાસ્તો', subtitle_en: 'Up to 9:00 AM', subtitle_gu: 'સવારે ૯:૦૦ વાગ્યા સુધી', sort_order: 4 },
  { code: 'd2_lunch', event_date: '2026-12-27', meal_slot: 'lunch', name_en: 'Lunch', name_gu: 'બપોરનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 5 },
  { code: 'd2_dinner', event_date: '2026-12-27', meal_slot: 'dinner', name_en: 'Dinner', name_gu: 'રાત્રિનું ભોજન', subtitle_en: null, subtitle_gu: null, sort_order: 6 },
];

export interface PublicConfig {
  eventNameEn: string;
  eventNameGu: string;
  legacyPeriod: string;
  day1Date: string;
  day2Date: string;
  selfRegistrationOpen: boolean;
  selfCheckInByMobileEnabled?: boolean;
  otpEnabled: boolean;
  schools: PublicSchool[];
  mealTypes?: MealType[];
  mealConfig?: MealConfig;
  mealCopy?: MealCopy;
}
