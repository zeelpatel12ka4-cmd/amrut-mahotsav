import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { MEAL_CODES } from '../utils/meals.js';

extendZodWithOpenApi(z);

export const REGISTRATION_SOURCES = [
  'self_web',
  'self_flutter',
  'volunteer_web',
  'volunteer_flutter',
  'admin_manual',
  'bulk_import',
] as const;

export const EXPORT_TYPES = [
  'all_registrations',
  'new_registrations',
  'day1_attendance',
  'day2_attendance',
  'not_attended',
  'school_wise',
  'duplicate_review',
  'custom',
] as const;

export const MealCodeSchema = z.enum(MEAL_CODES);

export const MealCodeListSchema = z
  .array(MealCodeSchema)
  .max(MEAL_CODES.length)
  .refine((arr) => new Set(arr).size === arr.length, {
    message: 'Duplicate meal codes are not allowed',
  });

export const MealSelectionItemSchema = z
  .object({
    mealCode: MealCodeSchema,
    quantity: z.coerce.number().int().min(0).max(100),
  })
  .strict();

export const MealSelectionItemListSchema = z
  .array(MealSelectionItemSchema)
  .max(MEAL_CODES.length)
  .refine((arr) => new Set(arr.map((i) => i.mealCode)).size === arr.length, {
    message: 'Duplicate meal codes are not allowed',
  });

export const RegistrationInputSchema = z
  .object({
    fullName: z.string().trim().min(1, 'First name is required').max(150),
    mobile: z.string().trim().min(6, 'Valid mobile number is required').max(25),
    schoolId: z.string().uuid().optional().nullable(),
    schoolOtherText: z.string().trim().max(150).optional().nullable(),
    lastStudyYear: z
      .union([z.coerce.number().int().min(1930, 'Enter a valid 4-digit year (1930–2026)').max(2026), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v === '' || v === undefined ? null : v)),
    currentAddress: z.string().trim().min(2, 'Current address is required').max(500),
    occupation: z
      .union([z.string().trim().max(150), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v === '' || v === undefined ? null : v)),
    selectedMealCodes: MealCodeListSchema.optional().default([]),
    mealSelections: MealSelectionItemListSchema.optional(),

    // Retained optional legacy fields for backward API compatibility (hidden in new registration UI)
    village: z
      .union([z.string().trim().max(120), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v === '' || v === undefined ? null : v)),
    whatsappSameAsMobile: z.boolean().optional(),
    whatsapp: z.string().trim().max(25).optional().nullable(),
    birthPlace: z.string().trim().max(120).optional().nullable(),
    currentCity: z.string().trim().max(120).optional().nullable(),
    yearOfBirth: z.coerce.number().int().min(1900).max(2026).optional().nullable(),
    qualification: z.string().trim().max(120).optional().nullable(),
    email: z.string().trim().email('Invalid email format').max(180).optional().or(z.literal('')).nullable(),
    additionalNote: z.string().trim().max(1000).optional().nullable(),

    // Client channel hint (server still validates against authenticated role!)
    channel: z.enum(['web', 'flutter']).optional().default('web'),
    matchedAlumniId: z.string().uuid().optional().nullable(),
    confirmDistinctFromDuplicate: z.boolean().optional().default(false),
  })
  .strict() // Rejects unauthorized internal fields (source, status, role), quantities, or photo uploads!
  .refine((d) => Boolean(d.schoolId || (d.schoolOtherText && d.schoolOtherText.length >= 2)), {
    message: 'School / institute selection or Other value is required',
    path: ['schoolId'],
  });

export const RegistrationUpdateSchema = z
  .object({
    fullName: z.string().trim().min(1).max(150).optional(),
    mobile: z.string().trim().min(6).max(25).optional(),
    schoolId: z.string().uuid().nullable().optional(),
    schoolOtherText: z.string().trim().max(150).nullable().optional(),
    lastStudyYear: z
      .union([z.coerce.number().int().min(1930).max(2026), z.literal(''), z.null()])
      .optional()
      .transform((v) => (v === '' ? null : v)),
    village: z.string().trim().min(2).max(120).nullable().optional(),
    whatsapp: z.string().trim().max(25).nullable().optional(),
    birthPlace: z.string().trim().max(120).nullable().optional(),
    currentCity: z.string().trim().max(120).nullable().optional(),
    currentAddress: z.string().trim().max(500).nullable().optional(),
    yearOfBirth: z.coerce.number().int().min(1900).max(2026).nullable().optional(),
    qualification: z.string().trim().max(120).nullable().optional(),
    occupation: z.string().trim().max(150).nullable().optional(),
    email: z.string().trim().email().max(180).optional().or(z.literal('')).nullable(),
    additionalNote: z.string().trim().max(1000).nullable().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const DeactivateSchema = z.object({
  reason: z.string().trim().min(5, 'Deactivation reason (min 5 chars) is required').max(500),
});

export const QrRegenerateSchema = z.object({
  reason: z.string().trim().min(5, 'Reason is required').max(300),
});

export const ReferenceLookupSchema = z.object({
  mobile: z.string().trim().min(6).max(25),
  fullName: z.string().trim().max(150).optional(),
});

export const CheckInResolveSchema = z.object({
  qrToken: z.string().trim().min(10).max(512).optional(),
  registrationId: z.string().trim().min(4).max(32).optional(),
}).refine((d) => Boolean(d.qrToken || d.registrationId), {
  message: 'Provide either qrToken or registrationId',
});

export const CheckInCreateSchema = z.object({
  registrationUuid: z.string().uuid(),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  counterId: z.string().uuid().optional().nullable(),
  method: z.enum(['qr_flutter', 'qr_web', 'manual_flutter', 'manual_web']),
});

export const AttendanceCorrectionSchema = z.object({
  action: z.enum(['reverse', 'move_date']),
  newDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  reason: z.string().trim().min(5, 'Mandatory correction reason required').max(500),
});

export const OfflineReconcileSchema = z.object({
  entries: z.array(
    z.object({
      registrationId: z.string().trim().min(4).max(32),
      eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      offlineSheetRef: z.string().trim().min(2).max(80),
      counterId: z.string().uuid().optional().nullable(),
    }),
  ).min(1).max(500),
});

export const DuplicateDecisionSchema = z.object({
  decision: z.enum(['confirmed_same_person', 'different_person_shared_contact', 'resolved']),
  note: z.string().trim().min(3, 'Decision note required').max(500),
});

export const ExportRequestSchema = z.object({
  exportType: z.enum(EXPORT_TYPES),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
  schoolId: z.string().uuid().optional(),
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  columns: z.array(z.string()).optional(),
});

export const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(200),
});

export const RefreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const VolunteerCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(100),
  role: z.enum(['volunteer', 'admin']).default('volunteer'),
  assignedCounterId: z.string().uuid().optional().nullable(),
  permissions: z.record(z.string(), z.boolean()).optional().default({}),
});

export const VolunteerUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  role: z.enum(['volunteer', 'admin']).optional(),
  status: z.enum(['active', 'suspended']).optional(),
  assignedCounterId: z.string().uuid().nullable().optional(),
  permissions: z.record(z.string(), z.boolean()).optional(),
  newPassword: z.string().min(8).max(100).optional(),
});

export const CounterSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().max(150).optional().nullable(),
  status: z.enum(['active', 'inactive']).default('active'),
});

export const SchoolSchema = z.object({
  code: z.string().trim().min(2).max(30),
  nameGu: z.string().trim().min(2).max(160),
  nameEn: z.string().trim().min(2).max(160),
  aliases: z.array(z.string().trim().min(1)).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(100),
});

export const BulkPdfSchema = z.object({
  registrationUuids: z.array(z.string().uuid()).min(1).max(100).optional(),
  schoolId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const EventConfigSettingSchema = z.object({
  eventNameEn: z.string().trim().min(2).max(120),
  eventNameGu: z.string().trim().min(2).max(120),
  legacyPeriod: z.string().trim().min(4).max(30),
  day1Date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  day2Date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezone: z.string().trim().default('Asia/Kolkata'),
  registrationPrefix: z.string().trim().regex(/^[A-Z0-9]{2,10}$/),
  selfRegistrationOpen: z.boolean(),
  selfCheckInByMobileEnabled: z.boolean().optional().default(true),
  otpEnabled: z.boolean(),
  volunteerEditEnabled: z.boolean(),
}).strict();

export const QuickCheckInLookupSchema = z.object({
  mobile: z.string().trim().min(6, 'Enter a valid mobile number').max(25),
});

export const QuickCheckInConfirmSchema = z.object({
  kind: z.enum(['registered', 'preregistered']),
  id: z.string().uuid(),
  mode: z.enum(['pass_only', 'check_in']).optional().default('pass_only'),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  overrideSchoolId: z.string().uuid().optional().nullable(),
  overrideYear: z.coerce.number().int().min(1930).max(2026).optional().nullable(),
  selectedMealCodes: MealCodeListSchema.optional(),
  mealSelections: MealSelectionItemListSchema.optional(),
  mealSelectionsSubmitted: z.boolean().optional().default(false),
}).strict();

export const MealSelectionsUpdateSchema = z.object({
  selectedMealCodes: MealCodeListSchema.optional(),
  mealSelections: MealSelectionItemListSchema.optional(),
  source: z.enum(['web', 'flutter', 'admin']).optional().default('web'),
}).strict().refine((d) => Boolean(d.mealSelections !== undefined || d.selectedMealCodes !== undefined), {
  message: 'Provide mealSelections or selectedMealCodes',
});

export const MealAllocationsSchema = z.object({
  registrationUuid: z.string().uuid(),
  allocations: z
    .array(
      z.object({
        mealCode: MealCodeSchema,
        quantity: z.number().int().min(0).max(100),
      }).strict(),
    )
    .min(1)
    .max(MEAL_CODES.length)
    .refine((items) => new Set(items.map((i) => i.mealCode)).size === items.length, {
      message: 'Duplicate meal codes in allocation payload are not allowed',
    }),
  deskCounterId: z.string().uuid().optional().nullable(),
  reason: z.string().trim().max(300).optional().nullable(),
}).strict();

export const MealIssuanceSchema = z.object({
  registrationUuid: z.string().uuid(),
  mealCounterId: z.string().uuid(),
  issueQty: z.number().int().min(1).max(100),
  note: z.string().trim().max(300).optional().nullable(),
}).strict();

export const CheckInAndMealsSchema = z.object({
  registrationUuid: z.string().uuid().optional(),
  kind: z.enum(['registered', 'preregistered']).optional().default('registered'),
  id: z.string().uuid().optional(),
  allocations: z
    .array(
      z.object({
        mealCode: MealCodeSchema,
        quantity: z.coerce.number().int().min(0).max(100),
      }).strict(),
    )
    .max(MEAL_CODES.length)
    .refine((items) => new Set(items.map((i) => i.mealCode)).size === items.length, {
      message: 'Duplicate meal codes in payload are not allowed',
    }),
  method: z.enum(['qr_web', 'qr_flutter', 'manual_web', 'manual_flutter', 'volunteer_mobile_checkin']).optional().default('qr_web'),
  reason: z.string().trim().max(300).optional().nullable(),
}).strict().refine((d) => Boolean(d.registrationUuid || d.id), {
  message: 'Provide registrationUuid or id',
});

export const MealCounterSchema = z.object({
  code: z.string().trim().min(2).max(24),
  mealTypeId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().max(150).optional().nullable(),
  status: z.enum(['active', 'inactive']).default('active'),
}).strict();

export const MealCounterUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  location: z.string().trim().max(150).optional().nullable(),
  status: z.enum(['active', 'inactive']).optional(),
}).strict();

export const MealCounterAssignmentsSchema = z.object({
  volunteerIds: z.array(z.string().uuid()).max(100),
}).strict();

export const MealConfigSettingSchema = z.object({
  maxQtyPerMeal: z.coerce.number().int().min(1).max(100),
  selectionDeadline: z
    .union([z.string().datetime({ offset: true }), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === '' || v === undefined ? null : v)),
  allowSelectionEdits: z.boolean(),
}).strict();

export const MealExportRequestSchema = z.object({
  reportType: z.enum(['summary', 'selections', 'allocations', 'issuances', 'counters', 'volunteers']),
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mealCode: MealCodeSchema.optional(),
  schoolId: z.string().uuid().optional(),
  village: z.string().trim().max(120).optional(),
  counterId: z.string().uuid().optional(),
  volunteerId: z.string().uuid().optional(),
}).strict();

export const IdCardLayoutSettingSchema = z.object({
  preset: z.enum(['A6_4UP_A4', 'CR80_8UP_A4']),
  widthMm: z.coerce.number().min(50).max(210),
  heightMm: z.coerce.number().min(40).max(297),
  orientation: z.enum(['portrait', 'landscape']),
  marginMm: z.coerce.number().min(0).max(20).default(0),
  showPhoto: z.literal(false).default(false),
}).strict();

export const ALLOWED_SETTING_KEYS = ['event_config', 'id_card_layout', 'meal_config'] as const;

export function parseSettingValue(key: string, value: unknown) {
  if (key === 'event_config') return EventConfigSettingSchema.parse(value);
  if (key === 'id_card_layout') return IdCardLayoutSettingSchema.parse(value);
  if (key === 'meal_config') return MealConfigSettingSchema.parse(value);
  throw new Error(`Unsupported or read-only setting key: ${key}`);
}
