import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { normalizePhone, maskPhone, isValidRegistrationPhone } from '../utils/phone.js';
import { normalizeNameForMatch, trimCollapseSpaces } from '../utils/normalize.js';
import { mapMealRpcError, normalizeMealConfig, resolveRequestedMealItems } from '../utils/meals.js';
import {
  deriveOverallDuplicateStatus,
  mergeAndScoreCandidates,
  shouldPromptDuplicateConfirmation,
} from '../utils/duplicate.js';
import {
  buildQrVerificationUrl,
  decryptQrToken,
  encryptQrToken,
  generateOpaqueQrToken,
  hashIp,
  hashQrToken,
  renderQrSvg,
  signCapabilityToken,
  verifyCapabilityToken,
} from '../utils/qr-crypto.js';
import { Errors } from '../utils/errors.js';
import { renderIdCardsPdf } from '../integrations/pdf/pdf-renderer.js';
import type { CardLayoutConfig } from '../integrations/pdf/id-card-template.js';
import type { AuthStaff } from '../middleware/index.js';
import type { z } from 'zod';
import type { RegistrationInputSchema, RegistrationUpdateSchema } from '../validators/schemas.js';

type RegistrationInput = z.infer<typeof RegistrationInputSchema>;
type RegistrationUpdate = z.infer<typeof RegistrationUpdateSchema>;

export async function lookupAlumniReference(mobileRaw: string, fullName?: string) {
  const admin = getSupabaseAdmin();
  const phone = normalizePhone(mobileRaw);
  if (!phone.e164) return [];

  const { data, error } = await admin
    .from('alumni_master')
    .select('id, full_name_raw, mobile_e164, school_id, school_raw, last_study_year_num, year_of_birth_num, birth_place_raw, current_city_raw, qualification_raw, occupation_raw')
    .eq('mobile_e164', phone.e164)
    .limit(10);
  if (error) throw error;

  return (data ?? []).map((row) => ({
    alumniId: row.id,
    fullName: row.full_name_raw,
    maskedMobile: maskPhone(row.mobile_e164),
    schoolId: row.school_id,
    schoolRaw: row.school_raw,
    lastStudyYear: row.last_study_year_num,
    yearOfBirth: row.year_of_birth_num,
    birthPlace: row.birth_place_raw,
    currentCity: row.current_city_raw,
    qualification: row.qualification_raw,
    occupation: row.occupation_raw,
    // Explicitly clarify reference status!
    isEventRegistered: false,
    nameMatchHint: fullName ? normalizeNameForMatch(row.full_name_raw) === normalizeNameForMatch(fullName) : undefined,
  }));
}

export async function createRegistration(
  input: RegistrationInput,
  opts: {
    idempotencyKey?: string;
    staff?: AuthStaff;
    requestId: string;
    ip?: string;
  },
) {
  const admin = getSupabaseAdmin();

  // Check idempotency_key FIRST so double-taps / network retries replay cleanly
  // instead of tripping the duplicate-person 409 warning!
  if (opts.idempotencyKey && opts.idempotencyKey.trim()) {
    const { data: existingIdem } = await admin
      .from('event_registrations')
      .select('id, registration_id, status, duplicate_review_status, mobile_verified, village, current_address, occupation, qr_tokens(status, token_encrypted), meal_selections(selected, requested_qty, meal_types(code, sort_order))')
      .eq('idempotency_key', opts.idempotencyKey.trim())
      .maybeSingle();
    if (existingIdem) {
      const activeQr = ((existingIdem.qr_tokens as { status: string; token_encrypted: string | null }[]) ?? [])
        .find((q) => q.status === 'active');
      const qrToken = activeQr?.token_encrypted ? decryptQrToken(activeQr.token_encrypted) : '';
      const rawSelRows = ((existingIdem.meal_selections as { selected: boolean; requested_qty?: number | null; meal_types?: { code?: string; sort_order?: number } | null }[]) ?? [])
        .filter((s) => s.selected && s.meal_types?.code)
        .sort((a, b) => (a.meal_types?.sort_order ?? 0) - (b.meal_types?.sort_order ?? 0));
      const selRows = rawSelRows.map((s) => String(s.meal_types!.code));
      const selQtys: Record<string, number> = {};
      for (const s of rawSelRows) selQtys[String(s.meal_types!.code)] = Math.max(1, Number(s.requested_qty ?? 1));
      return {
        id: String(existingIdem.id),
        registrationId: String(existingIdem.registration_id),
        status: String(existingIdem.status),
        duplicateReviewStatus: String(existingIdem.duplicate_review_status),
        replayed: true,
        mobileVerified: Boolean(existingIdem.mobile_verified),
        village: (existingIdem.village as string | null) ?? null,
        currentAddress: (existingIdem.current_address as string | null) ?? null,
        occupation: (existingIdem.occupation as string | null) ?? null,
        selectedMealCodes: selRows,
        selectedMealQuantities: selQtys,
        qrPayloadUrl: qrToken ? buildQrVerificationUrl(qrToken) : '',
        capabilityToken: signCapabilityToken(String(existingIdem.id)),
        duplicateWarnings: 0,
      };
    }
  }

  const [{ data: settingsRow }, { data: mealCfgRow }] = await Promise.all([
    admin.from('system_settings').select('value').eq('key', 'event_config').single(),
    admin.from('system_settings').select('value').eq('key', 'meal_config').maybeSingle(),
  ]);
  const cfg = (settingsRow?.value as Record<string, unknown> | undefined) ?? {};
  const mealCfg = normalizeMealConfig(mealCfgRow?.value);
  const requestedMeals = resolveRequestedMealItems(
    input.selectedMealCodes,
    input.mealSelections,
    mealCfg.maxQtyPerMeal,
  );
  const isSelf = !opts.staff;
  if (isSelf && cfg.selfRegistrationOpen === false) {
    throw Errors.badRequest('REGISTRATION_CLOSED', 'Public self-registration is currently closed', 'જાહેર નોંધણી હાલ બંધ છે.');
  }

  const phone = normalizePhone(input.mobile);
  if (!isValidRegistrationPhone(phone)) {
    throw Errors.badRequest(
      'INVALID_PHONE',
      'Please enter a valid 10-digit Indian mobile number (or valid international number with country code).',
      'કૃપા કરીને માન્ય ૧૦ અંકનો ભારતીય મોબાઇલ નંબર (અથવા દેશ કોડ સાથે આંતરરાષ્ટ્રીય નંબર) દાખલ કરો.',
    );
  }

  const currentAddressClean = trimCollapseSpaces(input.currentAddress);
  const occupationClean = input.occupation ? trimCollapseSpaces(input.occupation) : null;
  const villageClean = input.village ? trimCollapseSpaces(input.village) : null;
  const whatsappRaw = input.whatsappSameAsMobile ? input.mobile : (input.whatsapp ?? null);
  const whatsappNorm = whatsappRaw ? normalizePhone(whatsappRaw) : null;
  const fullNameClean = trimCollapseSpaces(input.fullName);
  const fullNameNorm = normalizeNameForMatch(fullNameClean);
  const lastStudyYearVal = input.lastStudyYear ?? null;

  // Determine authoritative source server-side (client can never spoof staff source!)
  const source = opts.staff
    ? opts.staff.role === 'volunteer'
      ? input.channel === 'flutter' ? 'volunteer_flutter' : 'volunteer_web'
      : 'admin_manual'
    : input.channel === 'flutter' ? 'self_flutter' : 'self_web';

  // Fetch possible duplicate candidates by BOTH:
  //  (a) exact normalized mobile (catches shared family phones & repeat mobile entries)
  //  (b) school_id + last_study_year (when year given) OR school_id + full_name_norm (when year is NULL)
  const schoolYearQuery = input.schoolId && lastStudyYearVal !== null
    ? admin
        .from('event_registrations')
        .select('id, registration_id, full_name, mobile_e164, school_id, last_study_year, year_of_birth, status')
        .eq('school_id', input.schoolId)
        .eq('last_study_year', lastStudyYearVal)
        .neq('status', 'deactivated')
        .limit(30)
    : input.schoolId
      ? admin
          .from('event_registrations')
          .select('id, registration_id, full_name, mobile_e164, school_id, last_study_year, year_of_birth, status')
          .eq('school_id', input.schoolId)
          .eq('full_name_norm', fullNameNorm)
          .neq('status', 'deactivated')
          .limit(20)
      : admin
          .from('event_registrations')
          .select('id, registration_id, full_name, mobile_e164, school_id, last_study_year, year_of_birth, status')
          .eq('full_name_norm', fullNameNorm)
          .neq('status', 'deactivated')
          .limit(20);

  const [{ data: existingByPhone }, { data: existingBySchoolYear }, { data: refMatches }] = await Promise.all([
    admin
      .from('event_registrations')
      .select('id, registration_id, full_name, mobile_e164, school_id, school_other_text, last_study_year, year_of_birth, status, schools(name_gu, name_en), attendance(status)')
      .eq('mobile_e164', phone.e164!)
      .neq('status', 'deactivated')
      .order('created_at', { ascending: true })
      .limit(20),
    schoolYearQuery,
    admin
      .from('alumni_master')
      .select('id, full_name_raw, mobile_e164, school_id, last_study_year_num, year_of_birth_num')
      .eq('mobile_e164', phone.e164!)
      .limit(20),
  ]);

  const subject = {
    fullName: fullNameClean,
    mobileE164: phone.e164,
    schoolId: input.schoolId ?? null,
    lastStudyYear: lastStudyYearVal,
    yearOfBirth: input.yearOfBirth ?? null,
  };

  const toRegCand = (r: { id: string; registration_id: string; full_name: string; mobile_e164: string; school_id: string | null; last_study_year: number | null; year_of_birth: number | null }) => ({
    id: r.id,
    kind: 'event_registration' as const,
    registrationId: r.registration_id,
    fullName: r.full_name,
    mobileE164: r.mobile_e164,
    schoolId: r.school_id,
    lastStudyYear: r.last_study_year,
    yearOfBirth: r.year_of_birth,
  });

  const scored = mergeAndScoreCandidates(subject, [
    (existingByPhone ?? []).map(toRegCand),
    (existingBySchoolYear ?? []).map(toRegCand),
    (refMatches ?? []).map((a) => ({
      id: a.id,
      kind: 'alumni_master' as const,
      fullName: a.full_name_raw,
      mobileE164: a.mobile_e164,
      schoolId: a.school_id,
      lastStudyYear: a.last_study_year_num,
      yearOfBirth: a.year_of_birth_num,
    })),
  ]);

  const overallDupStatus = deriveOverallDuplicateStatus(scored);

  // Stop & prompt whenever ANY active event_registration shares this mobile (catches Gujarati vs
  // English names, blank passing year, or "Other" school!) OR a high-confidence match exists.
  // Family members sharing a phone can still proceed by explicitly confirming `confirmDistinctFromDuplicate`.
  const phoneRows = existingByPhone ?? [];
  if (shouldPromptDuplicateConfirmation(scored, phoneRows.length, Boolean(input.confirmDistinctFromDuplicate))) {
    const highMatch = scored.find((s) => s.kind === 'event_registration' && s.status === 'needs_review');
    const seenIds = new Set<string>();
    const existingMatches: {
      id: string;
      registrationId: string;
      fullName: string;
      schoolNameGu: string;
      schoolNameEn: string;
      lastStudyYear: number | null;
      checkedIn: boolean;
    }[] = [];

    for (const r of phoneRows) {
      const rid = String(r.id);
      if (seenIds.has(rid)) continue;
      seenIds.add(rid);
      const sch = r.schools as { name_gu?: string; name_en?: string } | null;
      const atts = (r.attendance as { status?: string }[] | null) ?? [];
      existingMatches.push({
        id: rid,
        registrationId: String(r.registration_id),
        fullName: String(r.full_name),
        schoolNameGu: sch?.name_gu ?? String(r.school_other_text ?? ''),
        schoolNameEn: sch?.name_en ?? String(r.school_other_text ?? ''),
        lastStudyYear: r.last_study_year ?? null,
        checkedIn: atts.some((a) => a.status === 'checked_in'),
      });
    }

    // Fallback when matched purely by highMatch without same phone
    if (existingMatches.length === 0 && highMatch) {
      const matchRow = (existingBySchoolYear ?? []).find((r) => String(r.id) === highMatch.candidateId);
      existingMatches.push({
        id: highMatch.candidateId,
        registrationId: String(highMatch.registrationId ?? matchRow?.registration_id ?? ''),
        fullName: String(matchRow?.full_name ?? ''),
        schoolNameGu: '',
        schoolNameEn: '',
        lastStudyYear: matchRow?.last_study_year ?? null,
        checkedIn: false,
      });
    }

    const primary = existingMatches[0];
    const summaryEn = existingMatches
      .slice(0, 3)
      .map((m) => `${m.registrationId}${m.fullName ? ` (${m.fullName})` : ''}`)
      .join(', ');
    const summaryGu = summaryEn;

    throw Errors.conflict(
      'POSSIBLE_DUPLICATE_FOUND',
      `Already registered with this mobile/details: ${summaryEn}. Open the existing student instead of registering again, or confirm only if this is a different family member.`,
      `આ મોબાઇલ / વિગતો સાથે પહેલેથી નોંધણી મળેલ છે: ${summaryGu}. ફરીથી નવી નોંધણી ન કરો — અગાઉની નોંધણી ખોલો, અથવા પરિવારના અલગ સભ્ય હોવ તો જ પુષ્ટિ કરો.`,
      {
        existingRegistrationId: primary?.registrationId ?? highMatch?.registrationId,
        existingMatches: existingMatches.slice(0, 5),
        score: highMatch?.score ?? scored[0]?.score ?? 45,
        signals: highMatch?.signals ?? scored[0]?.signals ?? { samePhone: true },
      },
    );
  }

  const opaqueToken = generateOpaqueQrToken();
  const tokenHash = hashQrToken(opaqueToken);
  const tokenEnc = encryptQrToken(opaqueToken);
  const prefix = String(cfg.registrationPrefix ?? env.REGISTRATION_ID_PREFIX);

  const dupPayload = scored.map((s) => ({
    candidate_registration_id: s.kind === 'event_registration' ? s.candidateId : '',
    candidate_alumni_id: s.kind === 'alumni_master' ? s.candidateId : '',
    match_score: s.score,
    match_signals: s.signals,
    status: s.status,
  }));

  const { data: rpcRes, error } = await admin.rpc('create_registration_with_meal_qtys', {
    p_full_name: fullNameClean,
    p_full_name_norm: fullNameNorm,
    p_mobile_raw: phone.raw,
    p_mobile_e164: phone.e164,
    p_mobile_verified: false, // OTP disabled => explicitly marked unverified!
    p_whatsapp_raw: whatsappRaw,
    p_whatsapp_e164: whatsappNorm?.e164 ?? null,
    p_school_id: input.schoolId ?? null,
    p_school_other_text: input.schoolOtherText ?? null,
    p_last_study_year: lastStudyYearVal,
    p_village: villageClean,
    p_birth_place: input.birthPlace ?? null,
    p_current_city: input.currentCity || villageClean || null,
    p_current_address: currentAddressClean,
    p_year_of_birth: input.yearOfBirth ?? null,
    p_qualification: input.qualification ?? null,
    p_occupation: occupationClean,
    p_email: input.email || null,
    p_additional_note: input.additionalNote ?? null,
    p_source: source,
    p_idempotency_key: opts.idempotencyKey ?? null,
    p_token_hash: tokenHash,
    p_token_encrypted: tokenEnc,
    p_prefix: prefix,
    p_counter_id: opts.staff?.assignedCounterId ?? null,
    p_created_by: opts.staff?.id ?? null,
    p_actor_role: opts.staff?.role ?? 'student_public',
    p_matched_alumni_id: input.matchedAlumniId ?? null,
    p_request_id: opts.requestId,
    p_ip_hash: hashIp(opts.ip),
    p_duplicate_candidates: dupPayload,
    p_duplicate_review_status: overallDupStatus === 'needs_review' && input.confirmDistinctFromDuplicate
      ? 'possible_match'
      : overallDupStatus,
    p_initial_status: 'confirmed',
    p_meal_items: requestedMeals.items,
  });
  if (error) {
    if (error.message && /MEAL|SELECTION_DEADLINE|SELECTION_EDITS|QUANTITY/.test(error.message)) {
      throw mapMealRpcError(error);
    }
    throw error;
  }

  const regUuid = String(rpcRes.id);
  const regCode = String(rpcRes.registration_id);
  const capabilityToken = signCapabilityToken(regUuid);

  // If replayed, decrypt active token safely so client receives identical pass
  let returnedQr = opaqueToken;
  if (rpcRes.replayed) {
    const { data: activeQr } = await admin
      .from('qr_tokens')
      .select('token_encrypted')
      .eq('registration_id', regUuid)
      .eq('status', 'active')
      .single();
    if (activeQr?.token_encrypted) returnedQr = decryptQrToken(activeQr.token_encrypted);
  }

  return {
    id: regUuid,
    registrationId: regCode,
    status: String(rpcRes.status),
    duplicateReviewStatus: String(rpcRes.duplicate_review_status),
    replayed: Boolean(rpcRes.replayed),
    mobileVerified: false,
    village: villageClean,
    currentAddress: currentAddressClean,
    occupation: occupationClean,
    selectedMealCodes: Array.isArray(rpcRes.selected_codes) ? (rpcRes.selected_codes as string[]) : requestedMeals.selectedCodes,
    selectedMealQuantities: (rpcRes.selected_quantities && typeof rpcRes.selected_quantities === 'object')
      ? (rpcRes.selected_quantities as Record<string, number>)
      : requestedMeals.quantities,
    qrPayloadUrl: buildQrVerificationUrl(returnedQr),
    capabilityToken,
    duplicateWarnings: scored.filter((s) => s.kind === 'event_registration').length,
  };
}

export async function getRegistrationByIdOrCode(idOrCode: string) {
  const admin = getSupabaseAdmin();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrCode);
  const query = admin
    .from('event_registrations')
    .select('*, schools(name_gu, name_en), qr_tokens(id, status, token_encrypted, pdf_storage_path, issued_at), attendance(id, event_date, check_in_time, scan_method, status, counter_id, correction_reason, offline_sheet_ref)');
  const { data, error } = await (isUuid ? query.eq('id', idOrCode) : query.eq('registration_id', idOrCode.toUpperCase())).single();
  if (error || !data) throw Errors.notFound('Registration not found', 'નોંધણી મળી નથી.');
  return data;
}

export async function getProtectedConfirmation(
  idOrCode: string,
  capabilityToken: string | undefined,
  staff: AuthStaff | undefined,
) {
  const reg = await getRegistrationByIdOrCode(idOrCode);
  // TR-FR-027: Registration ID alone NEVER grants access!
  const authorized = Boolean(staff) || verifyCapabilityToken(capabilityToken, String(reg.id));
  if (!authorized) {
    throw Errors.forbidden('Valid ownership token or staff login required to view this pass.');
  }
  const activeQr = (reg.qr_tokens as { id: string; status: string; token_encrypted: string | null }[] ?? [])
    .find((q) => q.status === 'active');
  const qrUrl = activeQr?.token_encrypted ? buildQrVerificationUrl(decryptQrToken(activeQr.token_encrypted)) : null;

  return {
    id: reg.id,
    registrationId: reg.registration_id,
    fullName: reg.full_name,
    schoolNameGu: (reg.schools as { name_gu?: string } | null)?.name_gu ?? reg.school_other_text ?? '',
    schoolNameEn: (reg.schools as { name_en?: string } | null)?.name_en ?? reg.school_other_text ?? '',
    lastStudyYear: reg.last_study_year,
    mobileMasked: maskPhone(reg.mobile_e164),
    mobileVerified: reg.mobile_verified,
    status: reg.status,
    duplicateReviewStatus: reg.duplicate_review_status,
    qrPayloadUrl: qrUrl,
    qrStatus: activeQr?.status ?? 'revoked',
    eventDay1: env.EVENT_DAY_1,
    eventDay2: env.EVENT_DAY_2,
    attendance: reg.attendance ?? [],
  };
}

export async function buildAndCacheSingleIdCardPdf(
  idOrCode: string,
  capabilityToken: string | undefined,
  staff: AuthStaff | undefined,
): Promise<{ buffer: Buffer; filename: string }> {
  const admin = getSupabaseAdmin();
  const reg = await getRegistrationByIdOrCode(idOrCode);
  const authorized = Boolean(staff) || verifyCapabilityToken(capabilityToken, String(reg.id));
  if (!authorized) throw Errors.forbidden('Valid ownership token or staff login required.');

  const activeQr = (reg.qr_tokens as { id: string; status: string; token_encrypted: string | null; pdf_storage_path: string | null }[] ?? [])
    .find((q) => q.status === 'active');
  if (!activeQr?.token_encrypted) throw Errors.badRequest('QR_REVOKED', 'No active QR credential exists for this registration.');

  // R5: Return cached PDF from private Storage if already generated for this active QR token
  const cachePath = activeQr.pdf_storage_path || `${reg.registration_id}/${activeQr.id}.pdf`;
  if (activeQr.pdf_storage_path) {
    const { data: cached } = await admin.storage.from(env.ID_CARDS_BUCKET).download(activeQr.pdf_storage_path);
    if (cached) {
      return { buffer: Buffer.from(await cached.arrayBuffer()), filename: `${reg.registration_id}.pdf` };
    }
  }

  const qrSvg = await renderQrSvg(buildQrVerificationUrl(decryptQrToken(activeQr.token_encrypted)));
  const { data: layoutRow } = await admin.from('system_settings').select('value').eq('key', 'id_card_layout').single();
  const layout = (layoutRow?.value as CardLayoutConfig | undefined) ?? { preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148 };

  const pdfBuffer = await renderIdCardsPdf([{
    registrationId: reg.registration_id,
    fullName: reg.full_name,
    schoolNameGu: (reg.schools as { name_gu?: string } | null)?.name_gu ?? reg.school_other_text ?? '',
    schoolNameEn: (reg.schools as { name_en?: string } | null)?.name_en ?? reg.school_other_text ?? '',
    lastStudyYear: reg.last_study_year,
    qrSvg,
    eventDay1: env.EVENT_DAY_1,
    eventDay2: env.EVENT_DAY_2,
    mobileVerified: Boolean(reg.mobile_verified),
  }], layout, false);

  // Best-effort cache write (never fails the PDF download if storage bucket isn't ready yet)
  const { error: upErr } = await admin.storage.from(env.ID_CARDS_BUCKET).upload(cachePath, pdfBuffer, {
    contentType: 'application/pdf',
    upsert: true,
  });
  if (!upErr) {
    await admin.from('qr_tokens').update({ pdf_storage_path: cachePath }).eq('id', activeQr.id);
  }
  return { buffer: pdfBuffer, filename: `${reg.registration_id}.pdf` };
}

export async function updateRegistration(
  idOrCode: string,
  patch: RegistrationUpdate,
  staff: AuthStaff,
  requestId: string,
  ip?: string,
) {
  const admin = getSupabaseAdmin();
  const existing = await getRegistrationByIdOrCode(idOrCode);

  const updates: Record<string, unknown> = {};
  if (patch.fullName !== undefined) {
    updates.full_name = trimCollapseSpaces(patch.fullName);
    updates.full_name_norm = normalizeNameForMatch(patch.fullName);
  }
  if (patch.mobile !== undefined) {
    const p = normalizePhone(patch.mobile);
    if (!isValidRegistrationPhone(p)) {
      throw Errors.badRequest('INVALID_PHONE', 'Invalid mobile number');
    }
    updates.mobile_raw = p.raw;
    updates.mobile_e164 = p.e164;
  }
  if (patch.schoolId !== undefined) updates.school_id = patch.schoolId;
  if (patch.schoolOtherText !== undefined) updates.school_other_text = patch.schoolOtherText;
  if (patch.lastStudyYear !== undefined) updates.last_study_year = patch.lastStudyYear;
  if (patch.village !== undefined) {
    const vClean = patch.village ? trimCollapseSpaces(patch.village) : null;
    updates.village = vClean;
    if (patch.currentCity === undefined && vClean) updates.current_city = vClean;
  }
  if (patch.whatsapp !== undefined) {
    const wp = patch.whatsapp ? normalizePhone(patch.whatsapp) : null;
    updates.whatsapp_raw = patch.whatsapp;
    updates.whatsapp_e164 = wp?.e164 ?? null;
  }
  if (patch.birthPlace !== undefined) updates.birth_place = patch.birthPlace;
  if (patch.currentCity !== undefined) updates.current_city = patch.currentCity;
  if (patch.currentAddress !== undefined) {
    updates.current_address = patch.currentAddress ? trimCollapseSpaces(patch.currentAddress) : null;
  }
  if (patch.yearOfBirth !== undefined) updates.year_of_birth = patch.yearOfBirth;
  if (patch.qualification !== undefined) updates.qualification = patch.qualification;
  if (patch.occupation !== undefined) {
    updates.occupation = patch.occupation ? trimCollapseSpaces(patch.occupation) : null;
  }
  if (patch.email !== undefined) updates.email = patch.email || null;
  if (patch.additionalNote !== undefined) updates.additional_note = patch.additionalNote;

  const { data: updated, error } = await admin
    .from('event_registrations')
    .update(updates)
    .eq('id', existing.id)
    .select('*')
    .single();
  if (error) throw error;

  // Invalidate cached PDF so edits immediately appear on reprinted ID cards
  await admin.from('qr_tokens').update({ pdf_storage_path: null }).eq('registration_id', existing.id).eq('status', 'active');

  await admin.from('audit_logs').insert({
    actor_id: staff.id,
    actor_role: staff.role,
    action: 'registration.update',
    target_table: 'event_registrations',
    target_id: String(existing.id),
    reason: patch.reason ?? null,
    before_data: { full_name: existing.full_name, mobile_e164: existing.mobile_e164, school_id: existing.school_id, last_study_year: existing.last_study_year },
    after_data: updates,
    request_id: requestId,
    ip_hash: hashIp(ip),
  });

  await admin.from('sync_jobs').insert({
    entity_type: 'event_registration',
    entity_id: existing.id,
    operation: 'upsert',
    idempotency_key: `reg:${existing.id}:upd:${Date.now()}`,
    status: 'pending',
  });

  return updated;
}
