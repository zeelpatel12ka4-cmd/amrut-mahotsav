import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { env } from '../../config/env.js';
import { getSupabaseAdmin, getSupabaseAnon } from '../../config/supabase.js';
import {
  evictStaffTokenFromCache,
  invalidateStaffAuthCache,
  optionalAuth,
  rateLimit,
  requireAuth,
  requirePermission,
  requireRole,
  validateBody,
} from '../../middleware/index.js';
import { sendSuccess } from '../../utils/response.js';
import { Errors } from '../../utils/errors.js';
import { extractOpaqueTokenFromScan, hashIp, hashQrToken, encryptQrToken, generateOpaqueQrToken, decryptQrToken, buildQrVerificationUrl, renderQrSvg } from '../../utils/qr-crypto.js';
import { resolveEventDate } from '../../utils/dates.js';
import { normalizePhone, maskPhone } from '../../utils/phone.js';
import { normalizeNameForMatch, trimCollapseSpaces } from '../../utils/normalize.js';
import { buildExportBuffer } from '../../integrations/excel/master-workbook.js';
import { isCsvUpload, matrixToObjects, parseCsvMatrix } from '../../utils/csv.js';
import { buildSchoolWiseSummary, resolveCustomExportColumns } from '../../utils/exports.js';
import { fetchAllRows } from '../../utils/paginate.js';
import { renderIdCardsPdf } from '../../integrations/pdf/pdf-renderer.js';
import type { CardLayoutConfig } from '../../integrations/pdf/id-card-template.js';
import { reconcileAndCompletePending } from '../../workers/sync-worker.js';
import { CANONICAL_MEAL_TYPES, DEFAULT_MEAL_CONFIG, MEAL_COPY, isMealSelectionEditingAllowed, mapMealRpcError, resolveRequestedMealItems } from '../../utils/meals.js';
import { invalidateMealCatalogCache, loadMealCatalogAndConfig, loadRegistrationMeals, mealsRouter } from './meals.js';
import { sheetsSyncRouter } from './sheets-sync.js';
import {
  buildAndCacheSingleIdCardPdf,
  createRegistration,
  getProtectedConfirmation,
  getRegistrationByIdOrCode,
  lookupAlumniReference,
  updateRegistration,
} from '../../services/registration.service.js';
import {
  AttendanceCorrectionSchema,
  BulkPdfSchema,
  CheckInCreateSchema,
  CheckInResolveSchema,
  CounterSchema,
  DeactivateSchema,
  DuplicateDecisionSchema,
  ExportRequestSchema,
  LoginSchema,
  OfflineReconcileSchema,
  QrRegenerateSchema,
  QuickCheckInConfirmSchema,
  QuickCheckInLookupSchema,
  ReferenceLookupSchema,
  RefreshSchema,
  RegistrationInputSchema,
  RegistrationUpdateSchema,
  SchoolSchema,
  VolunteerCreateSchema,
  VolunteerUpdateSchema,
  parseSettingValue,
} from '../../validators/schemas.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }, // 10 MB strict cap (TRD §10.1)
});

export const v1Router = Router();
v1Router.use(mealsRouter);
v1Router.use(sheetsSyncRouter);

const HEALTH_CACHE_TTL_MS = 15_000;
let healthCache: { status: string; db: string; expiresAt: number } | null = null;
const PUBLIC_CONFIG_TTL_MS = 30_000;
let publicConfigCache: { payload: Record<string, unknown>; expiresAt: number } | null = null;
let publicConfigInFlight: Promise<Record<string, unknown>> | null = null;

function invalidatePublicConfigCache(): void {
  publicConfigCache = null;
  invalidateMealCatalogCache();
}

// 1. Health & Public Config
v1Router.get('/health', async (_req, res) => {
  if (!env.isConfigured) {
    sendSuccess(res, { status: 'ok', db: 'not_configured', serverTime: new Date().toISOString() });
    return;
  }
  const now = Date.now();
  if (healthCache && healthCache.expiresAt > now) {
    sendSuccess(res, { status: healthCache.status, db: healthCache.db, serverTime: new Date().toISOString() });
    return;
  }
  let dbStatus = 'ok';
  try {
    const probe = getSupabaseAdmin()
      .from('schools')
      .select('id')
      .limit(1)
      .then((r) => r, (err: unknown) => ({ error: err }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<{ error: Error }>((resolve) => {
      timer = setTimeout(() => resolve({ error: new Error('health_timeout') }), 2_000);
    });
    const resProbe = await Promise.race([probe, timeout]);
    if (timer) clearTimeout(timer);
    if (resProbe && 'error' in resProbe && resProbe.error) dbStatus = 'degraded';
  } catch {
    dbStatus = 'degraded';
  }
  const status = dbStatus === 'ok' ? 'ok' : 'degraded';
  healthCache = { status, db: dbStatus, expiresAt: Date.now() + HEALTH_CACHE_TTL_MS };
  sendSuccess(res, { status, db: dbStatus, serverTime: new Date().toISOString() });
});

v1Router.get('/config/public', async (_req, res) => {
  if (!env.isConfigured) {
    sendSuccess(res, {
      eventNameEn: 'Amrut Mahotsav 2026',
      eventNameGu: 'અમૃત મહોત્સવ ૨૦૨૬',
      legacyPeriod: '1952–2026',
      day1Date: env.EVENT_DAY_1,
      day2Date: env.EVENT_DAY_2,
      selfRegistrationOpen: true,
      otpEnabled: env.OTP_ENABLED,
      schools: [],
      mealTypes: CANONICAL_MEAL_TYPES,
      mealConfig: DEFAULT_MEAL_CONFIG,
      mealCopy: MEAL_COPY,
    });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
  const now = Date.now();
  if (publicConfigCache && publicConfigCache.expiresAt > now) {
    sendSuccess(res, publicConfigCache.payload);
    return;
  }
  if (!publicConfigInFlight) {
    publicConfigInFlight = (async () => {
      const admin = getSupabaseAdmin();
      const [{ data: cfgRow, error: cfgErr }, { data: schools, error: sErr }, mealMeta] = await Promise.all([
        admin.from('system_settings').select('value').eq('key', 'event_config').single(),
        admin.from('schools').select('id, code, name_gu, name_en').eq('is_active', true).order('sort_order', { ascending: true }),
        loadMealCatalogAndConfig().catch(() => ({ mealTypes: [], mealConfig: DEFAULT_MEAL_CONFIG })),
      ]);
      if ((cfgErr || sErr) && publicConfigCache) {
        return publicConfigCache.payload;
      }
      const cfg = (cfgRow?.value as Record<string, unknown> | undefined) ?? {};
      const payload: Record<string, unknown> = {
        eventNameEn: cfg.eventNameEn ?? 'Amrut Mahotsav 2026',
        eventNameGu: cfg.eventNameGu ?? 'અમૃત મહોત્સવ ૨૦૨૬',
        legacyPeriod: cfg.legacyPeriod ?? '1952–2026',
        day1Date: cfg.day1Date ?? env.EVENT_DAY_1,
        day2Date: cfg.day2Date ?? env.EVENT_DAY_2,
        selfRegistrationOpen: cfg.selfRegistrationOpen ?? true,
        selfCheckInByMobileEnabled: cfg.selfCheckInByMobileEnabled !== false,
        otpEnabled: Boolean(cfg.otpEnabled ?? env.OTP_ENABLED),
        schools: schools ?? [],
        mealTypes: mealMeta.mealTypes.length > 0 ? mealMeta.mealTypes : CANONICAL_MEAL_TYPES,
        mealConfig: mealMeta.mealConfig,
        mealCopy: MEAL_COPY,
      };
      if (!cfgErr && !sErr) {
        publicConfigCache = { payload, expiresAt: Date.now() + PUBLIC_CONFIG_TTL_MS };
      }
      return payload;
    })().finally(() => {
      publicConfigInFlight = null;
    });
  }
  const payload = await publicConfigInFlight;
  sendSuccess(res, payload);
});

// 2. Express-Proxied Auth (R2 — zero Supabase keys bundled in Flutter APK or frontend!)
v1Router.post('/auth/login', rateLimit('auth_login', 15, 60), validateBody(LoginSchema), async (req, res) => {
  const { email, password } = req.body as { email: string; password: string };
  const anon = getSupabaseAnon();
  const { data, error } = await anon.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    throw Errors.unauthorized('Invalid email or password');
  }
  const { data: profile } = await getSupabaseAdmin()
    .from('profiles')
    .select('id, full_name, email, role, status, assigned_counter_id, permissions, counters(id, code, name)')
    .eq('id', data.user.id)
    .single();
  if (!profile || profile.status !== 'active') {
    throw Errors.forbidden('Your account is suspended or not configured.');
  }

  // Also set HttpOnly cookie for Website session safety
  const isProd = env.NODE_ENV === 'production';
  res.cookie('am_access_token', data.session.access_token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: (data.session.expires_in ?? 3600) * 1000,
    path: '/',
  });

  sendSuccess(res, {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt: data.session.expires_at,
    profile: {
      id: profile.id,
      fullName: profile.full_name,
      email: profile.email,
      role: profile.role,
      permissions: profile.permissions ?? {},
      assignedCounter: profile.counters ?? null,
    },
  });
});

v1Router.post('/auth/refresh', rateLimit('auth_refresh', 30, 60), validateBody(RefreshSchema), async (req, res) => {
  const { refreshToken } = req.body as { refreshToken: string };
  const { data, error } = await getSupabaseAnon().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) throw Errors.unauthorized('Session expired — please sign in again');
  sendSuccess(res, {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt: data.session.expires_at,
  });
});

v1Router.post('/auth/logout', optionalAuth, async (req, res) => {
  evictStaffTokenFromCache(req);
  res.clearCookie('am_access_token', { path: '/' });
  sendSuccess(res, { loggedOut: true });
});

v1Router.get('/auth/me', requireAuth, async (req, res) => {
  const { data: counter } = req.staff?.assignedCounterId
    ? await getSupabaseAdmin().from('counters').select('id, code, name, location').eq('id', req.staff.assignedCounterId).single()
    : { data: null };
  sendSuccess(res, { ...req.staff, assignedCounter: counter ?? null });
});

// 3. Public & Staff Registration + Protected Confirmation + ID Card PDF
v1Router.post(
  '/reference/lookup',
  rateLimit('ref_lookup', 20, 60),
  optionalAuth,
  validateBody(ReferenceLookupSchema),
  async (req, res) => {
    const { mobile, fullName } = req.body as { mobile: string; fullName?: string };
    const matches = await lookupAlumniReference(mobile, fullName);
    sendSuccess(res, { matches, note: 'Historical reference data only — does not confirm event registration.' });
  },
);

v1Router.post(
  '/registrations',
  rateLimit('reg_create', 25, 60),
  optionalAuth,
  validateBody(RegistrationInputSchema),
  async (req, res) => {
    const idempotencyKey = req.header('idempotency-key') ?? req.header('x-idempotency-key') ?? undefined;
    const result = await createRegistration(req.body, {
      idempotencyKey,
      staff: req.staff,
      requestId: String(req.requestId ?? 'unknown'),
      ip: req.ip,
    });
    sendSuccess(res, result, result.replayed ? 200 : 201);
  },
);

v1Router.get('/registrations/search', requireAuth, requireRole('volunteer', 'admin', 'super_admin'), async (req, res) => {
  const admin = getSupabaseAdmin();
  const q = String(req.query.q ?? '').trim();
  const schoolId = String(req.query.schoolId ?? '').trim();
  const status = String(req.query.status ?? '').trim();
  const source = String(req.query.source ?? '').trim();
  const checkedInFilter = String(req.query.checkedIn ?? '').trim().toLowerCase();
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25)));
  const from = (page - 1) * pageSize;

  let query = admin
    .from('event_registrations')
    .select('id, registration_id, full_name, mobile_e164, mobile_verified, school_id, school_other_text, last_study_year, village, current_city, current_address, occupation, source, status, duplicate_review_status, created_at, schools(name_gu, name_en), attendance(event_date, status, check_in_time)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, from + pageSize - 1);

  if (q) {
    const phone = normalizePhone(q);
    if (q.toUpperCase().startsWith('AM')) {
      query = query.ilike('registration_id', `%${q}%`);
    } else if (phone.e164 && /^\+?[\d\s()-]{6,}$/.test(q)) {
      query = query.eq('mobile_e164', phone.e164);
    } else {
      query = query.or(`full_name.ilike.%${q}%,full_name_norm.ilike.%${normalizeNameForMatch(q)}%,registration_id.ilike.%${q}%`);
    }
  }
  if (schoolId) query = query.eq('school_id', schoolId);
  if (status) query = query.eq('status', status);
  if (source) query = query.eq('source', source);

  const { data, count, error } = await query;
  if (error) throw error;

  const regIds = (data ?? []).map((r) => String(r.id));
  const mealsByReg = new Map<string, { code: string; eventDate: string; mealSlot: string; nameEn: string; selected: boolean; requestedQty: number; allocatedQty: number; issuedQty: number }[]>();
  if (regIds.length > 0) {
    const [mtRes, selRes, allocRes, issueRes] = await Promise.all([
      admin.from('meal_types').select('id, code, event_date, meal_slot, name_en, sort_order').eq('is_active', true).order('sort_order', { ascending: true }),
      admin.from('meal_selections').select('registration_id, meal_type_id, selected, requested_qty').in('registration_id', regIds).eq('selected', true),
      admin.from('meal_allocations').select('registration_id, meal_type_id, allocated_qty').in('registration_id', regIds),
      admin.from('meal_issuances').select('registration_id, meal_type_id, issued_qty').in('registration_id', regIds),
    ]);
    const mealTypes = (mtRes.data ?? []) as { id: string; code: string; event_date: string; meal_slot: string; name_en: string; sort_order: number }[];
    const selQtyMap = new Map<string, number>();
    for (const s of selRes.data ?? []) {
      selQtyMap.set(`${String(s.registration_id)}|${String(s.meal_type_id)}`, Math.max(1, Number((s as { requested_qty?: number | null }).requested_qty ?? 1)));
    }
    const allocMap = new Map<string, number>();
    for (const a of allocRes.data ?? []) allocMap.set(`${String(a.registration_id)}|${String(a.meal_type_id)}`, Number(a.allocated_qty ?? 0));
    const issueMap = new Map<string, number>();
    for (const i of issueRes.data ?? []) {
      const k = `${String(i.registration_id)}|${String(i.meal_type_id)}`;
      issueMap.set(k, (issueMap.get(k) ?? 0) + Number(i.issued_qty ?? 0));
    }
    for (const rid of regIds) {
      mealsByReg.set(rid, mealTypes.map((mt) => {
        const k = `${rid}|${mt.id}`;
        const reqQty = selQtyMap.get(k) ?? 0;
        return {
          code: mt.code,
          eventDate: mt.event_date,
          mealSlot: mt.meal_slot,
          nameEn: mt.name_en,
          selected: selQtyMap.has(k),
          requestedQty: reqQty,
          allocatedQty: allocMap.get(k) ?? 0,
          issuedQty: issueMap.get(k) ?? 0,
        };
      }));
    }
  }

  let enriched = (data ?? []).map((r) => {
    const rid = String(r.id);
    const activeAtt = ((r.attendance as { event_date: string; status: string; check_in_time?: string }[]) ?? [])
      .filter((a) => a.status === 'checked_in');
    const summary = mealsByReg.get(rid) ?? [];
    return {
      ...r,
      checkedIn: activeAtt.length > 0,
      day1CheckedIn: activeAtt.some((a) => a.event_date === env.EVENT_DAY_1),
      day2CheckedIn: activeAtt.some((a) => a.event_date === env.EVENT_DAY_2),
      checkInTime: activeAtt[0]?.check_in_time ?? null,
      totalMealsAllocated: summary.reduce((s, m) => s + m.allocatedQty, 0),
      totalMealsIssued: summary.reduce((s, m) => s + m.issuedQty, 0),
      mealsSummary: summary,
    };
  });

  if (checkedInFilter === 'true') enriched = enriched.filter((r) => r.checkedIn);
  else if (checkedInFilter === 'false') enriched = enriched.filter((r) => !r.checkedIn);

  sendSuccess(res, enriched, 200, { page, pageSize, total: checkedInFilter ? enriched.length : (count ?? 0) });
});

v1Router.get('/registrations/:id/confirmation', optionalAuth, async (req, res) => {
  const cap = String(req.query.token ?? req.header('x-capability-token') ?? '') || undefined;
  const data = await getProtectedConfirmation(String(req.params.id), cap, req.staff);
  sendSuccess(res, data);
});

v1Router.get('/registrations/:id/id-card.pdf', optionalAuth, async (req, res) => {
  const cap = String(req.query.token ?? req.header('x-capability-token') ?? '') || undefined;
  const { buffer, filename } = await buildAndCacheSingleIdCardPdf(String(req.params.id), cap, req.staff);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.send(buffer);
});

v1Router.patch('/registrations/:id', requireAuth, requireRole('admin', 'super_admin'), validateBody(RegistrationUpdateSchema), async (req, res) => {
  const updated = await updateRegistration(String(req.params.id), req.body, req.staff!, String(req.requestId), req.ip);
  sendSuccess(res, updated);
});

v1Router.post('/registrations/:id/deactivate', requireAuth, requireRole('super_admin'), validateBody(DeactivateSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const existing = await getRegistrationByIdOrCode(String(req.params.id));
  const { reason } = req.body as { reason: string };
  const { data, error } = await admin
    .from('event_registrations')
    .update({ status: 'deactivated', deactivation_reason: reason, deactivated_by: req.staff!.id, deactivated_at: new Date().toISOString() })
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw error;
  await admin.from('qr_tokens').update({ status: 'revoked', revoked_at: new Date().toISOString(), revoked_by: req.staff!.id, revoke_reason: `Deactivated: ${reason}` }).eq('registration_id', existing.id).eq('status', 'active');
  await admin.from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'registration.deactivate', target_table: 'event_registrations', target_id: String(existing.id), reason, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  await admin.from('sync_jobs').insert({ entity_type: 'event_registration', entity_id: existing.id, operation: 'status_change', idempotency_key: `reg:${existing.id}:deact:${Date.now()}`, status: 'pending' });
  sendSuccess(res, data);
});

v1Router.post('/registrations/:id/qr/regenerate', requireAuth, requireRole('admin', 'super_admin'), validateBody(QrRegenerateSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const existing = await getRegistrationByIdOrCode(String(req.params.id));
  const newToken = generateOpaqueQrToken();
  const { error } = await admin.rpc('revoke_and_regenerate_qr', {
    p_registration_uuid: existing.id,
    p_new_token_hash: hashQrToken(newToken),
    p_new_token_enc: encryptQrToken(newToken),
    p_reason: req.body.reason,
    p_actor_id: req.staff!.id,
    p_actor_role: req.staff!.role,
    p_request_id: req.requestId,
    p_ip_hash: hashIp(req.ip),
  });
  if (error) throw error;
  sendSuccess(res, { registrationId: existing.registration_id, qrPayloadUrl: buildQrVerificationUrl(newToken) });
});

// 4. Public QR landing verification (ZERO PII returned!)
v1Router.get('/qr/verify/:token', rateLimit('qr_verify', 40, 60), async (req, res) => {
  const tokenHash = hashQrToken(String(req.params.token));
  const { data } = await getSupabaseAdmin()
    .from('qr_tokens')
    .select('status, event_registrations(status, registration_id)')
    .eq('token_hash', tokenHash)
    .single();
  const reg = data?.event_registrations as { status?: string; registration_id?: string } | null;
  if (!data || data.status !== 'active' || reg?.status === 'deactivated') {
    sendSuccess(res, { valid: false, message: 'Pass is invalid or revoked.', messageGu: 'આ પાસ અમાન્ય અથવા રદ થયેલ છે.' });
    return;
  }
  sendSuccess(res, {
    valid: true,
    registrationId: reg?.registration_id,
    message: 'Valid Amrut Mahotsav 2026 Pass',
    messageGu: 'માન્ય અમૃત મહોત્સવ ૨૦૨૬ પાસ',
  });
});

// 5. Check-ins & Two-Day Attendance
v1Router.post('/check-ins/resolve', requireAuth, requireRole('volunteer', 'admin', 'super_admin'), rateLimit('checkin_resolve', 180, 60), validateBody(CheckInResolveSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const { qrToken, registrationId } = req.body as { qrToken?: string; registrationId?: string };

  let regUuid: string | null = null;
  if (qrToken) {
    const clean = extractOpaqueTokenFromScan(qrToken);
    const { data: qt } = await admin.from('qr_tokens').select('registration_id, status').eq('token_hash', hashQrToken(clean)).single();
    if (!qt || qt.status !== 'active') {
      throw Errors.notFound('Invalid or revoked QR code', 'અમાન્ય અથવા રદ કરેલ QR કોડ.');
    }
    regUuid = qt.registration_id;
  } else if (registrationId) {
    const r = await getRegistrationByIdOrCode(registrationId);
    regUuid = String(r.id);
  }

  const reg = await getRegistrationByIdOrCode(String(regUuid));
  if (reg.status === 'deactivated') {
    throw Errors.forbidden('This registration has been deactivated.');
  }

  const activeEventDate = resolveEventDate(env.EVENT_DAY_1, env.EVENT_DAY_2);
  const attList = (reg.attendance as { event_date: string; status: string; check_in_time: string }[]) ?? [];
  const activeAtt = attList.filter((a) => a.status === 'checked_in');
  const day1Done = activeAtt.some((a) => a.event_date === env.EVENT_DAY_1);
  const day2Done = activeAtt.some((a) => a.event_date === env.EVENT_DAY_2);
  const mealState = await loadRegistrationMeals(String(reg.id), req.staff?.id, req.staff?.role).catch(() => null);

  sendSuccess(res, {
    registrationUuid: reg.id,
    registrationId: reg.registration_id,
    fullName: reg.full_name,
    schoolNameGu: (reg.schools as { name_gu?: string } | null)?.name_gu ?? reg.school_other_text ?? '',
    schoolNameEn: (reg.schools as { name_en?: string } | null)?.name_en ?? reg.school_other_text ?? '',
    lastStudyYear: reg.last_study_year,
    village: (reg as { village?: string | null }).village ?? reg.current_city ?? null,
    currentAddress: (reg as { current_address?: string | null }).current_address ?? null,
    occupation: (reg as { occupation?: string | null }).occupation ?? null,
    mobileVerified: reg.mobile_verified,
    activeEventDate,
    checkedIn: activeAtt.length > 0,
    checkInTime: activeAtt[0]?.check_in_time ?? null,
    day1CheckedIn: day1Done,
    day2CheckedIn: day2Done,
    alreadyCheckedInToday: activeAtt.length > 0,
    mealConfig: mealState?.mealConfig ?? DEFAULT_MEAL_CONFIG,
    selectedMealCodes: mealState?.selectedMealCodes ?? [],
    meals: mealState?.meals ?? [],
  });
});

v1Router.post('/check-ins', requireAuth, requireRole('volunteer', 'admin', 'super_admin'), validateBody(CheckInCreateSchema), async (req, res) => {
  const { registrationUuid, eventDate, counterId, method } = req.body as {
    registrationUuid: string; eventDate?: string; counterId?: string | null; method: string;
  };
  const activeDate = resolveEventDate(env.EVENT_DAY_1, env.EVENT_DAY_2, eventDate);
  const { data, error } = await getSupabaseAdmin().rpc('record_check_in', {
    p_registration_uuid: registrationUuid,
    p_event_date: activeDate,
    p_counter_id: counterId ?? req.staff!.assignedCounterId ?? null,
    p_operator_id: req.staff!.id,
    p_actor_role: req.staff!.role,
    p_scan_method: method,
    p_offline_sheet_ref: null,
    p_request_id: req.requestId,
    p_ip_hash: hashIp(req.ip),
  });
  if (error) throw error;
  if (data.outcome === 'not_found') throw Errors.notFound('Registration not found');
  if (data.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');
  if (data.outcome === 'already_checked_in') {
    throw Errors.conflict(
      'ALREADY_CHECKED_IN',
      `Already checked in for ${activeDate}.`,
      `${activeDate} માટે પહેલેથી હાજરી નોંધાઈ ગઈ છે.`,
      data,
    );
  }
  sendSuccess(res, data, 201);
});

v1Router.get('/admin/check-ins', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const eventDate = String(req.query.eventDate ?? '').trim();
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
  let q = getSupabaseAdmin()
    .from('attendance')
    .select('*, event_registrations(registration_id, full_name, school_id, last_study_year), counters(code, name), profiles(full_name)')
    .order('check_in_time', { ascending: false })
    .limit(limit);
  if (eventDate) q = q.eq('event_date', eventDate);
  const { data, error } = await q;
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

v1Router.post('/check-ins/:id/corrections', requireAuth, requireRole('admin', 'super_admin'), validateBody(AttendanceCorrectionSchema), async (req, res) => {
  const { action, newDate, reason } = req.body as { action: string; newDate?: string | null; reason: string };
  const { data, error } = await getSupabaseAdmin().rpc('correct_attendance', {
    p_attendance_id: String(req.params.id),
    p_action: action,
    p_new_date: newDate ?? null,
    p_reason: reason,
    p_actor_id: req.staff!.id,
    p_actor_role: req.staff!.role,
    p_request_id: req.requestId,
    p_ip_hash: hashIp(req.ip),
  });
  if (error) throw error;
  sendSuccess(res, data);
});

v1Router.post('/admin/offline-reconcile', requireAuth, requireRole('admin', 'super_admin'), validateBody(OfflineReconcileSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const { entries } = req.body as { entries: { registrationId: string; eventDate: string; offlineSheetRef: string; counterId?: string | null }[] };
  const results: { registrationId: string; offlineSheetRef: string; outcome: string }[] = [];

  for (const e of entries) {
    try {
      const reg = await getRegistrationByIdOrCode(e.registrationId);
      const { data } = await admin.rpc('record_check_in', {
        p_registration_uuid: reg.id,
        p_event_date: e.eventDate,
        p_counter_id: e.counterId ?? null,
        p_operator_id: req.staff!.id,
        p_actor_role: req.staff!.role,
        p_scan_method: 'offline_sheet',
        p_offline_sheet_ref: e.offlineSheetRef,
        p_request_id: req.requestId,
        p_ip_hash: hashIp(req.ip),
      });
      results.push({ registrationId: e.registrationId, offlineSheetRef: e.offlineSheetRef, outcome: String(data?.outcome ?? 'error') });
    } catch {
      results.push({ registrationId: e.registrationId, offlineSheetRef: e.offlineSheetRef, outcome: 'not_found' });
    }
  }
  sendSuccess(res, { total: entries.length, results });
});

// 6. Admin Dashboard & Reports
v1Router.get('/admin/dashboard', requireAuth, requireRole('admin', 'super_admin'), async (_req, res) => {
  const admin = getSupabaseAdmin();
  const [
    totalRegsRes,
    selfRegsRes,
    volRegsRes,
    deactRegsRes,
    attRows,
    dupCountRes,
    syncPendingRes,
    syncLeasedRes,
    syncCompletedRes,
    syncFailedRes,
    recentRegRes,
  ] = await Promise.all([
    admin.from('event_registrations').select('id', { count: 'exact', head: true }).neq('status', 'deactivated'),
    admin.from('event_registrations').select('id', { count: 'exact', head: true }).neq('status', 'deactivated').like('source', 'self_%'),
    admin.from('event_registrations').select('id', { count: 'exact', head: true }).neq('status', 'deactivated').like('source', 'volunteer_%'),
    admin.from('event_registrations').select('id').eq('status', 'deactivated'),
    fetchAllRows<{ registration_id: string; event_date: string }>((from, to) =>
      admin
        .from('attendance')
        .select('registration_id, event_date')
        .eq('status', 'checked_in')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    admin.from('duplicate_logs').select('id', { count: 'exact', head: true }).in('status', ['possible_match', 'needs_review']),
    admin.from('sync_jobs').select('id', { count: 'exact', head: true }).in('status', ['pending', 'retry']),
    admin.from('sync_jobs').select('id', { count: 'exact', head: true }).eq('status', 'leased'),
    admin.from('sync_jobs').select('id', { count: 'exact', head: true }).eq('status', 'completed'),
    admin.from('sync_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
    admin.from('event_registrations').select('id, registration_id, full_name, source, status, created_at').order('created_at', { ascending: false }).limit(8),
  ]);

  const deactivatedSet = new Set((deactRegsRes.data ?? []).map((r) => String(r.id)));
  const activeAtt = attRows.filter((a) => !deactivatedSet.has(String(a.registration_id)));
  const d1Set = new Set(activeAtt.filter((a) => a.event_date === env.EVENT_DAY_1).map((a) => a.registration_id));
  const d2Set = new Set(activeAtt.filter((a) => a.event_date === env.EVENT_DAY_2).map((a) => a.registration_id));
  const anyAtt = new Set([...d1Set, ...d2Set]);
  const totalRegs = totalRegsRes.count ?? 0;

  sendSuccess(res, {
    totals: {
      registrations: totalRegs,
      selfRegistrations: selfRegsRes.count ?? 0,
      volunteerRegistrations: volRegsRes.count ?? 0,
      day1Attendance: d1Set.size,
      day2Attendance: d2Set.size,
      registeredNotAttended: Math.max(0, totalRegs - anyAtt.size),
      unresolvedDuplicates: dupCountRes.count ?? 0,
    },
    syncHealth: {
      pending: syncPendingRes.count ?? 0,
      leased: syncLeasedRes.count ?? 0,
      completed: syncCompletedRes.count ?? 0,
      failed: syncFailedRes.count ?? 0,
    },
    recentRegistrations: recentRegRes.data ?? [],
  });
});

v1Router.get('/admin/reports', requireAuth, requireRole('admin', 'super_admin'), async (_req, res) => {
  const admin = getSupabaseAdmin();
  const [regs, att, schoolsRes] = await Promise.all([
    fetchAllRows<{ id: string; school_id: string | null; last_study_year: number | null; current_city: string | null; source: string; status: string; created_at: string }>((from, to) =>
      admin
        .from('event_registrations')
        .select('id, school_id, last_study_year, current_city, source, status, created_at')
        .neq('status', 'deactivated')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<{ registration_id: string; event_date: string; status: string; counter_id: string | null }>((from, to) =>
      admin
        .from('attendance')
        .select('registration_id, event_date, status, counter_id')
        .eq('status', 'checked_in')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    admin.from('schools').select('id, name_gu, name_en'),
  ]);
  const regsRes = { data: regs };
  const attRes = { data: att };
  const schoolName = new Map((schoolsRes.data ?? []).map((s) => [s.id, `${s.name_gu} (${s.name_en})`]));

  const bySchool: Record<string, number> = {};
  const byYear: Record<string, number> = {};
  const byCity: Record<string, number> = {};
  const byDayCreated: Record<string, number> = {};
  for (const r of regs) {
    const sk = r.school_id ? (schoolName.get(r.school_id) ?? 'Unknown') : 'Other';
    bySchool[sk] = (bySchool[sk] ?? 0) + 1;
    const yk = r.last_study_year === null || r.last_study_year === undefined ? 'Not provided' : String(r.last_study_year);
    byYear[yk] = (byYear[yk] ?? 0) + 1;
    const ck = r.current_city || 'Not provided';
    byCity[ck] = (byCity[ck] ?? 0) + 1;
    const dk = String(r.created_at).slice(0, 10);
    byDayCreated[dk] = (byDayCreated[dk] ?? 0) + 1;
  }

  const d1 = new Set(att.filter((a) => a.event_date === env.EVENT_DAY_1).map((a) => a.registration_id));
  const d2 = new Set(att.filter((a) => a.event_date === env.EVENT_DAY_2).map((a) => a.registration_id));
  let both = 0; let onlyD1 = 0; let onlyD2 = 0; let neither = 0;
  for (const r of regs) {
    const in1 = d1.has(r.id); const in2 = d2.has(r.id);
    if (in1 && in2) both++; else if (in1) onlyD1++; else if (in2) onlyD2++; else neither++;
  }

  sendSuccess(res, {
    attendanceOverlap: { bothDays: both, day1Only: onlyD1, day2Only: onlyD2, neither },
    bySchool: Object.entries(bySchool).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    byYear: Object.entries(byYear).map(([label, count]) => ({ label, count })).sort((a, b) => a.label.localeCompare(b.label)),
    byCity: Object.entries(byCity).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 20),
    byRegistrationDate: Object.entries(byDayCreated).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)),
  });
});

// 7. Duplicate Review Queue
v1Router.get('/admin/duplicates', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const status = String(req.query.status ?? '').trim();
  let q = getSupabaseAdmin()
    .from('duplicate_logs')
    .select('*, event_registrations!duplicate_logs_registration_id_fkey(id, registration_id, full_name, mobile_e164, last_study_year, school_id)')
    .order('created_at', { ascending: false })
    .limit(100);
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

v1Router.post('/admin/duplicates/:id/decision', requireAuth, requireRole('admin', 'super_admin'), validateBody(DuplicateDecisionSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const { decision, note } = req.body as { decision: string; note: string };
  const { data: logRow, error } = await admin
    .from('duplicate_logs')
    .update({ status: decision, decision_note: note, reviewed_by: req.staff!.id, reviewed_at: new Date().toISOString() })
    .eq('id', String(req.params.id))
    .select('*')
    .single();
  if (error || !logRow) throw Errors.notFound('Duplicate review record not found');

  await admin.from('event_registrations').update({ duplicate_review_status: decision }).eq('id', logRow.registration_id);
  await admin.from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'duplicate.decision', target_table: 'duplicate_logs', target_id: String(logRow.id), reason: note, after_data: { decision }, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  await admin.from('sync_jobs').insert({ entity_type: 'duplicate_log', entity_id: logRow.id, operation: 'status_change', idempotency_key: `dup:${logRow.id}:${Date.now()}`, status: 'pending' });
  sendSuccess(res, logRow);
});

// 8. Volunteers, Counters, Schools, Settings
v1Router.get('/admin/volunteers', requireAuth, requireRole('super_admin'), async (_req, res) => {
  const { data, error } = await getSupabaseAdmin()
    .from('profiles')
    .select('id, full_name, email, role, status, permissions, assigned_counter_id, created_at, counters(id, code, name)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

v1Router.post('/admin/volunteers', requireAuth, requireRole('super_admin'), validateBody(VolunteerCreateSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const b = req.body as { fullName: string; email: string; password: string; role: string; assignedCounterId?: string | null; permissions: Record<string, boolean> };
  const { data: created, error: authErr } = await admin.auth.admin.createUser({ email: b.email, password: b.password, email_confirm: true });
  if (authErr || !created.user) throw Errors.badRequest('USER_CREATE_FAILED', authErr?.message ?? 'Could not create auth account');

  const { data: profile, error: pErr } = await admin
    .from('profiles')
    .insert({ id: created.user.id, full_name: b.fullName, email: b.email, role: b.role, status: 'active', assigned_counter_id: b.assignedCounterId ?? null, permissions: b.permissions })
    .select('*')
    .single();
  if (pErr) throw pErr;
  await admin.from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'volunteer.create', target_table: 'profiles', target_id: profile.id, after_data: { email: b.email, role: b.role, counter: b.assignedCounterId }, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  sendSuccess(res, profile, 201);
});

v1Router.patch('/admin/volunteers/:id', requireAuth, requireRole('super_admin'), validateBody(VolunteerUpdateSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const id = String(req.params.id);
  const b = req.body as { fullName?: string; role?: string; status?: string; assignedCounterId?: string | null; permissions?: Record<string, boolean>; newPassword?: string };
  if (b.newPassword) {
    await admin.auth.admin.updateUserById(id, { password: b.newPassword });
  }
  const updates: Record<string, unknown> = {};
  if (b.fullName !== undefined) updates.full_name = b.fullName;
  if (b.role !== undefined) updates.role = b.role;
  if (b.status !== undefined) updates.status = b.status;
  if (b.assignedCounterId !== undefined) updates.assigned_counter_id = b.assignedCounterId;
  if (b.permissions !== undefined) updates.permissions = b.permissions;
  const { data, error } = await admin.from('profiles').update(updates).eq('id', id).select('*').single();
  if (error) throw error;
  invalidateStaffAuthCache(id);
  await admin.from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'volunteer.update', target_table: 'profiles', target_id: id, after_data: updates, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  sendSuccess(res, data);
});

v1Router.get('/admin/counters', requireAuth, requireRole('volunteer', 'admin', 'super_admin'), async (_req, res) => {
  const { data, error } = await getSupabaseAdmin().from('counters').select('*').order('code', { ascending: true });
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

v1Router.post('/admin/counters', requireAuth, requireRole('super_admin'), validateBody(CounterSchema), async (req, res) => {
  const { data, error } = await getSupabaseAdmin().from('counters').insert(req.body).select('*').single();
  if (error) throw error;
  sendSuccess(res, data, 201);
});

v1Router.get('/admin/schools', requireAuth, requireRole('admin', 'super_admin'), async (_req, res) => {
  const { data, error } = await getSupabaseAdmin().from('schools').select('*').order('sort_order', { ascending: true });
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

v1Router.post('/admin/schools', requireAuth, requireRole('admin', 'super_admin'), validateBody(SchoolSchema), async (req, res) => {
  const b = req.body as { code: string; nameGu: string; nameEn: string; aliases: string[]; isActive: boolean; sortOrder: number };
  const { data, error } = await getSupabaseAdmin().from('schools').insert({ code: b.code, name_gu: b.nameGu, name_en: b.nameEn, aliases: b.aliases, is_active: b.isActive, sort_order: b.sortOrder }).select('*').single();
  if (error) throw error;
  invalidatePublicConfigCache();
  sendSuccess(res, data, 201);
});

v1Router.get('/admin/settings', requireAuth, requireRole('super_admin'), async (_req, res) => {
  const { data, error } = await getSupabaseAdmin().from('system_settings').select('*');
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

v1Router.patch('/admin/settings/:key', requireAuth, requireRole('super_admin'), async (req, res) => {
  const key = String(req.params.key);
  let validatedValue: unknown;
  try {
    validatedValue = parseSettingValue(key, req.body);
  } catch (err) {
    throw Errors.badRequest('INVALID_SETTING', err instanceof Error ? err.message : 'Invalid setting payload');
  }
  const { data, error } = await getSupabaseAdmin()
    .from('system_settings')
    .upsert({ key, value: validatedValue, updated_by: req.staff!.id })
    .select('*')
    .single();
  if (error) throw error;
  invalidatePublicConfigCache();
  await getSupabaseAdmin().from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'settings.update', target_table: 'system_settings', target_id: key, after_data: validatedValue, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  sendSuccess(res, data);
});

// 9. Bulk ID Card PDFs
v1Router.post('/admin/id-cards/bulk-pdf', requireAuth, requireRole('admin', 'super_admin'), validateBody(BulkPdfSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const { registrationUuids, schoolId, limit } = req.body as { registrationUuids?: string[]; schoolId?: string; limit: number };
  let q = admin
    .from('event_registrations')
    .select('registration_id, full_name, school_other_text, last_study_year, mobile_verified, schools(name_gu, name_en), qr_tokens(status, token_encrypted)')
    .neq('status', 'deactivated')
    .limit(limit);
  if (registrationUuids?.length) q = q.in('id', registrationUuids);
  if (schoolId) q = q.eq('school_id', schoolId);

  const { data: rows, error } = await q;
  if (error) throw error;
  const cards = [];
  for (const r of rows ?? []) {
    const activeQr = ((r.qr_tokens as { status: string; token_encrypted: string | null }[]) ?? []).find((t) => t.status === 'active');
    if (!activeQr?.token_encrypted) continue;
    cards.push({
      registrationId: r.registration_id,
      fullName: r.full_name,
      schoolNameGu: (r.schools as { name_gu?: string } | null)?.name_gu ?? r.school_other_text ?? '',
      schoolNameEn: (r.schools as { name_en?: string } | null)?.name_en ?? r.school_other_text ?? '',
      lastStudyYear: r.last_study_year,
      qrSvg: await renderQrSvg(buildQrVerificationUrl(decryptQrToken(activeQr.token_encrypted))),
      eventDay1: env.EVENT_DAY_1,
      eventDay2: env.EVENT_DAY_2,
      mobileVerified: Boolean(r.mobile_verified),
    });
  }
  if (cards.length === 0) throw Errors.badRequest('NO_CARDS', 'No active registrations with QR tokens matched.');
  const { data: layoutRow } = await admin.from('system_settings').select('value').eq('key', 'id_card_layout').single();
  const layout = (layoutRow?.value as CardLayoutConfig | undefined) ?? { preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148 };
  const pdfBuffer = await renderIdCardsPdf(cards, layout, true);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="amrut-id-cards-bulk-${cards.length}.pdf"`);
  res.send(pdfBuffer);
});

// 10. Bulk Import Preview, Error Report Download & Commit (XLSX + CSV, SHA-256 logged)
async function parseUploadBufferToObjects(buffer: Buffer, filename: string, mimetype?: string): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  if (isCsvUpload(filename, mimetype)) {
    return matrixToObjects(parseCsvMatrix(buffer.toString('utf8')));
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws || ws.rowCount < 1) return { headers: [], rows: [] };
  const headers: string[] = [];
  for (let c = 1; c <= ws.columnCount; c++) {
    headers.push(String(ws.getRow(1).getCell(c).value ?? '').trim());
  }
  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = String(ws.getRow(r).getCell(i + 1).value ?? '').trim();
    });
    if (Object.values(obj).some(Boolean)) rows.push(obj);
  }
  return { headers, rows };
}

v1Router.post('/admin/imports/preview', requireAuth, requireRole('admin', 'super_admin'), requirePermission('imports'), upload.single('file'), async (req, res) => {
  if (!req.file) throw Errors.badRequest('MISSING_FILE', 'Upload an XLSX or CSV file.');
  const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const { headers, rows } = await parseUploadBufferToObjects(req.file.buffer, req.file.originalname, req.file.mimetype);
  if (rows.length === 0) throw Errors.badRequest('EMPTY_FILE', 'File contains no data rows.');
  if (rows.length > 10000) throw Errors.badRequest('TOO_MANY_ROWS', 'Maximum 10,000 rows allowed per import.');

  const colMapRaw = typeof req.body.columnMap === 'string' && req.body.columnMap ? JSON.parse(req.body.columnMap) : {};
  const colMap = colMapRaw as Record<string, string>;
  const nameKey = colMap.fullName || headers.find((h) => /name/i.test(h)) || 'Full Name';
  const mobKey = colMap.mobile || headers.find((h) => /full\s*number|mobile|phone|number/i.test(h)) || 'Full Number';
  const schoolKey = colMap.school || headers.find((h) => /school/i.test(h)) || 'School';
  const yearKey = colMap.lastStudyYear || headers.find((h) => /last.*year/i.test(h)) || 'Last Study Year';
  const importType = req.body.importType === 'event_registration' ? 'event_registration' : 'alumni_reference';

  const errors: { row: number; message: string }[] = [];
  let validRows = 0;
  rows.forEach((rec, idx) => {
    const rowNum = idx + 2;
    if (!rec[nameKey]) errors.push({ row: rowNum, message: `Missing ${nameKey}` });
    else if (!rec[mobKey]) errors.push({ row: rowNum, message: `Missing ${mobKey}` });
    else if (importType === 'event_registration' && (!rec[schoolKey] || !/^\d{4}$/.test(rec[yearKey] ?? ''))) {
      errors.push({ row: rowNum, message: 'Event registration requires School and 4-digit Last Study Year' });
    } else validRows++;
  });

  const storagePath = `uploads/${Date.now()}_${req.file.originalname.replace(/[^A-Za-z0-9._-]/g, '_')}`;
  await getSupabaseAdmin().storage.from(env.IMPORTS_BUCKET).upload(storagePath, req.file.buffer, { contentType: req.file.mimetype, upsert: false });

  const { data: batch, error } = await getSupabaseAdmin().from('import_batches').insert({
    import_type: importType,
    file_name: req.file.originalname,
    file_sha256: sha256,
    storage_path: storagePath,
    column_map: { fullName: nameKey, mobile: mobKey, school: schoolKey, lastStudyYear: yearKey },
    total_rows: rows.length,
    valid_rows: validRows,
    error_rows: errors.length,
    errors_json: errors.slice(0, 500),
    status: 'previewed',
    uploaded_by: req.staff!.id,
  }).select('*').single();
  if (error) throw error;
  sendSuccess(res, { batch, headers, sampleErrors: errors.slice(0, 50), sampleRows: rows.slice(0, 5) });
});

v1Router.get('/admin/imports/:id/errors.xlsx', requireAuth, requireRole('admin', 'super_admin'), requirePermission('imports'), async (req, res) => {
  const { data: batch } = await getSupabaseAdmin().from('import_batches').select('file_name, errors_json').eq('id', String(req.params.id)).single();
  if (!batch) throw Errors.notFound('Import batch not found');
  const errs = (Array.isArray(batch.errors_json) ? batch.errors_json : []) as { row: number; message: string }[];
  const buf = await buildExportBuffer('Import Errors', [{ key: 'row', label: 'Row Number' }, { key: 'message', label: 'Validation Error' }], errs, 'xlsx');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="import-errors-${String(req.params.id).slice(0, 8)}.xlsx"`);
  res.send(buf);
});

v1Router.post('/admin/imports/:id/commit', requireAuth, requireRole('admin', 'super_admin'), requirePermission('imports'), async (req, res) => {
  const admin = getSupabaseAdmin();
  const { data: batch } = await admin.from('import_batches').select('*').eq('id', String(req.params.id)).single();
  if (!batch || batch.status !== 'previewed') throw Errors.badRequest('INVALID_BATCH', 'Import batch not found or already processed.');
  if (!batch.storage_path) throw Errors.badRequest('MISSING_STORAGE', 'Uploaded file missing from storage.');

  const { data: blob, error: dlErr } = await admin.storage.from(env.IMPORTS_BUCKET).download(batch.storage_path);
  if (dlErr || !blob) throw Errors.badRequest('DOWNLOAD_FAILED', 'Could not read staged import file.');
  const { rows } = await parseUploadBufferToObjects(Buffer.from(await blob.arrayBuffer()), String(batch.file_name));
  const cm = (batch.column_map ?? {}) as Record<string, string>;
  const nameKey = cm.fullName || 'Full Name';
  const mobKey = cm.mobile || 'Full Number';
  const schoolKey = cm.school || 'School';
  const yearKey = cm.lastStudyYear || 'Last Study Year';

  let committed = 0;
  let skipped = 0;
  if (batch.import_type === 'event_registration') {
    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      const fullName = trimCollapseSpaces(raw[nameKey] ?? '');
      const year = Number(raw[yearKey]);
      if (!fullName || !raw[mobKey] || !raw[schoolKey] || !Number.isInteger(year) || year < 1930 || year > 2026) {
        skipped++;
        continue;
      }
      try {
        await createRegistration({
          fullName,
          mobile: raw[mobKey],
          schoolId: null,
          schoolOtherText: raw[schoolKey],
          lastStudyYear: year,
          village: trimCollapseSpaces(raw['Village'] || '') || null,
          currentAddress: trimCollapseSpaces(raw['Current Address'] || raw['Current City'] || raw['Village'] || 'Not specified'),
          occupation: trimCollapseSpaces(raw['Occupation'] || raw['Current Occupation / Job / Business'] || '') || null,
          selectedMealCodes: [],
          channel: 'web',
          confirmDistinctFromDuplicate: false,
          email: '',
        }, {
          idempotencyKey: `imp:${batch.id}:r${i + 2}`,
          staff: req.staff,
          requestId: String(req.requestId ?? 'import'),
          ip: req.ip,
        });
        committed++;
      } catch {
        skipped++;
      }
    }
  } else {
    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      const fullName = trimCollapseSpaces(raw[nameKey] ?? '');
      if (!fullName) { skipped++; continue; }
      const phone = normalizePhone(raw[mobKey] || raw['Mobile / WhatsApp Number'] || '');
      await admin.from('alumni_master').insert({
        import_batch_id: batch.id,
        source_row_number: i + 2,
        source_file: batch.file_name,
        raw_row: raw,
        full_name_raw: fullName,
        full_name_norm: normalizeNameForMatch(fullName),
        mobile_raw: raw[mobKey] || null,
        mobile_e164: phone.e164,
        school_raw: raw[schoolKey] || null,
        last_study_year_raw: raw[yearKey] || null,
        year_of_birth_raw: raw['Year of Birth'] || null,
      });
      committed++;
    }
  }

  const targetTable = batch.import_type === 'event_registration' ? 'event_registrations' : 'alumni_master';
  await admin.from('import_batches').update({ status: 'committed', approved_by: req.staff!.id, committed_at: new Date().toISOString(), valid_rows: committed }).eq('id', batch.id);
  await admin.from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'import.commit', target_table: 'import_batches', target_id: String(batch.id), after_data: { committed, skipped, targetTable }, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  sendSuccess(res, { batchId: batch.id, committedRows: committed, skippedRows: skipped, targetTable });
});

// 11. Eight Exports (XLSX / CSV, formula-safe, audited)
v1Router.post('/admin/exports', requireAuth, requireRole('admin', 'super_admin'), requirePermission('exports'), validateBody(ExportRequestSchema), async (req, res) => {
  const admin = getSupabaseAdmin();
  const { exportType, format, schoolId, dateFrom, dateTo, columns } = req.body as {
    exportType: string; format: 'xlsx' | 'csv'; schoolId?: string; dateFrom?: string; dateTo?: string; columns?: string[];
  };

  const regs = await fetchAllRows<Record<string, unknown>>((from, to) => {
    let regsQ = admin
      .from('event_registrations')
      .select('id, registration_id, full_name, mobile_e164, mobile_verified, whatsapp_e164, school_id, school_other_text, last_study_year, birth_place, current_city, current_address, year_of_birth, qualification, occupation, email, additional_note, source, status, duplicate_review_status, created_at, schools(name_gu, name_en)')
      .order('id', { ascending: true });
    if (schoolId) regsQ = regsQ.eq('school_id', schoolId);
    if (dateFrom) regsQ = regsQ.gte('created_at', `${dateFrom}T00:00:00Z`);
    if (dateTo) regsQ = regsQ.lte('created_at', `${dateTo}T23:59:59Z`);
    return regsQ.range(from, to);
  });

  let headers = [
    { key: 'registration_id', label: 'Registration ID' },
    { key: 'full_name', label: 'Full Name' },
    { key: 'mobile_e164', label: 'Mobile' },
    { key: 'school', label: 'School' },
    { key: 'last_study_year', label: 'Last Study Year' },
    { key: 'current_address', label: 'Current Address' },
    { key: 'occupation', label: 'Current Occupation' },
    { key: 'current_city', label: 'Current City' },
    { key: 'source', label: 'Source' },
    { key: 'status', label: 'Status' },
    { key: 'created_at', label: 'Created At' },
  ];
  let rows: Record<string, unknown>[] = regs.map((r) => ({
    ...r,
    school: (r.schools as { name_gu?: string } | null)?.name_gu ?? r.school_other_text ?? '',
  }));

  if (exportType === 'day1_attendance' || exportType === 'day2_attendance') {
    const dt = exportType === 'day1_attendance' ? env.EVENT_DAY_1 : env.EVENT_DAY_2;
    const att = await fetchAllRows<Record<string, unknown>>((from, to) =>
      admin
        .from('attendance')
        .select('*, event_registrations(registration_id, full_name, last_study_year)')
        .eq('event_date', dt)
        .order('id', { ascending: true })
        .range(from, to),
    );
    headers = [
      { key: 'reg_code', label: 'Registration ID' },
      { key: 'full_name', label: 'Full Name' },
      { key: 'event_date', label: 'Event Date' },
      { key: 'check_in_time', label: 'Check-in Time' },
      { key: 'scan_method', label: 'Method' },
      { key: 'status', label: 'Status' },
      { key: 'correction_reason', label: 'Correction Reason' },
    ];
    rows = att.map((a) => ({
      ...a,
      reg_code: (a.event_registrations as { registration_id?: string } | null)?.registration_id ?? '',
      full_name: (a.event_registrations as { full_name?: string } | null)?.full_name ?? '',
    }));
  } else if (exportType === 'not_attended') {
    const att = await fetchAllRows<{ registration_id: string }>((from, to) =>
      admin
        .from('attendance')
        .select('registration_id')
        .eq('status', 'checked_in')
        .order('id', { ascending: true })
        .range(from, to),
    );
    const attendedSet = new Set(att.map((a) => a.registration_id));
    rows = rows.filter((r) => !attendedSet.has(String(r.id)));
  } else if (exportType === 'school_wise') {
    const att = await fetchAllRows<{ registration_id: string; event_date: string; status: string }>((from, to) =>
      admin
        .from('attendance')
        .select('registration_id, event_date, status')
        .eq('status', 'checked_in')
        .order('id', { ascending: true })
        .range(from, to),
    );
    const summary = buildSchoolWiseSummary(
      rows.map((r) => ({ id: String(r.id), school: String(r.school), status: String(r.status) })),
      att.map((a) => ({ registration_id: String(a.registration_id), event_date: String(a.event_date), status: String(a.status) })),
      env.EVENT_DAY_1,
      env.EVENT_DAY_2,
    );
    headers = [
      { key: 'school', label: 'School / Institute' },
      { key: 'registrations', label: 'Registrations' },
      { key: 'day1Attended', label: 'Day 1 Attended' },
      { key: 'day2Attended', label: 'Day 2 Attended' },
      { key: 'bothDays', label: 'Both Days' },
    ];
    rows = summary;
  } else if (exportType === 'custom') {
    headers = resolveCustomExportColumns(columns);
  } else if (exportType === 'duplicate_review') {
    const { data: dups } = await admin.from('duplicate_logs').select('*').order('created_at', { ascending: false });
    headers = [
      { key: 'id', label: 'Log ID' }, { key: 'registration_id', label: 'Registration UUID' },
      { key: 'match_score', label: 'Score' }, { key: 'status', label: 'Status' },
      { key: 'decision_note', label: 'Note' }, { key: 'reviewed_at', label: 'Reviewed At' },
    ];
    rows = dups ?? [];
  }

  const buffer = await buildExportBuffer(exportType, headers, rows, format);
  await admin.from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'export.download', target_table: 'exports', target_id: exportType, after_data: { format, rowCount: rows.length }, request_id: req.requestId, ip_hash: hashIp(req.ip) });

  res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="amrut-${exportType}.${format}"`);
  res.send(buffer);
});

// 12. Excel Sync Queue, Retry, Reconciliation & Download
v1Router.get('/admin/sync/jobs', requireAuth, requireRole('admin', 'super_admin'), async (_req, res) => {
  const admin = getSupabaseAdmin();
  const [{ data: jobs }, { data: latest }] = await Promise.all([
    admin.from('sync_jobs').select('*').order('created_at', { ascending: false }).limit(100),
    admin.from('system_settings').select('value').eq('key', 'master_excel_latest').single(),
  ]);
  sendSuccess(res, { jobs: jobs ?? [], latestSnapshot: latest?.value ?? null });
});

v1Router.post('/admin/sync/jobs/:id/retry', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const { data, error } = await getSupabaseAdmin()
    .from('sync_jobs')
    .update({ status: 'pending', next_retry_at: new Date().toISOString(), last_error: null, lease_owner: null, lease_expires_at: null })
    .eq('id', String(req.params.id))
    .select('*')
    .single();
  if (error || !data) throw Errors.notFound('Sync job not found');
  sendSuccess(res, data);
});

v1Router.post('/admin/sync/reconcile', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const result = await reconcileAndCompletePending(`manual-${req.staff!.id.slice(0, 8)}`);
  await getSupabaseAdmin().from('audit_logs').insert({ actor_id: req.staff!.id, actor_role: req.staff!.role, action: 'sync.reconcile', target_table: 'master_excel', target_id: result.versionKey, after_data: result, request_id: req.requestId, ip_hash: hashIp(req.ip) });
  sendSuccess(res, result);
});

v1Router.get('/admin/sync/master/download', requireAuth, requireRole('admin', 'super_admin'), requirePermission('exports'), async (_req, res) => {
  const admin = getSupabaseAdmin();
  const { data: latest } = await admin.from('system_settings').select('value').eq('key', 'master_excel_latest').single();
  const ptr = latest?.value as { versionKey?: string; bucket?: string } | null;
  if (!ptr?.versionKey) throw Errors.notFound('No master workbook snapshot generated yet — run Reconcile first.');
  const { data, error } = await admin.storage.from(ptr.bucket ?? env.SYNC_STORAGE_BUCKET).createSignedUrl(ptr.versionKey, 300);
  if (error || !data?.signedUrl) throw Errors.serviceUnavailable('Could not generate signed workbook download link.');
  sendSuccess(res, { url: data.signedUrl, expiresInSeconds: 300, versionKey: ptr.versionKey });
});

// 13. Audit Logs
v1Router.get('/admin/audit', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const action = String(req.query.action ?? '').trim();
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
  let q = getSupabaseAdmin().from('audit_logs').select('*').order('created_at', { ascending: false }).limit(limit);
  if (action) q = q.ilike('action', `%${action}%`);
  const { data, error } = await q;
  if (error) throw error;
  sendSuccess(res, data ?? []);
});

// 14. Pre-registered Alumni Mobile Quick Check-in (Public toggleable + Staff always allowed)
async function assertQuickCheckInAllowed(staff: Express.Request['staff']): Promise<Record<string, unknown>> {
  const { data: cfgRow } = await getSupabaseAdmin().from('system_settings').select('value').eq('key', 'event_config').single();
  const cfg = (cfgRow?.value as Record<string, unknown> | undefined) ?? {};
  if (!staff && cfg.selfCheckInByMobileEnabled === false) {
    throw Errors.forbidden('Self check-in by mobile is currently disabled. Please visit a volunteer counter.');
  }
  return cfg;
}

v1Router.post(
  '/quick-checkin/lookup',
  rateLimit('quick_checkin_lookup', 40, 60),
  optionalAuth,
  validateBody(QuickCheckInLookupSchema),
  async (req, res) => {
    await assertQuickCheckInAllowed(req.staff);
    const admin = getSupabaseAdmin();
    const { mobile } = req.body as { mobile: string };
    const phone = normalizePhone(mobile);
    if (!phone.e164) {
      throw Errors.badRequest('INVALID_PHONE', 'Enter a valid mobile number', 'માન્ય મોબાઇલ નંબર દાખલ કરો.');
    }

    const activeEventDate = resolveEventDate(env.EVENT_DAY_1, env.EVENT_DAY_2);
    const [{ data: regs }, { data: alumRows }, mealMeta] = await Promise.all([
      admin
        .from('event_registrations')
        .select('id, registration_id, full_name, mobile_e164, school_id, school_other_text, last_study_year, village, current_city, status, matched_alumni_id, schools(name_gu, name_en), attendance(event_date, status, check_in_time)')
        .eq('mobile_e164', phone.e164)
        .neq('status', 'deactivated'),
      admin
        .from('alumni_master')
        .select('id, full_name_raw, mobile_e164, school_id, school_raw, last_study_year_num, current_city_raw, schools(name_gu, name_en)')
        .eq('mobile_e164', phone.e164),
      loadMealCatalogAndConfig().catch(() => ({ mealTypes: [], mealConfig: DEFAULT_MEAL_CONFIG })),
    ]);

    const regIds = (regs ?? []).map((r) => String(r.id));
    const selByReg = new Map<string, string[]>();
    const selQtyByReg = new Map<string, Record<string, number>>();
    const hasSelSet = new Set<string>();
    if (regIds.length > 0) {
      const { data: selRows } = await admin
        .from('meal_selections')
        .select('registration_id, selected, requested_qty, meal_types(code, sort_order)')
        .in('registration_id', regIds);
      const temp = new Map<string, { code: string; qty: number; sort: number }[]>();
      for (const s of selRows ?? []) {
        const rid = String(s.registration_id);
        hasSelSet.add(rid);
        const mt = s.meal_types as { code?: string; sort_order?: number } | null;
        if (s.selected && mt?.code) {
          const arr = temp.get(rid) ?? [];
          arr.push({ code: String(mt.code), qty: Math.max(1, Number((s as { requested_qty?: number | null }).requested_qty ?? 1)), sort: Number(mt.sort_order ?? 0) });
          temp.set(rid, arr);
        }
      }
      for (const [rid, arr] of temp) {
        const sorted = arr.sort((a, b) => a.sort - b.sort);
        selByReg.set(rid, sorted.map((x) => x.code));
        const qmap: Record<string, number> = {};
        for (const x of sorted) qmap[x.code] = x.qty;
        selQtyByReg.set(rid, qmap);
      }
    }
    const isStaffAdmin = req.staff?.role === 'admin' || req.staff?.role === 'super_admin';

    const promotedAlumniIds = new Set(
      (regs ?? []).map((r) => r.matched_alumni_id).filter(Boolean).map(String),
    );

    const matches = [
      ...(regs ?? []).map((r) => {
        const rid = String(r.id);
        const atts = (r.attendance as { event_date: string; status: string; check_in_time: string }[]) ?? [];
        const activeAtt = atts.filter((a) => a.status === 'checked_in');
        const d1 = activeAtt.some((a) => a.event_date === env.EVENT_DAY_1);
        const d2 = activeAtt.some((a) => a.event_date === env.EVENT_DAY_2);
        const todayAtt = activeAtt[0] ?? null;
        const hasMealSelections = hasSelSet.has(rid);
        const editCheck = isMealSelectionEditingAllowed(mealMeta.mealConfig, hasMealSelections, isStaffAdmin);
        return {
          kind: 'registered' as const,
          id: rid,
          registrationId: String(r.registration_id),
          fullName: String(r.full_name),
          maskedMobile: maskPhone(String(r.mobile_e164)),
          schoolNameGu: (r.schools as { name_gu?: string } | null)?.name_gu ?? r.school_other_text ?? '',
          schoolNameEn: (r.schools as { name_en?: string } | null)?.name_en ?? r.school_other_text ?? '',
          lastStudyYear: r.last_study_year as number | null,
          village: (r as { village?: string | null }).village ?? (r.current_city as string | null) ?? null,
          missingSchool: !r.school_id && !r.school_other_text,
          missingYear: r.last_study_year === null,
          checkedIn: activeAtt.length > 0,
          day1CheckedIn: d1,
          day2CheckedIn: d2,
          alreadyCheckedInToday: activeAtt.length > 0,
          checkedInTime: todayAtt?.check_in_time ?? null,
          hasMealSelections,
          selectedMealCodes: selByReg.get(rid) ?? [],
          selectedMealQuantities: selQtyByReg.get(rid) ?? {},
          mealEditsAllowed: editCheck.allowed,
          mealEditLockReason: editCheck.reason ?? null,
        };
      }),
      ...(alumRows ?? [])
        .filter((a) => !promotedAlumniIds.has(String(a.id)))
        .map((a) => {
          const editCheck = isMealSelectionEditingAllowed(mealMeta.mealConfig, false, isStaffAdmin);
          return {
            kind: 'preregistered' as const,
            id: String(a.id),
            registrationId: null,
            fullName: String(a.full_name_raw),
            maskedMobile: maskPhone(String(a.mobile_e164)),
            schoolNameGu: (a.schools as { name_gu?: string } | null)?.name_gu ?? a.school_raw ?? '',
            schoolNameEn: (a.schools as { name_en?: string } | null)?.name_en ?? a.school_raw ?? '',
            lastStudyYear: a.last_study_year_num as number | null,
            village: (a.current_city_raw as string | null) ?? null,
            missingSchool: !a.school_id && !a.school_raw,
            missingYear: a.last_study_year_num === null,
            day1CheckedIn: false,
            day2CheckedIn: false,
            alreadyCheckedInToday: false,
            checkedInTime: null,
            hasMealSelections: false,
            selectedMealCodes: [] as string[],
            selectedMealQuantities: {} as Record<string, number>,
            mealEditsAllowed: editCheck.allowed,
            mealEditLockReason: editCheck.reason ?? null,
          };
        }),
    ];

    sendSuccess(res, {
      activeEventDate,
      day1Date: env.EVENT_DAY_1,
      day2Date: env.EVENT_DAY_2,
      mealTypes: mealMeta.mealTypes.length > 0 ? mealMeta.mealTypes : CANONICAL_MEAL_TYPES,
      mealConfig: mealMeta.mealConfig,
      mealCopy: MEAL_COPY,
      matches,
    });
  },
);

v1Router.post(
  '/quick-checkin/confirm',
  rateLimit('quick_checkin_confirm', 30, 60),
  optionalAuth,
  validateBody(QuickCheckInConfirmSchema),
  async (req, res) => {
    const cfg = await assertQuickCheckInAllowed(req.staff);
    const admin = getSupabaseAdmin();
    const { kind, id, mode, eventDate, overrideSchoolId, overrideYear, selectedMealCodes, mealSelections, mealSelectionsSubmitted } = req.body as {
      kind: 'registered' | 'preregistered';
      id: string;
      mode: 'pass_only' | 'check_in';
      eventDate?: string;
      overrideSchoolId?: string | null;
      overrideYear?: number | null;
      selectedMealCodes?: string[];
      mealSelections?: { mealCode: string; quantity: number }[];
      mealSelectionsSubmitted?: boolean;
    };
    const activeDate = resolveEventDate(env.EVENT_DAY_1, env.EVENT_DAY_2, eventDate);
    if (mode === 'check_in' && !req.staff) {
      throw Errors.forbidden('Staff login required to mark attendance.');
    }
    // CRITICAL: ONLY explicit mode === 'check_in' (from Volunteer/Admin panel) marks attendance!
    // Public /attend and Flutter Student mode ALWAYS send mode: 'pass_only' so a logged-in
    // Admin cookie or Volunteer session in the same browser/phone NEVER auto-marks attendance!
    const shouldMarkAttendance = mode === 'check_in' && Boolean(req.staff);
    const scanMethod = shouldMarkAttendance ? 'volunteer_mobile_checkin' : 'self_mobile_checkin';
    const actorRole = req.staff?.role ?? 'student_self';

    let regUuid = id;
    let regCode = '';
    let promoted = false;
    let qrUrl = '';
    let attendanceMarked = false;
    let savedMealCodes: string[] = [];
    let savedMealQuantities: Record<string, number> = {};

    if (!shouldMarkAttendance) {
      // Public self-service flow: atomically promote (preserving existing ID/QR) + save meals WITH qty BEFORE returning QR!
      // Attendance stays PENDING until a volunteer scans the QR or clicks Check In!
      const { mealConfig } = await loadMealCatalogAndConfig();
      const normalizedMeals = resolveRequestedMealItems(selectedMealCodes, mealSelections, mealConfig.maxQtyPerMeal);
      if (kind === 'preregistered') {
        const opaqueToken = generateOpaqueQrToken();
        const prefix = String(cfg.registrationPrefix ?? env.REGISTRATION_ID_PREFIX);
        const { data: rpcRes, error } = await admin.rpc('promote_alumni_with_meal_qtys', {
          p_alumni_id: id,
          p_meal_items: normalizedMeals.items,
          p_token_hash: hashQrToken(opaqueToken),
          p_token_encrypted: encryptQrToken(opaqueToken),
          p_prefix: prefix,
          p_actor_id: req.staff?.id ?? null,
          p_actor_role: actorRole,
          p_source: 'quick_checkin_pass',
          p_override_school_id: overrideSchoolId ?? null,
          p_override_year: overrideYear ?? null,
          p_request_id: req.requestId,
          p_ip_hash: hashIp(req.ip),
        });
        if (error) throw mapMealRpcError(error);
        if (rpcRes?.outcome === 'not_found') throw Errors.notFound('Pre-registered record not found');
        regUuid = String(rpcRes.id);
        regCode = String(rpcRes.registration_id);
        promoted = Boolean(rpcRes.promoted);
        savedMealCodes = Array.isArray(rpcRes.selected_codes) ? (rpcRes.selected_codes as string[]) : normalizedMeals.selectedCodes;
        savedMealQuantities = (rpcRes.selected_quantities && typeof rpcRes.selected_quantities === 'object')
          ? (rpcRes.selected_quantities as Record<string, number>)
          : normalizedMeals.quantities;
        if (promoted) qrUrl = buildQrVerificationUrl(opaqueToken);
      } else {
        const existingReg = await getRegistrationByIdOrCode(id);
        if (existingReg.status === 'deactivated') {
          throw Errors.forbidden('Registration is deactivated');
        }
        regCode = String(existingReg.registration_id);

        if (mealSelectionsSubmitted || selectedMealCodes !== undefined || mealSelections !== undefined) {
          const { data: mealRes, error: mealErr } = await admin.rpc('save_meal_selection_quantities', {
            p_registration_uuid: existingReg.id,
            p_meal_items: normalizedMeals.items,
            p_actor_id: req.staff?.id ?? null,
            p_actor_role: actorRole,
            p_source: 'quick_checkin_pass',
            p_request_id: req.requestId,
            p_ip_hash: hashIp(req.ip),
          });
          if (mealErr) throw mapMealRpcError(mealErr);
          if (mealRes?.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');
          savedMealCodes = Array.isArray(mealRes?.selected_codes) ? (mealRes.selected_codes as string[]) : normalizedMeals.selectedCodes;
          savedMealQuantities = (mealRes?.selected_quantities && typeof mealRes.selected_quantities === 'object')
            ? (mealRes.selected_quantities as Record<string, number>)
            : normalizedMeals.quantities;
        }
      }
    } else if (kind === 'preregistered') {
      // Authenticated Volunteer/Admin: promote AND mark attendance immediately in 1 click
      const opaqueToken = generateOpaqueQrToken();
      const prefix = String(cfg.registrationPrefix ?? env.REGISTRATION_ID_PREFIX);
      const { data: rpcRes, error } = await admin.rpc('promote_and_check_in_alumni', {
        p_alumni_id: id,
        p_event_date: activeDate,
        p_token_hash: hashQrToken(opaqueToken),
        p_token_encrypted: encryptQrToken(opaqueToken),
        p_prefix: prefix,
        p_scan_method: scanMethod,
        p_counter_id: req.staff?.assignedCounterId ?? null,
        p_operator_id: req.staff?.id ?? null,
        p_actor_role: actorRole,
        p_override_school_id: overrideSchoolId ?? null,
        p_override_year: overrideYear ?? null,
        p_request_id: req.requestId,
        p_ip_hash: hashIp(req.ip),
      });
      if (error) throw error;
      if (rpcRes.outcome === 'not_found') throw Errors.notFound('Pre-registered record not found');
      if (rpcRes.outcome === 'already_checked_in') {
        throw Errors.conflict(
          'ALREADY_CHECKED_IN',
          `Already checked in for ${activeDate}.`,
          `${activeDate} માટે પહેલેથી હાજરી નોંધાઈ ગઈ છે.`,
          rpcRes,
        );
      }
      regUuid = String(rpcRes.id);
      regCode = String(rpcRes.registration_id);
      promoted = Boolean(rpcRes.promoted);
      qrUrl = promoted ? buildQrVerificationUrl(opaqueToken) : '';
      attendanceMarked = true;
    } else {
      // Authenticated Volunteer/Admin: mark existing registration checked in
      const { data: rpcRes, error } = await admin.rpc('record_check_in', {
        p_registration_uuid: id,
        p_event_date: activeDate,
        p_counter_id: req.staff?.assignedCounterId ?? null,
        p_operator_id: req.staff?.id ?? null,
        p_actor_role: actorRole,
        p_scan_method: scanMethod,
        p_offline_sheet_ref: null,
        p_request_id: req.requestId,
        p_ip_hash: hashIp(req.ip),
      });
      if (error) throw error;
      if (rpcRes.outcome === 'not_found') throw Errors.notFound('Registration not found');
      if (rpcRes.outcome === 'deactivated') throw Errors.forbidden('Registration is deactivated');
      if (rpcRes.outcome === 'already_checked_in') {
        throw Errors.conflict(
          'ALREADY_CHECKED_IN',
          `Already checked in for ${activeDate}.`,
          `${activeDate} માટે પહેલેથી હાજરી નોંધાઈ ગઈ છે.`,
          rpcRes,
        );
      }
      regCode = String(rpcRes.registration_id);
      attendanceMarked = true;
    }

    // Fetch active QR + full name + real attendance state for confirmation pass
    const reg = await getRegistrationByIdOrCode(regUuid);
    if (!qrUrl) {
      const activeQr = ((reg.qr_tokens as { status: string; token_encrypted: string | null }[]) ?? [])
        .find((q) => q.status === 'active');
      if (activeQr?.token_encrypted) qrUrl = buildQrVerificationUrl(decryptQrToken(activeQr.token_encrypted));
    }
    const atts = (reg.attendance as { event_date: string; status: string }[]) ?? [];
    const day1CheckedIn = atts.some((a) => a.event_date === env.EVENT_DAY_1 && a.status === 'checked_in');
    const day2CheckedIn = atts.some((a) => a.event_date === env.EVENT_DAY_2 && a.status === 'checked_in');

    // Lazy import to avoid circularity
    const { signCapabilityToken } = await import('../../utils/qr-crypto.js');
    if (savedMealCodes.length === 0 && !mealSelectionsSubmitted && selectedMealCodes === undefined && mealSelections === undefined) {
      const mealState = await loadRegistrationMeals(regUuid, req.staff?.id, req.staff?.role).catch(() => null);
      savedMealCodes = mealState?.selectedMealCodes ?? [];
      savedMealQuantities = mealState?.selectedMealQuantities ?? {};
    }
    sendSuccess(res, {
      id: regUuid,
      registrationId: regCode || String(reg.registration_id),
      fullName: String(reg.full_name),
      schoolNameGu: (reg.schools as { name_gu?: string } | null)?.name_gu ?? reg.school_other_text ?? '',
      lastStudyYear: reg.last_study_year as number | null,
      eventDate: activeDate,
      promoted,
      attendanceMarked,
      day1CheckedIn,
      day2CheckedIn,
      selectedMealCodes: savedMealCodes,
      selectedMealQuantities: savedMealQuantities,
      qrPayloadUrl: qrUrl,
      capabilityToken: signCapabilityToken(regUuid),
    }, shouldMarkAttendance ? 201 : 200);
  },
);

// 15. Admin Pre-registered Alumni Reference Directory (all 1,422 rows)
v1Router.get('/admin/alumni', requireAuth, requireRole('admin', 'super_admin'), async (req, res) => {
  const admin = getSupabaseAdmin();
  const q = String(req.query.q ?? '').trim();
  const schoolId = String(req.query.schoolId ?? '').trim();
  const page = Math.max(1, Number(req.query.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 50)));
  const from = (page - 1) * pageSize;

  let query = admin
    .from('alumni_master')
    .select('id, source_row_number, full_name_raw, mobile_e164, school_id, school_raw, last_study_year_num, current_city_raw, quality_flags, schools(name_gu, name_en)', { count: 'exact' })
    .order('source_row_number', { ascending: true })
    .range(from, from + pageSize - 1);

  if (q) {
    const phone = normalizePhone(q);
    if (phone.e164 && /^\+?[\d\s()-]{6,}$/.test(q)) {
      query = query.eq('mobile_e164', phone.e164);
    } else {
      query = query.or(`full_name_raw.ilike.%${q}%,full_name_norm.ilike.%${normalizeNameForMatch(q)}%`);
    }
  }
  if (schoolId) query = query.eq('school_id', schoolId);

  const { data: rows, count, error } = await query;
  if (error) throw error;

  const ids = (rows ?? []).map((r) => r.id);
  const promotedMap = new Map<string, { regUuid: string; regCode: string; d1: boolean; d2: boolean }>();
  if (ids.length > 0) {
    const { data: promoted } = await admin
      .from('event_registrations')
      .select('id, registration_id, matched_alumni_id, attendance(event_date, status)')
      .in('matched_alumni_id', ids)
      .neq('status', 'deactivated');
    for (const p of promoted ?? []) {
      const atts = (p.attendance as { event_date: string; status: string }[]) ?? [];
      promotedMap.set(String(p.matched_alumni_id), {
        regUuid: String(p.id),
        regCode: String(p.registration_id),
        d1: atts.some((a) => a.event_date === env.EVENT_DAY_1 && a.status === 'checked_in'),
        d2: atts.some((a) => a.event_date === env.EVENT_DAY_2 && a.status === 'checked_in'),
      });
    }
  }

  sendSuccess(
    res,
    (rows ?? []).map((r) => ({
      ...r,
      promoted: promotedMap.get(String(r.id)) ?? null,
    })),
    200,
    { page, pageSize, total: count ?? 0 },
  );
});
