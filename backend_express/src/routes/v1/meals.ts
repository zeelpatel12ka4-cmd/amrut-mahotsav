import { Router } from 'express';
import { env } from '../../config/env.js';
import { getSupabaseAdmin } from '../../config/supabase.js';
import {
  optionalAuth,
  rateLimit,
  requireAuth,
  requireRole,
  validateBody,
} from '../../middleware/index.js';
import { sendSuccess } from '../../utils/response.js';
import { Errors } from '../../utils/errors.js';
import {
  buildQrVerificationUrl,
  decryptQrToken,
  encryptQrToken,
  generateOpaqueQrToken,
  hashIp,
  hashQrToken,
  signCapabilityToken,
  verifyCapabilityToken,
} from '../../utils/qr-crypto.js';
import {
  CANONICAL_MEAL_TYPES,
  DEFAULT_MEAL_CONFIG,
  MEAL_COPY,
  buildMealSummaryMatrix,
  buildRegistrationMealStatus,
  isMealSelectionEditingAllowed,
  mapMealRpcError,
  normalizeMealConfig,
  resolveRequestedMealItems,
  type MealConfig,
} from '../../utils/meals.js';
import { buildExportBuffer } from '../../integrations/excel/master-workbook.js';
import { fetchAllRows } from '../../utils/paginate.js';
import { getRegistrationByIdOrCode } from '../../services/registration.service.js';
import {
  CheckInAndMealsSchema,
  MealAllocationsSchema,
  MealCounterAssignmentsSchema,
  MealCounterSchema,
  MealCounterUpdateSchema,
  MealExportRequestSchema,
  MealIssuanceSchema,
  MealSelectionsUpdateSchema,
} from '../../validators/schemas.js';

export interface DbMealType {
  id: string;
  code: string;
  event_date: string;
  meal_slot: string;
  name_en: string;
  name_gu: string;
  subtitle_en: string | null;
  subtitle_gu: string | null;
  sort_order: number;
  is_active: boolean;
}

const MEAL_CATALOG_TTL_MS = 60_000;
let mealCatalogCache: { value: { mealTypes: DbMealType[]; mealConfig: MealConfig }; expiresAt: number } | null = null;
let mealCatalogInFlight: Promise<{ mealTypes: DbMealType[]; mealConfig: MealConfig }> | null = null;

export function invalidateMealCatalogCache(): void {
  mealCatalogCache = null;
}

export async function loadMealCatalogAndConfig(): Promise<{ mealTypes: DbMealType[]; mealConfig: MealConfig }> {
  const now = Date.now();
  if (mealCatalogCache && mealCatalogCache.expiresAt > now) {
    return mealCatalogCache.value;
  }
  if (mealCatalogInFlight) return mealCatalogInFlight;

  mealCatalogInFlight = (async () => {
    const admin = getSupabaseAdmin();
    const [{ data: typesData, error: tErr }, { data: cfgRow, error: cErr }] = await Promise.all([
      admin.from('meal_types').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
      admin.from('system_settings').select('value').eq('key', 'meal_config').maybeSingle(),
    ]);
    if (tErr || cErr) {
      if (mealCatalogCache) return mealCatalogCache.value;
    }
    const mealTypes = (typesData ?? []) as DbMealType[];
    const mealConfig = cfgRow?.value ? normalizeMealConfig(cfgRow.value) : DEFAULT_MEAL_CONFIG;
    const value = { mealTypes, mealConfig };
    if (!tErr && !cErr) {
      mealCatalogCache = { value, expiresAt: Date.now() + MEAL_CATALOG_TTL_MS };
    }
    return value;
  })().finally(() => {
    mealCatalogInFlight = null;
  });

  return mealCatalogInFlight;
}

export async function loadRegistrationMeals(
  regUuid: string,
  actorId?: string | null,
  actorRole?: string | null,
) {
  const admin = getSupabaseAdmin();
  const [{ mealTypes, mealConfig }, selRes, allocRes, issueRes] = await Promise.all([
    loadMealCatalogAndConfig(),
    admin.from('meal_selections').select('meal_type_id, selected, requested_qty').eq('registration_id', regUuid),
    admin.from('meal_allocations').select('id, meal_type_id, allocated_qty, allocated_by, allocated_at, counter_id, updated_at').eq('registration_id', regUuid),
    admin.from('meal_issuances').select('meal_type_id, issued_qty').eq('registration_id', regUuid),
  ]);

  const allocByIds = [...new Set((allocRes.data ?? []).map((a) => a.allocated_by).filter(Boolean).map(String))];
  const profileNames = new Map<string, string>();
  if (allocByIds.length > 0) {
    const { data: profs } = await admin.from('profiles').select('id, full_name').in('id', allocByIds);
    for (const p of profs ?? []) profileNames.set(String(p.id), String(p.full_name));
  }

  const selections = (selRes.data ?? []) as { meal_type_id: string; selected: boolean; requested_qty?: number | null }[];
  const hasExistingSelections = selections.length > 0;
  const isStaffAdmin = actorRole === 'admin' || actorRole === 'super_admin';
  const editState = isMealSelectionEditingAllowed(mealConfig, hasExistingSelections, isStaffAdmin);

  const meals = buildRegistrationMealStatus({
    mealTypes,
    selections,
    allocations: (allocRes.data ?? []) as { id: string; meal_type_id: string; allocated_qty: number; allocated_by: string | null; allocated_at: string | null; counter_id: string | null; updated_at: string | null }[],
    issuances: (issueRes.data ?? []) as { meal_type_id: string; issued_qty: number }[],
    actorId,
    actorRole,
    profileNames,
  });

  const selectedMealQuantities: Record<string, number> = {};
  for (const m of meals) {
    if (m.selected && m.requestedQty > 0) selectedMealQuantities[m.code] = m.requestedQty;
  }

  return {
    mealConfig,
    hasExistingSelections,
    selectedMealCodes: meals.filter((m) => m.selected).map((m) => m.code),
    selectedMealQuantities,
    mealEditsAllowed: editState.allowed,
    mealEditLockReason: editState.reason ?? null,
    meals,
  };
}

export const mealsRouter = Router();

// 1. Public catalog of 6 canonical meals + config copy
mealsRouter.get('/meals/types', async (_req, res) => {
  try {
    const { mealTypes, mealConfig } = await loadMealCatalogAndConfig();
    sendSuccess(res, {
      copy: MEAL_COPY,
      mealConfig,
      mealTypes: mealTypes.length > 0 ? mealTypes : CANONICAL_MEAL_TYPES,
    });
  } catch {
    sendSuccess(res, {
      copy: MEAL_COPY,
      mealConfig: DEFAULT_MEAL_CONFIG,
      mealTypes: CANONICAL_MEAL_TYPES,
    });
  }
});

// 2. Read & update attendee meal checkbox selections (capability token OR staff auth)
mealsRouter.get('/registrations/:id/meals', optionalAuth, async (req, res) => {
  const reg = await getRegistrationByIdOrCode(String(req.params.id));
  const cap = String(req.query.token ?? req.header('x-capability-token') ?? '') || undefined;
  const authorized = Boolean(req.staff) || verifyCapabilityToken(cap, String(reg.id));
  if (!authorized) {
    throw Errors.forbidden('Valid ownership token or staff login required to view meal selections.');
  }
  const state = await loadRegistrationMeals(String(reg.id), req.staff?.id, req.staff?.role);
  sendSuccess(res, {
    id: reg.id,
    registrationId: reg.registration_id,
    fullName: reg.full_name,
    ...state,
  });
});

mealsRouter.put(
  '/registrations/:id/meals',
  rateLimit('meal_select', 40, 60),
  optionalAuth,
  validateBody(MealSelectionsUpdateSchema),
  async (req, res) => {
    const reg = await getRegistrationByIdOrCode(String(req.params.id));
    const cap = String(req.query.token ?? req.header('x-capability-token') ?? '') || undefined;
    const authorized = Boolean(req.staff) || verifyCapabilityToken(cap, String(reg.id));
    if (!authorized) {
      throw Errors.forbidden('Valid ownership token or staff login required to update meal selections.');
    }
    const { selectedMealCodes, mealSelections, source } = req.body as {
      selectedMealCodes?: string[];
      mealSelections?: { mealCode: string; quantity: number }[];
      source: string;
    };
    const actorRole = req.staff?.role ?? 'student_self';
    const { mealConfig } = await loadMealCatalogAndConfig();
    const resolved = resolveRequestedMealItems(selectedMealCodes, mealSelections, mealConfig.maxQtyPerMeal);

    const { data, error } = await getSupabaseAdmin().rpc('save_meal_selection_quantities', {
      p_registration_uuid: reg.id,
      p_meal_items: resolved.items,
      p_actor_id: req.staff?.id ?? null,
      p_actor_role: actorRole,
      p_source: source,
      p_request_id: req.requestId,
      p_ip_hash: hashIp(req.ip),
    });
    if (error) throw mapMealRpcError(error);
    if (data?.outcome === 'not_found') throw Errors.notFound('Registration not found');
    if (data?.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');

    const refreshed = await loadRegistrationMeals(String(reg.id), req.staff?.id, req.staff?.role);
    sendSuccess(res, {
      id: reg.id,
      registrationId: reg.registration_id,
      ...refreshed,
    });
  },
);

// 3. Volunteer quantity allocation (separate from meal counter issuance — desk counter optional!)
mealsRouter.post(
  '/meals/allocations',
  requireAuth,
  requireRole('volunteer', 'admin', 'super_admin'),
  rateLimit('meal_allocate', 120, 60),
  validateBody(MealAllocationsSchema),
  async (req, res) => {
    const { registrationUuid, allocations, deskCounterId, reason } = req.body as {
      registrationUuid: string;
      allocations: { mealCode: string; quantity: number }[];
      deskCounterId?: string | null;
      reason?: string | null;
    };

    const { data, error } = await getSupabaseAdmin().rpc('save_meal_allocations', {
      p_registration_uuid: registrationUuid,
      p_allocations: allocations,
      p_counter_id: deskCounterId ?? req.staff!.assignedCounterId ?? null,
      p_actor_id: req.staff!.id,
      p_actor_role: req.staff!.role,
      p_reason: reason ?? null,
      p_request_id: req.requestId,
      p_ip_hash: hashIp(req.ip),
    });
    if (error) throw mapMealRpcError(error);
    if (data?.outcome === 'not_found') throw Errors.notFound('Registration not found');
    if (data?.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');

    const [refreshed, attRes] = await Promise.all([
      loadRegistrationMeals(registrationUuid, req.staff!.id, req.staff!.role),
      getSupabaseAdmin()
        .from('attendance')
        .select('event_date, status')
        .eq('registration_id', registrationUuid)
        .eq('status', 'checked_in'),
    ]);
    const activeAtt = attRes.data ?? [];
    const day1CheckedIn = activeAtt.some((a) => String(a.event_date) === env.EVENT_DAY_1);
    const day2CheckedIn = activeAtt.some((a) => String(a.event_date) === env.EVENT_DAY_2) || Boolean(data?.day2_checked_in);

    sendSuccess(res, {
      registrationUuid,
      registrationId: data.registration_id,
      maxQtyPerMeal: data.max_qty_per_meal,
      updated: data.updated,
      day1CheckedIn,
      day2CheckedIn,
      day2CheckedInNow: Boolean(data?.day2_checked_in_now),
      ...refreshed,
    });
  },
);

// 3b. Unified Single Check-in + All-6-Meal Allocation + Auto-Issue (NO meal counter required!)
mealsRouter.post(
  '/check-ins/complete-with-meals',
  requireAuth,
  requireRole('volunteer', 'admin', 'super_admin'),
  rateLimit('checkin_unified', 180, 60),
  validateBody(CheckInAndMealsSchema),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const { registrationUuid, kind, id, allocations, method, reason } = req.body as {
      registrationUuid?: string;
      kind: 'registered' | 'preregistered';
      id?: string;
      allocations: { mealCode: string; quantity: number }[];
      method: 'qr_web' | 'qr_flutter' | 'manual_web' | 'manual_flutter' | 'volunteer_mobile_checkin';
      reason?: string | null;
    };

    let targetRegUuid = registrationUuid ?? id ?? '';
    let promoted = false;
    let qrPayloadUrl = '';

    // Promote pre-registered Excel alumnus cleanly BEFORE allocating & checking in (never duplicates!)
    if (kind === 'preregistered' && id) {
      const { data: cfgRow } = await admin.from('system_settings').select('value').eq('key', 'event_config').maybeSingle();
      const cfg = (cfgRow?.value as Record<string, unknown> | undefined) ?? {};
      const prefix = String(cfg.registrationPrefix ?? env.REGISTRATION_ID_PREFIX);
      const opaqueToken = generateOpaqueQrToken();
      const selectedCodes = allocations.filter((a) => a.quantity > 0).map((a) => a.mealCode);
      const { data: promRes, error: promErr } = await admin.rpc('promote_alumni_with_meals', {
        p_alumni_id: id,
        p_meal_codes: selectedCodes,
        p_token_hash: hashQrToken(opaqueToken),
        p_token_encrypted: encryptQrToken(opaqueToken),
        p_prefix: prefix,
        p_actor_id: req.staff!.id,
        p_actor_role: req.staff!.role,
        p_source: 'volunteer_desk_checkin',
        p_override_school_id: null,
        p_override_year: null,
        p_request_id: req.requestId,
        p_ip_hash: hashIp(req.ip),
      });
      if (promErr) throw mapMealRpcError(promErr);
      if (promRes?.outcome === 'not_found') throw Errors.notFound('Pre-registered record not found');
      targetRegUuid = String(promRes.id);
      promoted = Boolean(promRes.promoted);
      if (promoted) qrPayloadUrl = buildQrVerificationUrl(opaqueToken);
    }

    const { data, error } = await admin.rpc('complete_checkin_and_issue_meals', {
      p_registration_uuid: targetRegUuid,
      p_allocations: allocations,
      p_event_date: env.EVENT_DAY_1,
      p_counter_id: req.staff!.assignedCounterId ?? null,
      p_actor_id: req.staff!.id,
      p_actor_role: req.staff!.role,
      p_scan_method: method,
      p_reason: reason ?? null,
      p_request_id: req.requestId,
      p_ip_hash: hashIp(req.ip),
    });
    if (error) throw mapMealRpcError(error);
    if (data?.outcome === 'not_found') throw Errors.notFound('Registration not found');
    if (data?.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');

    const [reg, mealState] = await Promise.all([
      getRegistrationByIdOrCode(targetRegUuid),
      loadRegistrationMeals(targetRegUuid, req.staff!.id, req.staff!.role),
    ]);
    if (!qrPayloadUrl) {
      const activeQr = ((reg.qr_tokens as { status: string; token_encrypted: string | null }[]) ?? [])
        .find((q) => q.status === 'active');
      if (activeQr?.token_encrypted) qrPayloadUrl = buildQrVerificationUrl(decryptQrToken(activeQr.token_encrypted));
    }
    const atts = ((reg.attendance as { event_date: string; status: string; check_in_time: string }[]) ?? [])
      .filter((a) => a.status === 'checked_in');
    const firstAtt = atts[0] ?? null;
    const day1CheckedIn = atts.some((a) => a.event_date === env.EVENT_DAY_1);
    const day2CheckedIn = atts.some((a) => a.event_date === env.EVENT_DAY_2) || Boolean(data?.day2_checked_in);

    sendSuccess(res, {
      registrationUuid: String(reg.id),
      registrationId: String(reg.registration_id),
      fullName: String(reg.full_name),
      promoted,
      checkedIn: Boolean(firstAtt),
      checkedInNow: Boolean(data?.checked_in_now),
      day1CheckedIn,
      day2CheckedIn,
      day2CheckedInNow: Boolean(data?.day2_checked_in_now),
      checkInTime: firstAtt?.check_in_time ?? data?.check_in_time ?? null,
      qrPayloadUrl,
      capabilityToken: signCapabilityToken(String(reg.id)),
      maxQtyPerMeal: data?.max_qty_per_meal ?? mealState.mealConfig.maxQtyPerMeal,
      totalMealsIssued: mealState.meals.reduce((s, m) => s + m.issuedQty, 0),
      ...mealState,
    }, data?.checked_in_now ? 201 : 200);
  },
);

// 4. Meal counters list & admin configuration (Admin + Super Admin manage counters & assignments)
mealsRouter.get(
  '/meals/counters',
  requireAuth,
  requireRole('volunteer', 'admin', 'super_admin'),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const [{ data: counters, error }, { data: assigns, error: assignsError }, { data: profs, error: profsError }] = await Promise.all([
      admin
        .from('meal_counters')
        .select('id, code, name, location, status, meal_type_id, meal_types(id, code, event_date, meal_slot, name_en, name_gu, subtitle_en, subtitle_gu, sort_order)')
        .order('code', { ascending: true }),
      admin
        .from('meal_counter_assignments')
        .select('meal_counter_id, profile_id'),
      admin
        .from('profiles')
        .select('id, full_name, email, role, status'),
    ]);
    if (error) throw error;
    if (assignsError) throw assignsError;
    if (profsError) throw profsError;

    const profById = new Map<string, { id: string; full_name: string; email: string; role: string; status: string }>();
    for (const p of profs ?? []) {
      profById.set(String(p.id), {
        id: String(p.id),
        full_name: String(p.full_name ?? ''),
        email: String(p.email ?? ''),
        role: String(p.role ?? ''),
        status: String(p.status ?? ''),
      });
    }

    const assignByCounter = new Map<string, { profileId: string; fullName: string; email: string; role: string }[]>();
    const assignedToMeSet = new Set<string>();
    for (const a of assigns ?? []) {
      const cid = String(a.meal_counter_id);
      const pid = String(a.profile_id);
      if (pid === req.staff!.id) assignedToMeSet.add(cid);
      const p = profById.get(pid);
      const list = assignByCounter.get(cid) ?? [];
      if (p?.id) list.push({ profileId: p.id, fullName: p.full_name, email: p.email, role: p.role });
      assignByCounter.set(cid, list);
    }

    const isAdmin = req.staff!.role === 'admin' || req.staff!.role === 'super_admin';
    const mapped = (counters ?? []).map((c) => {
      const cid = String(c.id);
      const assignedToMe = isAdmin || assignedToMeSet.has(cid);
      return {
        ...c,
        assignedToMe,
        volunteers: isAdmin ? (assignByCounter.get(cid) ?? []) : undefined,
      };
    });
    sendSuccess(res, mapped);
  },
);

mealsRouter.post(
  '/admin/meal-counters',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(MealCounterSchema),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const b = req.body as { code: string; mealTypeId: string; name: string; location?: string | null; status: 'active' | 'inactive' };
    const { data, error } = await admin
      .from('meal_counters')
      .insert({
        code: b.code.toUpperCase(),
        meal_type_id: b.mealTypeId,
        name: b.name,
        location: b.location ?? null,
        status: b.status,
      })
      .select('*')
      .single();
    if (error) throw error;
    await admin.from('audit_logs').insert({
      actor_id: req.staff!.id,
      actor_role: req.staff!.role,
      action: 'meal_counter.create',
      target_table: 'meal_counters',
      target_id: String(data.id),
      after_data: data,
      request_id: req.requestId,
      ip_hash: hashIp(req.ip),
    });
    sendSuccess(res, data, 201);
  },
);

mealsRouter.patch(
  '/admin/meal-counters/:id',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(MealCounterUpdateSchema),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const id = String(req.params.id);
    const { data, error } = await admin
      .from('meal_counters')
      .update(req.body)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    await admin.from('audit_logs').insert({
      actor_id: req.staff!.id,
      actor_role: req.staff!.role,
      action: 'meal_counter.update',
      target_table: 'meal_counters',
      target_id: id,
      after_data: req.body,
      request_id: req.requestId,
      ip_hash: hashIp(req.ip),
    });
    sendSuccess(res, data);
  },
);

mealsRouter.put(
  '/admin/meal-counters/:id/assignments',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(MealCounterAssignmentsSchema),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const counterId = String(req.params.id);
    const uniqueIds = [...new Set((req.body as { volunteerIds: string[] }).volunteerIds)];

    const { data: counter } = await admin.from('meal_counters').select('id, name').eq('id', counterId).maybeSingle();
    if (!counter) throw Errors.notFound('Meal counter not found');

    const { error: delErr } = await admin.from('meal_counter_assignments').delete().eq('meal_counter_id', counterId);
    if (delErr) throw delErr;
    if (uniqueIds.length > 0) {
      const { error: insErr } = await admin.from('meal_counter_assignments').insert(
        uniqueIds.map((pid) => ({
          meal_counter_id: counterId,
          profile_id: pid,
          assigned_by: req.staff!.id,
        })),
      );
      if (insErr) throw insErr;
    }

    await admin.from('audit_logs').insert({
      actor_id: req.staff!.id,
      actor_role: req.staff!.role,
      action: 'meal_counter.assign_volunteers',
      target_table: 'meal_counter_assignments',
      target_id: counterId,
      after_data: { volunteerIds: uniqueIds },
      request_id: req.requestId,
      ip_hash: hashIp(req.ip),
    });

    sendSuccess(res, { mealCounterId: counterId, assignedCount: uniqueIds.length, volunteerIds: uniqueIds });
  },
);

// 5. Physical counter pass issuance (separate atomic ledger, concurrency-safe FOR UPDATE)
mealsRouter.post(
  '/meals/issuances',
  requireAuth,
  requireRole('volunteer', 'admin', 'super_admin'),
  rateLimit('meal_issue', 180, 60),
  validateBody(MealIssuanceSchema),
  async (req, res) => {
    const { registrationUuid, mealCounterId, issueQty, note } = req.body as {
      registrationUuid: string;
      mealCounterId: string;
      issueQty: number;
      note?: string | null;
    };
    const idempotencyKey = req.header('idempotency-key') ?? req.header('x-idempotency-key') ?? null;

    const { data, error } = await getSupabaseAdmin().rpc('issue_meal_passes', {
      p_registration_uuid: registrationUuid,
      p_meal_counter_id: mealCounterId,
      p_issue_qty: issueQty,
      p_actor_id: req.staff!.id,
      p_actor_role: req.staff!.role,
      p_idempotency_key: idempotencyKey,
      p_note: note ?? null,
      p_request_id: req.requestId,
      p_ip_hash: hashIp(req.ip),
    });
    if (error) throw mapMealRpcError(error);
    if (data?.outcome === 'not_found') throw Errors.notFound('Registration not found');
    if (data?.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');

    sendSuccess(res, data, data?.replayed ? 200 : 201);
  },
);

mealsRouter.get(
  '/meals/issuances/history',
  requireAuth,
  requireRole('volunteer', 'admin', 'super_admin'),
  async (req, res) => {
    const admin = getSupabaseAdmin();
    const mealCounterId = String(req.query.mealCounterId ?? '').trim();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));

    let q = admin
      .from('meal_issuances')
      .select('id, issued_qty, note, issued_at, meal_counter_id, registration_id, meal_type_id, event_registrations(registration_id, full_name), meal_types(code, name_en, name_gu, event_date), meal_counters(code, name), profiles(full_name)')
      .order('issued_at', { ascending: false })
      .limit(limit);

    if (mealCounterId) q = q.eq('meal_counter_id', mealCounterId);

    const { data, error } = await q;
    if (error) throw error;
    sendSuccess(res, data ?? []);
  },
);

// Helper: Load filtered meal dataset for Admin Dashboard, Reports & Exports
async function loadAdminMealDataset(filters: {
  eventDate?: string;
  mealCode?: string;
  schoolId?: string;
  village?: string;
  counterId?: string;
  volunteerId?: string;
}) {
  const admin = getSupabaseAdmin();
  const [{ mealTypes, mealConfig }, regsRaw, selData, allocData, issueData, countersRes, profsRes] = await Promise.all([
    loadMealCatalogAndConfig(),
    fetchAllRows((from, to) =>
      admin
        .from('event_registrations')
        .select('id, registration_id, full_name, mobile_e164, school_id, school_other_text, last_study_year, village, current_city, status, schools(name_gu, name_en)')
        .neq('status', 'deactivated')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from('meal_selections')
        .select('registration_id, meal_type_id, selected, requested_qty')
        .eq('selected', true)
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from('meal_allocations')
        .select('id, registration_id, meal_type_id, allocated_qty, allocated_by, counter_id, allocated_at, updated_at')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from('meal_issuances')
        .select('id, registration_id, meal_type_id, meal_counter_id, issued_qty, issued_by, note, issued_at')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    admin.from('meal_counters').select('id, code, name, meal_type_id, status'),
    admin.from('profiles').select('id, full_name, email, role'),
  ]);
  const regsRes = { data: regsRaw };
  const selRes = { data: selData };
  const allocRes = { data: allocData };
  const issueRes = { data: issueData };

  let filteredMealTypes = mealTypes;
  if (filters.eventDate) filteredMealTypes = filteredMealTypes.filter((m) => m.event_date === filters.eventDate);
  if (filters.mealCode) filteredMealTypes = filteredMealTypes.filter((m) => m.code === filters.mealCode);
  const allowedMealTypeIds = new Set(filteredMealTypes.map((m) => m.id));

  let regs = (regsRes.data ?? []) as Record<string, unknown>[];
  if (filters.schoolId) regs = regs.filter((r) => String(r.school_id ?? '') === filters.schoolId);
  if (filters.village) {
    const vq = filters.village.toLowerCase();
    regs = regs.filter((r) => String(r.village ?? r.current_city ?? '').toLowerCase().includes(vq));
  }

  let allocs = (allocRes.data ?? []) as { id: string; registration_id: string; meal_type_id: string; allocated_qty: number; allocated_by: string | null; counter_id: string | null; allocated_at: string }[];
  let issues = (issueRes.data ?? []) as { id: string; registration_id: string; meal_type_id: string; meal_counter_id: string | null; issued_qty: number; issued_by: string | null; note: string | null; issued_at: string }[];

  if (filters.counterId) {
    issues = issues.filter((i) => i.meal_counter_id === filters.counterId);
    const touchedByCounter = new Set(issues.map((i) => i.registration_id));
    allocs = allocs.filter((a) => a.counter_id === filters.counterId || touchedByCounter.has(a.registration_id));
  }
  if (filters.volunteerId) {
    allocs = allocs.filter((a) => a.allocated_by === filters.volunteerId);
    issues = issues.filter((i) => i.issued_by === filters.volunteerId);
    const volRegs = new Set([...allocs.map((a) => a.registration_id), ...issues.map((i) => i.registration_id)]);
    regs = regs.filter((r) => volRegs.has(String(r.id)));
  }

  const allowedRegIds = new Set(regs.map((r) => String(r.id)));
  const sels = ((selRes.data ?? []) as { registration_id: string; meal_type_id: string; selected: boolean; requested_qty?: number | null }[])
    .filter((s) => allowedRegIds.has(s.registration_id) && allowedMealTypeIds.has(s.meal_type_id));
  allocs = allocs.filter((a) => allowedRegIds.has(a.registration_id) && allowedMealTypeIds.has(a.meal_type_id));
  issues = issues.filter((i) => allowedRegIds.has(i.registration_id) && allowedMealTypeIds.has(i.meal_type_id));

  const regById = new Map(regs.map((r) => [String(r.id), r]));
  const mtById = new Map(mealTypes.map((m) => [m.id, m]));
  const counterById = new Map((countersRes.data ?? []).map((c) => [String(c.id), c]));
  const profById = new Map((profsRes.data ?? []).map((p) => [String(p.id), p]));

  return {
    mealConfig,
    mealTypes: filteredMealTypes,
    allMealTypes: mealTypes,
    regs,
    allowedRegIds,
    sels,
    allocs,
    issues,
    counters: countersRes.data ?? [],
    regById,
    mtById,
    counterById,
    profById,
  };
}

// 6. Admin Meal Pass Dashboard Summary (6 meals + filters)
mealsRouter.get(
  '/admin/meals/summary',
  requireAuth,
  requireRole('admin', 'super_admin'),
  async (req, res) => {
    const ds = await loadAdminMealDataset({
      eventDate: String(req.query.eventDate ?? '').trim() || undefined,
      mealCode: String(req.query.mealCode ?? '').trim() || undefined,
      schoolId: String(req.query.schoolId ?? '').trim() || undefined,
      village: String(req.query.village ?? '').trim() || undefined,
      counterId: String(req.query.counterId ?? '').trim() || undefined,
      volunteerId: String(req.query.volunteerId ?? '').trim() || undefined,
    });

    const mealSummaries = buildMealSummaryMatrix({
      mealTypes: ds.mealTypes,
      allowedRegIds: ds.allowedRegIds,
      selections: ds.sels,
      allocations: ds.allocs,
      issuances: ds.issues,
    });

    const totals = mealSummaries.reduce(
      (acc, m) => ({
        totalSelections: acc.totalSelections + m.totalAttendeesSelecting,
        totalRequestedQty: acc.totalRequestedQty + m.totalRequestedQty,
        totalAllocatedQty: acc.totalAllocatedQty + m.totalAllocatedQty,
        totalIssuedQty: acc.totalIssuedQty + m.totalIssuedQty,
        totalRemainingQty: acc.totalRemainingQty + m.remainingAllocatedQty,
      }),
      { totalSelections: 0, totalRequestedQty: 0, totalAllocatedQty: 0, totalIssuedQty: 0, totalRemainingQty: 0 },
    );

    sendSuccess(res, {
      mealConfig: ds.mealConfig,
      totals: {
        ...totals,
        registrationsMatching: ds.regs.length,
        issuancePercent: totals.totalAllocatedQty > 0
          ? Number(((totals.totalIssuedQty / totals.totalAllocatedQty) * 100).toFixed(1))
          : 0,
      },
      meals: mealSummaries,
      volunteers: [...ds.profById.values()],
      counters: ds.counters,
    });
  },
);

// 7. Registration-wise meal details table (paginated)
mealsRouter.get(
  '/admin/meals/registrations',
  requireAuth,
  requireRole('admin', 'super_admin'),
  async (req, res) => {
    const ds = await loadAdminMealDataset({
      eventDate: String(req.query.eventDate ?? '').trim() || undefined,
      mealCode: String(req.query.mealCode ?? '').trim() || undefined,
      schoolId: String(req.query.schoolId ?? '').trim() || undefined,
      village: String(req.query.village ?? '').trim() || undefined,
      counterId: String(req.query.counterId ?? '').trim() || undefined,
      volunteerId: String(req.query.volunteerId ?? '').trim() || undefined,
    });
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25)));

    let regs = ds.regs;
    if (q) {
      regs = regs.filter((r) =>
        String(r.registration_id ?? '').toLowerCase().includes(q)
        || String(r.full_name ?? '').toLowerCase().includes(q)
        || String(r.village ?? r.current_city ?? '').toLowerCase().includes(q)
        || String(r.mobile_e164 ?? '').includes(q),
      );
    }

    const total = regs.length;
    const paged = regs.slice((page - 1) * pageSize, page * pageSize);

    const rows = paged.map((r) => {
      const rid = String(r.id);
      const sch = r.schools as { name_gu?: string; name_en?: string } | null;
      const perMeal = buildRegistrationMealStatus({
        mealTypes: ds.allMealTypes,
        selections: ds.sels.filter((s) => s.registration_id === rid),
        allocations: ds.allocs.filter((a) => a.registration_id === rid),
        issuances: ds.issues.filter((i) => i.registration_id === rid),
        actorRole: req.staff!.role,
      });
      return {
        id: rid,
        registrationId: String(r.registration_id),
        fullName: String(r.full_name),
        village: String(r.village ?? r.current_city ?? ''),
        schoolNameEn: sch?.name_en ?? String(r.school_other_text ?? ''),
        schoolNameGu: sch?.name_gu ?? String(r.school_other_text ?? ''),
        lastStudyYear: r.last_study_year as number | null,
        meals: perMeal,
      };
    });

    sendSuccess(res, rows, 200, { page, pageSize, total });
  },
);

// 8. Counter-wise & Volunteer-wise meal reports
mealsRouter.get(
  '/admin/meals/reports',
  requireAuth,
  requireRole('admin', 'super_admin'),
  async (req, res) => {
    const ds = await loadAdminMealDataset({
      eventDate: String(req.query.eventDate ?? '').trim() || undefined,
      mealCode: String(req.query.mealCode ?? '').trim() || undefined,
      schoolId: String(req.query.schoolId ?? '').trim() || undefined,
      village: String(req.query.village ?? '').trim() || undefined,
    });

    const counterStats = ds.counters.map((c) => {
      const cid = String(c.id);
      const mt = ds.mtById.get(String(c.meal_type_id));
      const cIssues = ds.issues.filter((i) => i.meal_counter_id === cid);
      const issuedQty = cIssues.reduce((s, i) => s + Number(i.issued_qty || 0), 0);
      return {
        counterId: cid,
        code: String(c.code),
        name: String(c.name),
        mealCode: mt?.code ?? '',
        mealNameEn: mt?.name_en ?? '',
        eventDate: mt?.event_date ?? '',
        transactions: cIssues.length,
        uniqueAttendees: new Set(cIssues.map((i) => i.registration_id)).size,
        issuedQty,
      };
    });

    const volMap = new Map<string, { volunteerId: string; fullName: string; role: string; allocationsCount: number; totalAllocatedQty: number; issuanceTransactions: number; totalIssuedQty: number }>();
    const ensureVol = (id: string) => {
      const existing = volMap.get(id);
      if (existing) return existing;
      const p = ds.profById.get(id);
      const created = {
        volunteerId: id,
        fullName: String(p?.full_name ?? 'Unknown'),
        role: String(p?.role ?? ''),
        allocationsCount: 0,
        totalAllocatedQty: 0,
        issuanceTransactions: 0,
        totalIssuedQty: 0,
      };
      volMap.set(id, created);
      return created;
    };
    for (const a of ds.allocs) {
      if (!a.allocated_by) continue;
      const v = ensureVol(a.allocated_by);
      v.allocationsCount++;
      v.totalAllocatedQty += Number(a.allocated_qty || 0);
    }
    for (const i of ds.issues) {
      if (!i.issued_by) continue;
      const v = ensureVol(i.issued_by);
      v.issuanceTransactions++;
      v.totalIssuedQty += Number(i.issued_qty || 0);
    }

    sendSuccess(res, {
      byCounter: counterStats,
      byVolunteer: [...volMap.values()].sort((a, b) => (b.totalAllocatedQty + b.totalIssuedQty) - (a.totalAllocatedQty + a.totalIssuedQty)),
    });
  },
);

// 9. Formula-safe XLSX/CSV Meal Exports
mealsRouter.post(
  '/admin/meals/export',
  requireAuth,
  requireRole('admin', 'super_admin'),
  validateBody(MealExportRequestSchema),
  async (req, res) => {
    const body = req.body as {
      reportType: 'summary' | 'selections' | 'allocations' | 'issuances' | 'counters' | 'volunteers';
      format: 'xlsx' | 'csv';
      eventDate?: string;
      mealCode?: string;
      schoolId?: string;
      village?: string;
      counterId?: string;
      volunteerId?: string;
    };
    const ds = await loadAdminMealDataset(body);

    let headers: { key: string; label: string }[] = [];
    let rows: Record<string, unknown>[] = [];

    if (body.reportType === 'summary') {
      headers = [
        { key: 'eventDate', label: 'Event Date' },
        { key: 'code', label: 'Meal Code' },
        { key: 'nameEn', label: 'Meal (EN)' },
        { key: 'nameGu', label: 'Meal (GU)' },
        { key: 'totalAttendeesSelecting', label: 'Attendees Selecting' },
        { key: 'totalRequestedQty', label: 'Requested Qty' },
        { key: 'totalAllocatedQty', label: 'Allocated Qty' },
        { key: 'totalIssuedQty', label: 'Issued Qty' },
        { key: 'remainingAllocatedQty', label: 'Remaining Qty' },
        { key: 'issuancePercent', label: 'Issuance %' },
      ];
      rows = buildMealSummaryMatrix({
        mealTypes: ds.mealTypes,
        allowedRegIds: ds.allowedRegIds,
        selections: ds.sels,
        allocations: ds.allocs,
        issuances: ds.issues,
      }) as unknown as Record<string, unknown>[];
    } else if (body.reportType === 'selections') {
      headers = [
        { key: 'registration_id', label: 'Registration ID' },
        { key: 'full_name', label: 'First Name' },
        { key: 'village', label: 'Village' },
        { key: 'event_date', label: 'Event Date' },
        { key: 'meal_name', label: 'Meal' },
        { key: 'requested_qty', label: 'Requested Qty' },
      ];
      rows = ds.sels.map((s) => {
        const reg = ds.regById.get(s.registration_id);
        const mt = ds.mtById.get(s.meal_type_id);
        return {
          registration_id: reg?.registration_id ?? '',
          full_name: reg?.full_name ?? '',
          village: reg?.village ?? reg?.current_city ?? '',
          event_date: mt?.event_date ?? '',
          meal_name: mt?.name_en ?? '',
          requested_qty: Number(s.requested_qty ?? 1),
        };
      });
    } else if (body.reportType === 'allocations') {
      headers = [
        { key: 'registration_id', label: 'Registration ID' },
        { key: 'full_name', label: 'First Name' },
        { key: 'village', label: 'Village' },
        { key: 'event_date', label: 'Event Date' },
        { key: 'meal_name', label: 'Meal' },
        { key: 'allocated_qty', label: 'Allocated Qty' },
        { key: 'volunteer', label: 'Allocated By' },
        { key: 'allocated_at', label: 'Allocated At' },
      ];
      rows = ds.allocs.map((a) => {
        const reg = ds.regById.get(a.registration_id);
        const mt = ds.mtById.get(a.meal_type_id);
        const p = a.allocated_by ? ds.profById.get(a.allocated_by) : null;
        return {
          registration_id: reg?.registration_id ?? '',
          full_name: reg?.full_name ?? '',
          village: reg?.village ?? reg?.current_city ?? '',
          event_date: mt?.event_date ?? '',
          meal_name: mt?.name_en ?? '',
          allocated_qty: a.allocated_qty,
          volunteer: p?.full_name ?? '',
          allocated_at: a.allocated_at,
        };
      });
    } else if (body.reportType === 'issuances') {
      headers = [
        { key: 'registration_id', label: 'Registration ID' },
        { key: 'full_name', label: 'First Name' },
        { key: 'counter', label: 'Counter' },
        { key: 'event_date', label: 'Event Date' },
        { key: 'meal_name', label: 'Meal' },
        { key: 'issued_qty', label: 'Issued Qty' },
        { key: 'volunteer', label: 'Issued By' },
        { key: 'issued_at', label: 'Issued At' },
        { key: 'note', label: 'Note' },
      ];
      rows = ds.issues.map((i) => {
        const reg = ds.regById.get(i.registration_id);
        const mt = ds.mtById.get(i.meal_type_id);
        const c = i.meal_counter_id ? ds.counterById.get(i.meal_counter_id) : null;
        const p = i.issued_by ? ds.profById.get(i.issued_by) : null;
        return {
          registration_id: reg?.registration_id ?? '',
          full_name: reg?.full_name ?? '',
          counter: c?.name ?? 'Check-in Desk',
          event_date: mt?.event_date ?? '',
          meal_name: mt?.name_en ?? '',
          issued_qty: i.issued_qty,
          volunteer: p?.full_name ?? '',
          issued_at: i.issued_at,
          note: i.note ?? '',
        };
      });
    } else if (body.reportType === 'counters') {
      headers = [
        { key: 'code', label: 'Counter Code' },
        { key: 'name', label: 'Counter Name' },
        { key: 'meal_name', label: 'Meal' },
        { key: 'transactions', label: 'Transactions' },
        { key: 'issued_qty', label: 'Total Issued Qty' },
      ];
      rows = ds.counters.map((c) => {
        const cIssues = ds.issues.filter((i) => i.meal_counter_id === String(c.id));
        const mt = ds.mtById.get(String(c.meal_type_id));
        return {
          code: c.code,
          name: c.name,
          meal_name: mt?.name_en ?? '',
          transactions: cIssues.length,
          issued_qty: cIssues.reduce((s, i) => s + Number(i.issued_qty || 0), 0),
        };
      });
    } else {
      const volMap = new Map<string, { volunteer: string; role: string; allocations: number; allocated_qty: number; issuances: number; issued_qty: number }>();
      const touch = (id: string) => {
        const cur = volMap.get(id);
        if (cur) return cur;
        const p = ds.profById.get(id);
        const next = { volunteer: String(p?.full_name ?? 'Unknown'), role: String(p?.role ?? ''), allocations: 0, allocated_qty: 0, issuances: 0, issued_qty: 0 };
        volMap.set(id, next);
        return next;
      };
      for (const a of ds.allocs) {
        if (!a.allocated_by) continue;
        const v = touch(a.allocated_by);
        v.allocations++;
        v.allocated_qty += Number(a.allocated_qty || 0);
      }
      for (const i of ds.issues) {
        if (!i.issued_by) continue;
        const v = touch(i.issued_by);
        v.issuances++;
        v.issued_qty += Number(i.issued_qty || 0);
      }
      headers = [
        { key: 'volunteer', label: 'Volunteer' },
        { key: 'role', label: 'Role' },
        { key: 'allocations', label: 'Allocations Count' },
        { key: 'allocated_qty', label: 'Total Allocated Qty' },
        { key: 'issuances', label: 'Issuance Transactions' },
        { key: 'issued_qty', label: 'Total Issued Qty' },
      ];
      rows = [...volMap.values()];
    }

    const buf = await buildExportBuffer(`meals_${body.reportType}`, headers, rows, body.format);
    await getSupabaseAdmin().from('audit_logs').insert({
      actor_id: req.staff!.id,
      actor_role: req.staff!.role,
      action: 'meal_export.download',
      target_table: 'meal_exports',
      target_id: body.reportType,
      after_data: { format: body.format, rowCount: rows.length },
      request_id: req.requestId,
      ip_hash: hashIp(req.ip),
    });

    res.setHeader('Content-Type', body.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="amrut-meals-${body.reportType}.${body.format}"`);
    res.send(buf);
  },
);
