'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  Phone,
  QrCode,
  Users,
  Utensils,
  UserPlus,
  Download,
  Minus,
  Plus,
} from 'lucide-react';
import {
  API_BASE,
  FALLBACK_MEAL_TYPES,
  apiRequest,
  ApiError,
  type MealConfig,
  type MealCopy,
  type MealStatusRow,
  type MealType,
  type PublicConfig,
  type PublicSchool,
} from '@/lib/api';
import { WebQrScanner } from '@/components/WebQrScanner';
import { MealSelectionGrid } from '@/components/MealSelectionGrid';

interface ResolvedPass {
  kind: 'registered' | 'preregistered';
  registrationUuid?: string;
  alumniId?: string;
  registrationId: string | null;
  fullName: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  checkedIn: boolean;
  day1CheckedIn?: boolean;
  day2CheckedIn?: boolean;
  checkInTime?: string | null;
  mealConfig?: MealConfig;
  meals: MealStatusRow[];
}

interface QuickMatch {
  kind: 'registered' | 'preregistered';
  id: string;
  registrationId: string | null;
  fullName: string;
  maskedMobile: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  checkedIn?: boolean;
  day1CheckedIn?: boolean;
  day2CheckedIn?: boolean;
  checkedInTime?: string | null;
  selectedMealCodes?: string[];
  selectedMealQuantities?: Record<string, number>;
}

function buildDefaultMealsFromSelection(
  mealTypes: MealType[],
  selectedCodes: string[],
  selectedQuantities?: Record<string, number>,
): MealStatusRow[] {
  const selSet = new Set(selectedCodes);
  return mealTypes.map((m, idx) => {
    const selected = selSet.has(m.code);
    const reqQty = selected ? Math.max(1, selectedQuantities?.[m.code] ?? 1) : 0;
    return {
      mealTypeId: m.id ?? `tmp-${idx}`,
      code: m.code,
      eventDate: m.event_date,
      mealSlot: m.meal_slot,
      nameEn: m.name_en,
      nameGu: m.name_gu,
      subtitleEn: m.subtitle_en,
      subtitleGu: m.subtitle_gu,
      selected,
      hasAllocation: false,
      requestedQty: reqQty,
      defaultQty: reqQty,
      allocatedQty: 0,
      issuedQty: 0,
      remainingQty: 0,
      allocatedBy: null,
      allocatedByName: null,
      allocatedAt: null,
      deskCounterId: null,
      canEditAllocation: true,
      requiresReasonToEdit: false,
      lockedByOtherVolunteer: false,
    };
  });
}

/**
 * Unified Volunteer & Staff Desk Console (Single Check-in + All 6 Meals Auto-Issued):
 *   Tab 1: Quick Mobile Lookup (shared-family safe -> opens unified Check-in & Meals)
 *   Tab 2: Register Student (walk-up registration -> auto-opens unified Check-in & Meals)
 *   Tab 3: QR / Check-in & Meals (one button marks Checked In + allocates & issues all 6 meals)
 */
export default function AdminCheckInBackupPage() {
  const [tab, setTab] = useState<'mobile' | 'register' | 'qr'>('qr');

  // Config & Assisted Walk-up Registration state
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [mealTypes, setMealTypes] = useState<MealType[]>(FALLBACK_MEAL_TYPES);
  const [mealConfig, setMealConfig] = useState<MealConfig>({ maxQtyPerMeal: 10, selectionDeadline: null, allowSelectionEdits: true });
  const [mealCopy, setMealCopy] = useState<MealCopy | undefined>(undefined);

  const [regFirstName, setRegFirstName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regSchoolId, setRegSchoolId] = useState('');
  const [regSchoolOther, setRegSchoolOther] = useState('');
  const [regYear, setRegYear] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regOccupation, setRegOccupation] = useState('');
  const [regMeals, setRegMeals] = useState<string[]>([]);
  const [regMealQtys, setRegMealQtys] = useState<Record<string, number>>({});
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regIdemKey, setRegIdemKey] = useState(() => `volweb-${crypto.randomUUID()}`);
  const [regDupConflict, setRegDupConflict] = useState<{
    existingRegistrationId?: string;
    message: string;
    existingMatches?: {
      id: string;
      registrationId: string;
      fullName: string;
      schoolNameGu: string;
      schoolNameEn: string;
      lastStudyYear: number | null;
      checkedIn: boolean;
    }[];
  } | null>(null);
  const [lastRegisteredPdf, setLastRegisteredPdf] = useState<{ regId: string; href: string } | null>(null);

  // Unified QR / Check-in & Meals state
  const [scanActive, setScanActive] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [resolved, setResolved] = useState<ResolvedPass | null>(null);
  const [resolvedSource, setResolvedSource] = useState<'qr' | 'manual' | 'mobile'>('qr');
  const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
  const [editReason, setEditReason] = useState('');
  const [savingUnified, setSavingUnified] = useState(false);

  // Quick Mobile Lookup state
  const [mobileQuery, setMobileQuery] = useState('');
  const [mobileMatches, setMobileMatches] = useState<QuickMatch[]>([]);
  const [mobileSearched, setMobileSearched] = useState(false);
  const [mobileSearching, setMobileSearching] = useState(false);

  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn' | 'error'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<PublicConfig>('/config/public')
      .then((c) => {
        setSchools(c.schools ?? []);
        if (c.mealTypes?.length) setMealTypes(c.mealTypes);
        if (c.mealConfig) setMealConfig(c.mealConfig);
        if (c.mealCopy) setMealCopy(c.mealCopy);
      })
      .catch(() => undefined);
  }, []);

  const hydrateQtyDraft = (meals: MealStatusRow[]) => {
    const draft: Record<string, string> = {};
    for (const m of meals) {
      const def = m.hasAllocation
        ? m.allocatedQty
        : (m.allocatedQty > 0
            ? m.allocatedQty
            : (m.defaultQty ?? (m.selected ? Math.max(1, m.requestedQty ?? 1) : 0)));
      draft[m.code] = String(def);
    }
    setQtyDraft(draft);
    setEditReason('');
  };

  const adjustQty = (code: string, delta: number, maxQty: number) => {
    setQtyDraft((prev) => {
      const cur = Number(prev[code] ?? '0');
      const next = Math.max(0, Math.min(maxQty, (Number.isFinite(cur) ? cur : 0) + delta));
      return { ...prev, [code]: String(next) };
    });
  };

  const lookupMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mobileQuery.trim().length < 6) return;
    setFeedback(null);
    setMobileSearched(false);
    setMobileSearching(true);
    try {
      const data = await apiRequest<{ matches: QuickMatch[]; mealTypes?: MealType[] }>('/quick-checkin/lookup', {
        method: 'POST',
        body: JSON.stringify({ mobile: mobileQuery.trim() }),
      });
      if (data.mealTypes?.length) setMealTypes(data.mealTypes);
      setMobileMatches(data.matches);
      setMobileSearched(true);
    } catch (err) {
      setMobileMatches([]);
      setMobileSearched(true);
      setFeedback({ kind: 'error', text: err instanceof ApiError ? err.message : 'Mobile lookup failed' });
    } finally {
      setMobileSearching(false);
    }
  };

  const openMobileMatchInUnified = async (m: QuickMatch) => {
    setFeedback(null);
    if (m.kind === 'registered' && m.registrationId) {
      await resolvePass({ registrationId: m.registrationId }, 'mobile');
      setTab('qr');
      return;
    }
    // Pre-registered Excel alumnus: open directly in unified Check-in & 6-Meal panel
    // (promoted atomically ONLY when volunteer clicks Confirm Check-in & Issue Passes!)
    const meals = buildDefaultMealsFromSelection(mealTypes, m.selectedMealCodes ?? [], m.selectedMealQuantities);
    setResolved({
      kind: 'preregistered',
      alumniId: m.id,
      registrationId: null,
      fullName: m.fullName,
      schoolNameGu: m.schoolNameGu,
      schoolNameEn: m.schoolNameEn,
      lastStudyYear: m.lastStudyYear,
      checkedIn: false,
      checkInTime: null,
      mealConfig,
      meals,
    });
    setResolvedSource('mobile');
    hydrateQtyDraft(meals);
    setTab('qr');
  };

  const resolvePass = async (payload: { qrToken?: string; registrationId?: string }, src: 'qr' | 'manual' | 'mobile') => {
    setFeedback(null);
    try {
      const data = await apiRequest<{
        registrationUuid: string;
        registrationId: string;
        fullName: string;
        schoolNameGu: string;
        schoolNameEn: string;
        lastStudyYear: number | null;
        checkedIn?: boolean;
        checkInTime?: string | null;
        day1CheckedIn?: boolean;
        day2CheckedIn?: boolean;
        mealConfig?: MealConfig;
        meals?: MealStatusRow[];
      }>('/check-ins/resolve', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const meals = data.meals && data.meals.length > 0 ? data.meals : buildDefaultMealsFromSelection(mealTypes, []);
      const isCheckedIn = Boolean(data.checkedIn || data.day1CheckedIn || data.day2CheckedIn);
      setResolved({
        kind: 'registered',
        registrationUuid: data.registrationUuid,
        registrationId: data.registrationId,
        fullName: data.fullName,
        schoolNameGu: data.schoolNameGu,
        schoolNameEn: data.schoolNameEn,
        lastStudyYear: data.lastStudyYear,
        checkedIn: isCheckedIn,
        day1CheckedIn: Boolean(data.day1CheckedIn),
        day2CheckedIn: Boolean(data.day2CheckedIn),
        checkInTime: data.checkInTime ?? null,
        mealConfig: data.mealConfig ?? mealConfig,
        meals,
      });
      setResolvedSource(src);
      hydrateQtyDraft(meals);
      setScanActive(false);
    } catch (e) {
      setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Lookup failed' });
    }
  };

  const confirmUnifiedCheckInAndMeals = async () => {
    if (!resolved) return;
    const maxQty = resolved.mealConfig?.maxQtyPerMeal ?? mealConfig.maxQtyPerMeal ?? 10;
    const allocations: { mealCode: string; quantity: number }[] = [];
    let needsReason = false;

    for (const m of resolved.meals) {
      const raw = qtyDraft[m.code] ?? '0';
      const qty = Number(raw);
      if (!Number.isInteger(qty) || qty < 0 || qty > maxQty) {
        setFeedback({ kind: 'error', text: `Invalid quantity for ${m.nameEn}: enter a whole number between 0 and ${maxQty}.` });
        return;
      }
      if (qty < m.issuedQty) needsReason = true;
      allocations.push({ mealCode: m.code, quantity: qty });
    }

    if (needsReason && editReason.trim().length < 3) {
      setFeedback({ kind: 'error', text: 'Admin reason (min 3 characters) is required when reducing an already-issued quantity.' });
      return;
    }

    const method = resolvedSource === 'qr'
      ? 'qr_web'
      : resolvedSource === 'mobile'
        ? 'volunteer_mobile_checkin'
        : 'manual_web';

    setSavingUnified(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        registrationUuid: string;
        registrationId: string;
        fullName: string;
        promoted: boolean;
        checkedIn: boolean;
        checkedInNow: boolean;
        day1CheckedIn?: boolean;
        day2CheckedIn?: boolean;
        day2CheckedInNow?: boolean;
        checkInTime?: string | null;
        totalMealsIssued: number;
        meals: MealStatusRow[];
        mealConfig?: MealConfig;
      }>('/check-ins/complete-with-meals', {
        method: 'POST',
        body: JSON.stringify({
          ...(resolved.kind === 'preregistered'
            ? { kind: 'preregistered', id: resolved.alumniId }
            : { kind: 'registered', registrationUuid: resolved.registrationUuid }),
          allocations,
          method,
          ...(editReason.trim() ? { reason: editReason.trim() } : {}),
        }),
      });

      const refreshedMeals = res.meals ?? resolved.meals;
      setResolved((prev) => prev ? {
        ...prev,
        kind: 'registered',
        registrationUuid: res.registrationUuid,
        registrationId: res.registrationId,
        checkedIn: true,
        day1CheckedIn: Boolean(res.day1CheckedIn ?? true),
        day2CheckedIn: Boolean(res.day2CheckedIn ?? prev.day2CheckedIn),
        checkInTime: res.checkInTime ?? prev.checkInTime ?? new Date().toISOString(),
        mealConfig: res.mealConfig ?? prev.mealConfig,
        meals: refreshedMeals,
      } : null);
      hydrateQtyDraft(refreshedMeals);

      // Update Quick Mobile match badge in place if user goes back to tab
      setMobileMatches((prev) =>
        prev.map((row) =>
          (resolved.alumniId && row.id === resolved.alumniId) || row.registrationId === res.registrationId
            ? { ...row, kind: 'registered', id: res.registrationUuid, registrationId: res.registrationId, checkedIn: true }
            : row,
        ),
      );

      setFeedback({
        kind: 'success',
        text: `${res.checkedInNow ? 'Checked in' : 'Updated'} ${res.fullName} (${res.registrationId})${res.promoted ? ' • Promoted from Excel' : ''}${res.day2CheckedInNow ? ' • Day 2 (27 Dec) auto-checked in!' : res.day2CheckedIn ? ' • Day 2 (27 Dec) ✓' : ''} — Total ${res.totalMealsIssued} meal pass(es) issued automatically!`,
      });
    } catch (e) {
      setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Save failed' });
    } finally {
      setSavingUnified(false);
    }
  };

  const submitVolunteerRegistration = async (confirmDistinct = false) => {
    setFeedback(null);
    setRegDupConflict(null);
    const nameTrim = regFirstName.trim();
    const addressTrim = regAddress.trim();
    const occTrim = regOccupation.trim();
    if (!nameTrim) {
      setFeedback({ kind: 'error', text: 'First name is required.' });
      return;
    }
    if (!regSchoolId) {
      setFeedback({ kind: 'error', text: 'School selection is required.' });
      return;
    }
    const isOtherSchool = regSchoolId === 'OTHER';
    const schoolOtherTrim = regSchoolOther.trim();
    if (isOtherSchool && schoolOtherTrim.length < 2) {
      setFeedback({ kind: 'error', text: 'Please enter the school name for "Other".' });
      return;
    }
    if (addressTrim.length < 2) {
      setFeedback({ kind: 'error', text: 'Current address is required.' });
      return;
    }
    const yearTrim = regYear.trim();
    const parsedYear = yearTrim ? Number(yearTrim) : null;
    if (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1930 || parsedYear > 2026)) {
      setFeedback({ kind: 'error', text: 'Passing year must be between 1930 and 2026 (or leave blank).' });
      return;
    }

    setRegSubmitting(true);
    try {
      const res = await apiRequest<{
        id: string;
        registrationId: string;
        capabilityToken: string;
      }>('/registrations', {
        method: 'POST',
        idempotencyKey: confirmDistinct ? `${regIdemKey}-distinct` : regIdemKey,
        body: JSON.stringify({
          fullName: nameTrim,
          mobile: regMobile.trim(),
          schoolId: isOtherSchool ? null : regSchoolId,
          schoolOtherText: isOtherSchool ? schoolOtherTrim : null,
          lastStudyYear: parsedYear,
          currentAddress: addressTrim,
          occupation: occTrim || null,
          selectedMealCodes: regMeals,
          mealSelections: regMeals.map((code) => ({
            mealCode: code,
            quantity: Math.max(1, regMealQtys[code] ?? 1),
          })),
          channel: 'web',
          confirmDistinctFromDuplicate: confirmDistinct,
        }),
      });

      const pdfHref = `${API_BASE}/registrations/${encodeURIComponent(res.id)}/id-card.pdf?token=${encodeURIComponent(res.capabilityToken)}`;
      setLastRegisteredPdf({ regId: res.registrationId, href: pdfHref });

      setRegFirstName('');
      setRegMobile('');
      setRegSchoolId('');
      setRegSchoolOther('');
      setRegYear('');
      setRegAddress('');
      setRegOccupation('');
      setRegMeals([]);
      setRegMealQtys({});
      setRegIdemKey(`volweb-${crypto.randomUUID()}`);

      await resolvePass({ registrationId: res.registrationId }, 'manual');
      setTab('qr');
      setFeedback({
        kind: 'success',
        text: `Registered ${nameTrim} → ${res.registrationId}! Review the 6 meal quantities below and click "Confirm Check-in & Issue Meal Passes".`,
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'POSSIBLE_DUPLICATE_FOUND') {
        const d = (e.details ?? {}) as {
          existingRegistrationId?: string;
          existingMatches?: {
            id: string;
            registrationId: string;
            fullName: string;
            schoolNameGu: string;
            schoolNameEn: string;
            lastStudyYear: number | null;
            checkedIn: boolean;
          }[];
        };
        setRegDupConflict({
          existingRegistrationId: d.existingRegistrationId,
          existingMatches: d.existingMatches ?? [],
          message: e.message,
        });
      } else {
        setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Registration failed.' });
      }
    } finally {
      setRegSubmitting(false);
    }
  };

  const totalDraftPasses = resolved
    ? resolved.meals.reduce((s, m) => s + Math.max(0, Number(qtyDraft[m.code] ?? '0') || 0), 0)
    : 0;
  const reducingIssued = resolved
    ? resolved.meals.some((m) => (Number(qtyDraft[m.code] ?? '0') || 0) < m.issuedQty)
    : false;
  const maxAllowedQty = resolved?.mealConfig?.maxQtyPerMeal ?? mealConfig.maxQtyPerMeal ?? 10;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#3d0b16]">Check-in &amp; Meal Pass Desk</h1>
        <p className="text-xs text-[#6a5256]">
          One check-in covers the whole event (26 &amp; 27 Dec). Edit any of the 6 meals and issue passes in one click — no separate meal counter needed.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 bg-[#f0e5d2] p-1 rounded-xl">
        <button
          type="button"
          onClick={() => setTab('mobile')}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition ${
            tab === 'mobile' ? 'bg-white text-[#6b1426] shadow-sm' : 'text-[#6a5256]'
          }`}
        >
          <Phone className="w-4 h-4" /> Quick Mobile
        </button>
        <button
          type="button"
          onClick={() => setTab('register')}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition ${
            tab === 'register' ? 'bg-white text-[#6b1426] shadow-sm' : 'text-[#6a5256]'
          }`}
        >
          <UserPlus className="w-4 h-4" /> Register Student
        </button>
        <button
          type="button"
          onClick={() => setTab('qr')}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition ${
            tab === 'qr' ? 'bg-white text-[#6b1426] shadow-sm' : 'text-[#6a5256]'
          }`}
        >
          <QrCode className="w-4 h-4" /> QR / Check-in
        </button>
      </div>

      {feedback && (
        <div className={`rounded-2xl p-4 border flex items-start gap-2.5 text-sm font-semibold ${
          feedback.kind === 'success' ? 'bg-emerald-50 border-emerald-300 text-emerald-900' :
          feedback.kind === 'warn' ? 'bg-amber-50 border-amber-300 text-amber-900' :
          'bg-red-50 border-red-300 text-red-900'
        }`}>
          {feedback.kind === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> :
           feedback.kind === 'warn' ? <AlertTriangle className="w-5 h-5 shrink-0" /> :
           <XCircle className="w-5 h-5 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {tab === 'mobile' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void lookupMobile(e)} className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm flex gap-2">
            <input
              type="tel"
              required
              value={mobileQuery}
              onChange={(e) => setMobileQuery(e.target.value)}
              placeholder="Enter mobile number (e.g. 9876543210)"
              className="flex-1 rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
            />
            <button type="submit" disabled={mobileSearching} className="inline-flex items-center gap-1 rounded-xl bg-[#6b1426] text-white px-4 py-2.5 text-sm font-bold">
              <Search className="w-4 h-4" /> {mobileSearching ? '...' : 'Find'}
            </button>
          </form>

          {mobileSearched && mobileMatches.length === 0 && (
            <div className="bg-white rounded-2xl border border-[#eadbc1] p-6 text-center text-xs text-[#6a5256]">
              No pre-registered or registered record found for that mobile number.
            </div>
          )}

          {mobileMatches.length > 1 && (
            <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] px-4 py-2.5 text-xs text-[#4a2b0d] flex items-center gap-2">
              <Users className="w-4 h-4 shrink-0" />
              <span>{mobileMatches.length} records share this mobile number — verify the name before opening check-in.</span>
            </div>
          )}

          {mobileMatches.map((m) => {
            const done = Boolean(m.checkedIn || m.day1CheckedIn || m.day2CheckedIn);
            return (
              <div key={`${m.kind}-${m.id}`} className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-base text-[#3d0b16]">{m.fullName}</div>
                    <div className="text-xs text-[#6a5256]">
                      {m.schoolNameEn || m.schoolNameGu || '—'} • Batch {m.lastStudyYear ?? '—'} • {m.maskedMobile}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${m.kind === 'registered' ? 'bg-blue-100 text-blue-900' : 'bg-[#f6ebd1] text-[#6b1426]'}`}>
                      {m.kind === 'registered' ? m.registrationId : 'Pre-reg'}
                    </span>
                    {done && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        Checked In
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void openMobileMatchInUnified(m)}
                  className="w-full rounded-xl bg-[#6b1426] text-white py-2.5 text-sm font-bold hover:bg-[#5e1020]"
                >
                  {done ? 'Edit / Add Meal Passes →' : 'Open Check-in & Meal Passes →'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'register' && (
        <form
          onSubmit={(e) => { e.preventDefault(); void submitVolunteerRegistration(false); }}
          className="bg-white rounded-2xl border border-[#eadbc1] p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="border-b border-[#f0e5d2] pb-2.5">
            <h2 className="font-bold text-base text-[#3d0b16] flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#6b1426]" /> Assisted Student Registration
            </h2>
            <p className="text-xs text-[#6a5256] mt-0.5">
              Register a walk-up attendee who cannot self-register. After saving, this opens the Check-in &amp; 6-Meal Pass screen automatically.
            </p>
          </div>

          {regDupConflict && (
            <div className="rounded-xl bg-amber-50 border-2 border-amber-400 p-4 space-y-3 text-amber-950">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <p className="font-bold text-sm">Already registered on this mobile number!</p>
                  <p className="mt-0.5">{regDupConflict.message}</p>
                </div>
              </div>
              {(regDupConflict.existingMatches ?? []).length > 0 ? (
                <div className="space-y-2">
                  {(regDupConflict.existingMatches ?? []).map((m) => (
                    <div key={m.id} className="bg-white rounded-xl border border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-[#3d0b16]">{m.fullName || 'Existing Student'}</div>
                        <div className="text-[#6a5256]">
                          <span className="font-mono font-semibold text-[#6b1426]">{m.registrationId}</span>
                          {m.schoolNameEn || m.schoolNameGu ? ` • ${m.schoolNameEn || m.schoolNameGu}` : ''}
                          {m.lastStudyYear ? ` • Batch ${m.lastStudyYear}` : ''}
                          {m.checkedIn ? ' • Checked In ✓' : ' • Pending'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setRegDupConflict(null);
                          await resolvePass({ registrationId: m.registrationId }, 'manual');
                          setTab('qr');
                        }}
                        className="rounded-lg bg-emerald-700 text-white px-3 py-2 text-xs font-bold hover:bg-emerald-800"
                      >
                        Open Existing Student →
                      </button>
                    </div>
                  ))}
                </div>
              ) : regDupConflict.existingRegistrationId ? (
                <button
                  type="button"
                  onClick={async () => {
                    const id = regDupConflict.existingRegistrationId!;
                    setRegDupConflict(null);
                    await resolvePass({ registrationId: id }, 'manual');
                    setTab('qr');
                  }}
                  className="w-full rounded-lg bg-emerald-700 text-white py-2 text-xs font-bold hover:bg-emerald-800"
                >
                  Open Existing Student ({regDupConflict.existingRegistrationId}) →
                </button>
              ) : null}
              <button
                type="button"
                disabled={regSubmitting}
                onClick={() => void submitVolunteerRegistration(true)}
                className="w-full rounded-lg border border-amber-700 bg-white text-amber-900 py-2 text-xs font-bold hover:bg-amber-100"
              >
                No, this is a DIFFERENT family member sharing the mobile — Register New
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block sm:col-span-2">
              <span className="text-xs font-bold text-[#3d0b16]">First Name / પ્રથમ નામ <span className="text-red-700">*</span></span>
              <input
                required
                value={regFirstName}
                onChange={(e) => setRegFirstName(e.target.value)}
                placeholder="e.g. Ramesh / રમેશ"
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-[#3d0b16]">Mobile Number / મોબાઇલ <span className="text-red-700">*</span></span>
              <input
                required
                type="tel"
                value={regMobile}
                onChange={(e) => setRegMobile(e.target.value)}
                placeholder="+91 98765 43210"
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-[#3d0b16]">Current Occupation / વર્તમાન વ્યવસાય (Optional)</span>
              <input
                value={regOccupation}
                onChange={(e) => setRegOccupation(e.target.value)}
                placeholder="e.g. Teacher, Business, Job"
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-bold text-[#3d0b16]">Current Address / હાલનું સરનામું <span className="text-red-700">*</span></span>
              <textarea
                required
                rows={2}
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                placeholder="House no., society, area, village/city"
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-[#3d0b16]">School / શાળા <span className="text-red-700">*</span></span>
              <select
                required
                value={regSchoolId}
                onChange={(e) => {
                  const next = e.target.value;
                  setRegSchoolId(next);
                  if (next !== 'OTHER') setRegSchoolOther('');
                }}
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm bg-white"
              >
                <option value="">-- Select School --</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>{s.name_en} ({s.name_gu})</option>
                ))}
                <option value="OTHER">Other / અન્ય</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-bold text-[#3d0b16]">Passing Year (Optional)</span>
              <input
                type="number"
                min={1930}
                max={2026}
                value={regYear}
                onChange={(e) => setRegYear(e.target.value)}
                placeholder="e.g. 2005"
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
              />
            </label>
            {regSchoolId === 'OTHER' && (
              <label className="block sm:col-span-2">
                <span className="text-xs font-bold text-[#3d0b16]">Other School Name / અન્ય શાળાનું નામ <span className="text-red-700">*</span></span>
                <input
                  required
                  value={regSchoolOther}
                  onChange={(e) => setRegSchoolOther(e.target.value)}
                  placeholder="Type full school / institute name"
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm"
                />
              </label>
            )}
          </div>

          <MealSelectionGrid
            locale="en"
            mealTypes={mealTypes}
            mealCopy={mealCopy}
            selectedCodes={regMeals}
            onChange={setRegMeals}
            quantities={regMealQtys}
            onQuantitiesChange={setRegMealQtys}
            maxQty={mealConfig.maxQtyPerMeal ?? 10}
          />

          <button
            type="submit"
            disabled={regSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white py-3.5 text-sm font-bold hover:bg-[#5e1020] disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {regSubmitting ? 'Registering...' : 'Register & Proceed to Check-in / Meal Passes →'}
          </button>
        </form>
      )}

      {tab === 'qr' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm">Scan QR or Lookup Registration ID</h2>
              <button
                type="button"
                onClick={() => setScanActive((s) => !s)}
                className="text-xs font-semibold text-[#6b1426] underline"
              >
                {scanActive ? 'Pause Camera' : 'Open Camera'}
              </button>
            </div>
            {scanActive && <WebQrScanner active={scanActive} onDecoded={(txt) => void resolvePass({ qrToken: txt }, 'qr')} />}

            <form
              onSubmit={(e) => { e.preventDefault(); if (manualQuery.trim()) void resolvePass({ registrationId: manualQuery.trim() }, 'manual'); }}
              className="flex gap-2 pt-2 border-t border-[#f0e5d2]"
            >
              <input
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                placeholder="Manual Lookup ID: AM26-000001"
                className="flex-1 rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm"
              />
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#6b1426] text-white px-4 py-2 text-sm font-semibold">
                <Search className="w-4 h-4" /> Lookup
              </button>
            </form>
          </div>

          {resolved && (
            <div className="space-y-4">
              {lastRegisteredPdf && resolved.registrationId && lastRegisteredPdf.regId === resolved.registrationId && (
                <div className="rounded-2xl bg-[#fff8e6] border border-[#dfb85d] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4a2b0d]">
                  <span className="font-semibold">
                    Walk-up registration complete for <strong>{resolved.registrationId}</strong>!
                  </span>
                  <div className="flex gap-2">
                    <a
                      href={lastRegisteredPdf.href}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#6b1426] text-white px-3 py-1.5 font-bold"
                    >
                      <Download className="w-3.5 h-3.5" /> ID Card PDF
                    </a>
                    <button
                      type="button"
                      onClick={() => { setResolved(null); setLastRegisteredPdf(null); setTab('register'); }}
                      className="rounded-lg border border-[#d6c5a9] bg-white px-3 py-1.5 font-bold text-[#3d0b16]"
                    >
                      + Register Next
                    </button>
                  </div>
                </div>
              )}

              {/* Unified Attendee Header + Single Check-in Status + All 6 Editable Meals */}
              <div className="bg-white rounded-2xl border-2 border-[#6b1426] p-5 shadow-md space-y-4">
                <div className="flex flex-wrap justify-between items-start gap-2 border-b border-[#f0e5d2] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#6b1426] bg-[#f6ebd1] px-2.5 py-1 rounded-lg">
                        {resolved.registrationId ?? 'Pre-registered (Excel)'}
                      </span>
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                        resolved.checkedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {resolved.checkedIn ? 'Checked In ✓' : 'Not Checked In'}
                      </span>
                      {resolved.day2CheckedIn && (
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-100 text-blue-800">
                          Day 2 (27 Dec) ✓
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-bold text-[#3d0b16] mt-1.5">{resolved.fullName}</div>
                    <div className="text-xs text-[#6a5256]">
                      {resolved.schoolNameGu || resolved.schoolNameEn || '—'} • Batch {resolved.lastStudyYear ?? '—'}
                      {resolved.checkInTime && ` • Checked in ${new Date(resolved.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResolved(null)}
                    className="text-xs font-semibold text-[#6b1426] underline"
                  >
                    Scan / Search Next
                  </button>
                </div>

                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#6b1426]">
                    <Utensils className="w-4 h-4" /> All 6 Meal Passes (26 &amp; 27 Dec) — Editable
                  </h3>
                  <p className="text-[11px] text-[#6a5256] mt-0.5">
                    Pre-filled with each attendee&apos;s requested quantity (<strong>0</strong> if not selected). Adjust or confirm any meal before issuing (max {maxAllowedQty} per meal).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {resolved.meals.map((m) => {
                    const currentVal = Number(qtyDraft[m.code] ?? '0') || 0;
                    return (
                      <div
                        key={m.code}
                        className={`rounded-xl border p-3.5 space-y-2 transition ${
                          currentVal > 0
                            ? 'bg-[#fffaf0] border-[#d7b159]'
                            : 'bg-gray-50 border-gray-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-[#7a5c54]">
                              {m.eventDate === '2026-12-26' ? '26 Dec 2026' : '27 Dec 2026'}
                            </div>
                            <div className="text-sm font-bold text-[#3d0b16]">{m.nameEn}</div>
                            <div className="text-[11px] text-[#6a5256]">{m.nameGu}</div>
                          </div>
                          {(() => {
                            const req = Math.max(0, m.requestedQty ?? 0);
                            const processed = Boolean(m.hasAllocation || m.issuedQty > 0);
                            if (processed && m.allocatedQty > 0) {
                              return (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-emerald-100 text-emerald-800">
                                  Confirmed: {m.allocatedQty}
                                  {m.selected && req > 0 && req !== m.allocatedQty ? ` (req ${req})` : ''}
                                </span>
                              );
                            }
                            if (processed && m.allocatedQty === 0) {
                              return (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-gray-200 text-gray-700">
                                  {m.selected && req > 0 ? `Set to 0 (req ${req})` : 'Not selected'}
                                </span>
                              );
                            }
                            if (m.selected) {
                              return (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-amber-100 text-amber-900">
                                  Requested: {Math.max(1, req)}
                                </span>
                              );
                            }
                            return (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-gray-200 text-gray-600">
                                Not selected
                              </span>
                            );
                          })()}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Decrease ${m.nameEn}`}
                              onClick={() => adjustQty(m.code, -1, maxAllowedQty)}
                              className="w-8 h-8 rounded-lg border border-[#d6c5a9] bg-white flex items-center justify-center hover:bg-[#f6ebd1]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={maxAllowedQty}
                              value={qtyDraft[m.code] ?? '0'}
                              onChange={(e) => setQtyDraft((prev) => ({ ...prev, [m.code]: e.target.value }))}
                              className="w-16 rounded-lg border border-[#d6c5a9] bg-white px-2 py-1 text-center text-sm font-bold"
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${m.nameEn}`}
                              onClick={() => adjustQty(m.code, 1, maxAllowedQty)}
                              className="w-8 h-8 rounded-lg border border-[#d6c5a9] bg-white flex items-center justify-center hover:bg-[#f6ebd1]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="text-[11px] text-[#6a5256]">
                            Issued: <strong>{m.issuedQty}</strong>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {reducingIssued && (
                  <input
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Admin reason required to reduce an already-issued quantity..."
                    className="w-full rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs"
                  />
                )}

                <button
                  type="button"
                  disabled={savingUnified}
                  onClick={() => void confirmUnifiedCheckInAndMeals()}
                  className="w-full rounded-xl bg-emerald-700 text-white py-3.5 text-sm font-bold hover:bg-emerald-800 disabled:opacity-60 shadow"
                >
                  {savingUnified
                    ? 'Saving Check-in & Issuing Passes...'
                    : resolved.checkedIn
                      ? `Update & Issue Meal Passes (Total: ${totalDraftPasses})`
                      : `Confirm Check-in & Issue Meal Passes (Total: ${totalDraftPasses})`}
                </button>

                {resolved.checkedIn && (
                  <div className="text-center text-[11px] text-[#6a5256]">
                    Need to reverse check-in? Admins can manage it in{' '}
                    <Link href="/admin/attendance" className="text-[#6b1426] underline">Attendance</Link> or review all passes in{' '}
                    <Link href="/admin/meals" className="text-[#6b1426] underline">Meal Passes</Link>.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
