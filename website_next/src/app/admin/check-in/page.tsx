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
  Store,
  Lock,
  UserPlus,
  Download,
} from 'lucide-react';
import {
  API_BASE,
  FALLBACK_MEAL_TYPES,
  apiRequest,
  ApiError,
  type MealConfig,
  type MealCopy,
  type MealCounter,
  type MealStatusRow,
  type MealType,
  type PublicConfig,
  type PublicSchool,
} from '@/lib/api';
import { WebQrScanner } from '@/components/WebQrScanner';
import { MealSelectionGrid } from '@/components/MealSelectionGrid';

interface ResolvedPass {
  registrationUuid: string;
  registrationId: string;
  fullName: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  village?: string | null;
  activeEventDate: string;
  day1CheckedIn: boolean;
  day2CheckedIn: boolean;
  alreadyCheckedInToday: boolean;
  mealConfig?: MealConfig;
  meals?: MealStatusRow[];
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
  day1CheckedIn: boolean;
  day2CheckedIn: boolean;
  alreadyCheckedInToday: boolean;
}

interface IssuanceHistoryRow {
  id: string;
  issued_qty: number;
  issued_at: string;
  note: string | null;
  event_registrations?: { registration_id: string; full_name: string } | null;
  meal_counters?: { code: string; name: string } | null;
  profiles?: { full_name: string } | null;
}

/**
 * Unified Volunteer & Staff Counter Console:
 *   Tab 1: Quick Mobile Check-in (attendance approval for Excel pre-registered + registered)
 *   Tab 2: Register Student (assisted walk-up registration -> auto-opens Check-in & Pass Allocation!)
 *   Tab 3: QR Scan -> Attendance + Volunteer Meal Quantity Allocation (desk-optional, selected meals ONLY)
 *   Tab 4: Counter Pass Issuance (assigned meal counter REQUIRED, atomic partial/full issuance)
 */
export default function AdminCheckInBackupPage() {
  const [tab, setTab] = useState<'mobile' | 'register' | 'qr' | 'issue'>('qr');

  // Assisted walk-up registration state (for volunteers)
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [mealTypes, setMealTypes] = useState<MealType[]>(FALLBACK_MEAL_TYPES);
  const [mealCopy, setMealCopy] = useState<MealCopy | undefined>(undefined);
  const [regFirstName, setRegFirstName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regSchoolId, setRegSchoolId] = useState('');
  const [regYear, setRegYear] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regOccupation, setRegOccupation] = useState('');
  const [regMeals, setRegMeals] = useState<string[]>([]);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regIdemKey, setRegIdemKey] = useState(() => `volweb-${crypto.randomUUID()}`);
  const [regDupConflict, setRegDupConflict] = useState<{ existingRegistrationId?: string; message: string } | null>(null);
  const [lastRegisteredPdf, setLastRegisteredPdf] = useState<{ regId: string; href: string } | null>(null);

  // QR scanner + allocation state
  const [scanActive, setScanActive] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [resolved, setResolved] = useState<ResolvedPass | null>(null);
  const [resolvedSource, setResolvedSource] = useState<'qr' | 'manual'>('qr');
  const [selectedDate, setSelectedDate] = useState<string>('2026-12-26');
  const [qtyDraft, setQtyDraft] = useState<Record<string, string>>({});
  const [editReason, setEditReason] = useState('');
  const [savingAlloc, setSavingAlloc] = useState(false);

  // Quick mobile state
  const [mobileQuery, setMobileQuery] = useState('');
  const [activeEventDate, setActiveEventDate] = useState('');
  const [mobileMatches, setMobileMatches] = useState<QuickMatch[]>([]);
  const [mobileSearched, setMobileSearched] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Counter issuance state (separate from allocation!)
  const [counters, setCounters] = useState<MealCounter[]>([]);
  const [selectedCounterId, setSelectedCounterId] = useState('');
  const [issueScanActive, setIssueScanActive] = useState(false);
  const [issueManualId, setIssueManualId] = useState('');
  const [issueMobileMatches, setIssueMobileMatches] = useState<{ id: string; registration_id: string; full_name: string; mobile_e164: string; village?: string | null; current_city?: string | null; last_study_year?: number | null; status: string; schools?: { name_en?: string; name_gu?: string } | null }[]>([]);
  const [issueMobileSearched, setIssueMobileSearched] = useState(false);
  const [issueResolved, setIssueResolved] = useState<ResolvedPass | null>(null);
  const [issueQtyInput, setIssueQtyInput] = useState('1');
  const [issueNote, setIssueNote] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [history, setHistory] = useState<IssuanceHistoryRow[]>([]);

  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn' | 'error'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<MealCounter[]>('/meals/counters')
      .then((list) => {
        setCounters(list);
        const firstAssigned = list.find((c) => c.assignedToMe && c.status === 'active');
        if (firstAssigned) setSelectedCounterId(firstAssigned.id);
      })
      .catch(() => undefined);
    apiRequest<PublicConfig>('/config/public')
      .then((c) => {
        setSchools(c.schools ?? []);
        if (c.mealTypes?.length) setMealTypes(c.mealTypes);
        if (c.mealCopy) setMealCopy(c.mealCopy);
      })
      .catch(() => undefined);
  }, []);

  const loadHistory = (counterId?: string) => {
    const qs = counterId ? `?mealCounterId=${encodeURIComponent(counterId)}&limit=15` : '?limit=15';
    apiRequest<IssuanceHistoryRow[]>(`/meals/issuances/history${qs}`)
      .then(setHistory)
      .catch(() => undefined);
  };

  useEffect(() => {
    if (tab === 'issue') loadHistory(selectedCounterId || undefined);
  }, [tab, selectedCounterId]);

  const hydrateQtyDraft = (pass: ResolvedPass) => {
    const draft: Record<string, string> = {};
    for (const m of pass.meals ?? []) {
      draft[m.code] = String(m.allocatedQty ?? 0);
    }
    setQtyDraft(draft);
    setEditReason('');
  };

  const lookupMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mobileQuery.trim().length < 6) return;
    setFeedback(null);
    setMobileSearched(false);
    try {
      const data = await apiRequest<{ activeEventDate: string; matches: QuickMatch[] }>('/quick-checkin/lookup', {
        method: 'POST',
        body: JSON.stringify({ mobile: mobileQuery.trim() }),
      });
      setActiveEventDate(data.activeEventDate);
      setMobileMatches(data.matches);
      setMobileSearched(true);
    } catch (err) {
      setMobileMatches([]);
      setMobileSearched(true);
      setFeedback({ kind: 'error', text: err instanceof ApiError ? err.message : 'Mobile lookup failed' });
    }
  };

  const confirmMobileCheckIn = async (m: QuickMatch) => {
    setBusyId(m.id);
    setFeedback(null);
    try {
      const res = await apiRequest<{ id: string; registrationId: string; fullName: string; eventDate: string; promoted: boolean }>(
        '/quick-checkin/confirm',
        {
          method: 'POST',
          body: JSON.stringify({ kind: m.kind, id: m.id, mode: 'check_in', eventDate: activeEventDate || undefined }),
        },
      );
      setFeedback({
        kind: 'success',
        text: `Checked in ${res.fullName} → ${res.registrationId} (${res.eventDate})${res.promoted ? ' • Promoted from Excel' : ''}!`,
      });
      setMobileMatches((prev) =>
        prev.map((row) =>
          row.id === m.id
            ? { ...row, kind: 'registered', id: res.id, registrationId: res.registrationId, alreadyCheckedInToday: true }
            : row,
        ),
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_CHECKED_IN') {
        setFeedback({ kind: 'warn', text: `${err.messageGu ?? ''} Already checked in today.` });
      } else {
        setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Check-in failed' });
      }
    } finally {
      setBusyId(null);
    }
  };

  const resolvePass = async (payload: { qrToken?: string; registrationId?: string }, src: 'qr' | 'manual', target: 'alloc' | 'issue') => {
    setFeedback(null);
    try {
      const data = await apiRequest<ResolvedPass>('/check-ins/resolve', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (target === 'alloc') {
        setResolved(data);
        setResolvedSource(src);
        setSelectedDate(data.activeEventDate);
        hydrateQtyDraft(data);
        setScanActive(false);
      } else {
        setIssueResolved(data);
        setIssueScanActive(false);
        const counter = counters.find((c) => c.id === selectedCounterId);
        const targetMeal = (data.meals ?? []).find((m) => m.mealTypeId === counter?.meal_type_id);
        setIssueQtyInput(String(Math.max(1, targetMeal?.remainingQty ?? 1)));
      }
    } catch (e) {
      setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Resolve failed' });
    }
  };

  const confirmCheckIn = async (method: 'qr_web' | 'manual_web') => {
    if (!resolved) return;
    try {
      await apiRequest('/check-ins', {
        method: 'POST',
        body: JSON.stringify({
          registrationUuid: resolved.registrationUuid,
          eventDate: selectedDate || resolved.activeEventDate,
          method,
        }),
      });
      setFeedback({ kind: 'success', text: `Attendance checked in for ${resolved.fullName} (${resolved.registrationId}) on ${selectedDate}.` });
      setResolved((prev) => prev ? {
        ...prev,
        day1CheckedIn: selectedDate === '2026-12-26' ? true : prev.day1CheckedIn,
        day2CheckedIn: selectedDate === '2026-12-27' ? true : prev.day2CheckedIn,
      } : null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ALREADY_CHECKED_IN') {
        setFeedback({ kind: 'warn', text: `${e.messageGu ?? ''} Already checked in for ${selectedDate}.` });
      } else {
        setFeedback({ kind: 'error', text: e instanceof Error ? e.message : 'Check-in failed' });
      }
    }
  };

  const saveMealAllocations = async () => {
    if (!resolved) return;
    const maxQty = resolved.mealConfig?.maxQtyPerMeal ?? 10;
    const editableMeals = (resolved.meals ?? []).filter((m) => m.selected && m.canEditAllocation);
    if (editableMeals.length === 0) {
      setFeedback({ kind: 'warn', text: 'No editable selected meals to allocate.' });
      return;
    }

    const payloadItems: { mealCode: string; quantity: number }[] = [];
    let needsReason = false;
    for (const m of editableMeals) {
      const raw = qtyDraft[m.code] ?? '0';
      const qty = Number(raw);
      if (!Number.isInteger(qty) || qty < 0 || qty > maxQty) {
        setFeedback({ kind: 'error', text: `Invalid quantity for ${m.nameEn}: enter integer 0 to ${maxQty}.` });
        return;
      }
      if (m.allocatedQty > 0 && qty !== m.allocatedQty) needsReason = true;
      payloadItems.push({ mealCode: m.code, quantity: qty });
    }
    if (needsReason && editReason.trim().length < 3) {
      setFeedback({ kind: 'error', text: 'Please enter a reason (min 3 characters) when changing an existing allocation.' });
      return;
    }

    setSavingAlloc(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ meals: MealStatusRow[]; maxQtyPerMeal: number }>('/meals/allocations', {
        method: 'POST',
        body: JSON.stringify({
          registrationUuid: resolved.registrationUuid,
          allocations: payloadItems,
          reason: editReason.trim() || null,
        }),
      });
      setResolved((prev) => prev ? { ...prev, meals: res.meals } : null);
      hydrateQtyDraft({ ...resolved, meals: res.meals });
      setFeedback({ kind: 'success', text: `Saved meal pass allocations for ${resolved.fullName} (${resolved.registrationId}). Physical passes are NOT marked collected until issued at meal counters.` });
    } catch (e) {
      setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Allocation failed' });
    } finally {
      setSavingAlloc(false);
    }
  };

  const issuePasses = async () => {
    if (!issueResolved || !selectedCounterId) return;
    const qty = Number(issueQtyInput);
    if (!Number.isInteger(qty) || qty <= 0) {
      setFeedback({ kind: 'error', text: 'Enter a positive integer pass quantity to issue.' });
      return;
    }
    setIssuing(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        replayed: boolean;
        meal_code: string;
        allocated_qty: number;
        issued_now: number;
        total_issued: number;
        remaining_qty: number;
      }>('/meals/issuances', {
        method: 'POST',
        idempotencyKey: `issue-${issueResolved.registrationUuid}-${selectedCounterId}-${Date.now()}`,
        body: JSON.stringify({
          registrationUuid: issueResolved.registrationUuid,
          mealCounterId: selectedCounterId,
          issueQty: qty,
          note: issueNote.trim() || null,
        }),
      });
      setFeedback({
        kind: 'success',
        text: `Issued ${res.issued_now} pass(es) • Total Issued: ${res.total_issued}/${res.allocated_qty} • Remaining: ${res.remaining_qty}.`,
      });
      setIssueNote('');
      // Refresh attendee meal state & counter history
      await resolvePass({ registrationId: issueResolved.registrationId }, 'manual', 'issue');
      loadHistory(selectedCounterId);
    } catch (e) {
      setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Issuance failed' });
    } finally {
      setIssuing(false);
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
          schoolId: regSchoolId,
          lastStudyYear: parsedYear,
          currentAddress: addressTrim,
          occupation: occTrim || null,
          selectedMealCodes: regMeals,
          channel: 'web',
          confirmDistinctFromDuplicate: confirmDistinct,
        }),
      });

      const pdfHref = `${API_BASE}/registrations/${encodeURIComponent(res.id)}/id-card.pdf?token=${encodeURIComponent(res.capabilityToken)}`;
      setLastRegisteredPdf({ regId: res.registrationId, href: pdfHref });

      // Reset form & prepare fresh idempotency key for the next walk-up student
      setRegFirstName('');
      setRegMobile('');
      setRegSchoolId('');
      setRegYear('');
      setRegAddress('');
      setRegOccupation('');
      setRegMeals([]);
      setRegIdemKey(`volweb-${crypto.randomUUID()}`);

      // Immediately load the newly registered attendee into the Check-in & Meal Allocation card!
      const data = await apiRequest<ResolvedPass>('/check-ins/resolve', {
        method: 'POST',
        body: JSON.stringify({ registrationId: res.registrationId }),
      });
      setResolved(data);
      setResolvedSource('manual');
      setSelectedDate(data.activeEventDate);
      hydrateQtyDraft(data);
      setTab('qr');
      setFeedback({
        kind: 'success',
        text: `Registered ${data.fullName} → ${data.registrationId}! Confirm Check-in and enter Meal Pass quantities below, then send attendee to the Meal Counter.`,
      });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'POSSIBLE_DUPLICATE_FOUND') {
        const d = (e.details ?? {}) as { existingRegistrationId?: string };
        setRegDupConflict({
          existingRegistrationId: d.existingRegistrationId,
          message: e.message,
        });
      } else {
        setFeedback({ kind: 'error', text: e instanceof ApiError ? `${e.messageGu ?? ''} ${e.message}` : 'Registration failed.' });
      }
    } finally {
      setRegSubmitting(false);
    }
  };

  const lookupForIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = issueManualId.trim();
    if (!q || !selectedCounterId) return;
    setFeedback(null);
    setIssueMobileMatches([]);
    setIssueMobileSearched(false);
    setIssueResolved(null);

    const looksLikePhone = !q.toUpperCase().startsWith('AM') && /^\+?[\d\s()-]{6,}$/.test(q);
    if (looksLikePhone) {
      try {
        const list = await apiRequest<{ id: string; registration_id: string; full_name: string; mobile_e164: string; village?: string | null; current_city?: string | null; last_study_year?: number | null; status: string; schools?: { name_en?: string; name_gu?: string } | null }[]>(
          `/registrations/search?q=${encodeURIComponent(q)}&pageSize=20`,
        );
        const active = (list ?? []).filter((r) => r.status !== 'deactivated');
        setIssueMobileMatches(active);
        setIssueMobileSearched(true);
        if (active.length === 0) {
          setFeedback({ kind: 'warn', text: 'No registered attendee found for this mobile number.' });
        }
      } catch (err) {
        setFeedback({ kind: 'error', text: err instanceof ApiError ? err.message : 'Mobile lookup failed' });
      }
      return;
    }

    await resolvePass({ registrationId: q }, 'manual', 'issue');
  };

  const activeCounter = counters.find((c) => c.id === selectedCounterId) ?? null;
  const activeCounterMeal = issueResolved?.meals?.find((m) => m.mealTypeId === activeCounter?.meal_type_id) ?? null;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#3d0b16]">Check-in, Meal Allocation &amp; Counter Distribution</h1>
        <p className="text-xs text-[#6a5256]">Attendance, quantity allocation (desk-optional), and physical counter issuance are separate audited operations.</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#f0e5d2] p-1 rounded-xl">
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
          <QrCode className="w-4 h-4" /> QR / Allocate
        </button>
        <button
          type="button"
          onClick={() => setTab('issue')}
          className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition ${
            tab === 'issue' ? 'bg-white text-[#6b1426] shadow-sm' : 'text-[#6a5256]'
          }`}
        >
          <Store className="w-4 h-4" /> Counter Issue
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
            <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#6b1426] text-white px-4 py-2.5 text-sm font-bold">
              <Search className="w-4 h-4" /> Find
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
              <span>{mobileMatches.length} records share this mobile number — verify the name before marking attendance.</span>
            </div>
          )}

          {mobileMatches.map((m) => (
            <div key={`${m.kind}-${m.id}`} className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-base text-[#3d0b16]">{m.fullName}</div>
                  <div className="text-xs text-[#6a5256]">
                    {m.schoolNameEn || m.schoolNameGu || '—'} • Batch {m.lastStudyYear ?? '—'} • {m.maskedMobile}
                  </div>
                </div>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${m.kind === 'registered' ? 'bg-blue-100 text-blue-900' : 'bg-[#f6ebd1] text-[#6b1426]'}`}>
                  {m.kind === 'registered' ? m.registrationId : 'Pre-reg'}
                </span>
              </div>
              <button
                type="button"
                disabled={m.alreadyCheckedInToday || busyId === m.id}
                onClick={() => void confirmMobileCheckIn(m)}
                className="w-full rounded-xl bg-emerald-700 text-white py-2.5 text-sm font-bold hover:bg-emerald-800 disabled:bg-amber-600"
              >
                {m.alreadyCheckedInToday
                  ? `Already Checked In (${activeEventDate})`
                  : busyId === m.id
                    ? 'Marking...'
                    : `Confirm Check-in (${activeEventDate})`}
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'register' && (
        <form
          onSubmit={(e) => { e.preventDefault(); void submitVolunteerRegistration(false); }}
          className="bg-white rounded-2xl border border-[#eadbc1] p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="border-b border-[#f0e5d2] pb-2.5">
            <h2 className="font-bold text-base text-[#3d0b16] flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#6b1426]" /> Assisted Student Registration (Volunteer Desk)
            </h2>
            <p className="text-xs text-[#6a5256] mt-0.5">
              Register a walk-up attendee who cannot self-register. After saving, this jumps straight to Check-in &amp; Meal Pass Allocation so they can go directly to the Meal Counter.
            </p>
          </div>

          {regDupConflict && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 space-y-2.5 text-amber-950">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <p className="font-bold">Possible duplicate found</p>
                  <p className="mt-0.5">{regDupConflict.message}</p>
                  {regDupConflict.existingRegistrationId && (
                    <p className="font-mono mt-0.5">Ref: {regDupConflict.existingRegistrationId}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={regSubmitting}
                onClick={() => void submitVolunteerRegistration(true)}
                className="w-full rounded-lg bg-amber-700 text-white py-2 text-xs font-bold hover:bg-amber-800"
              >
                Yes, different person (shared family mobile) — Register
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
                onChange={(e) => setRegSchoolId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm bg-white"
              >
                <option value="">-- Select School --</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>{s.name_en} ({s.name_gu})</option>
                ))}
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
          </div>

          <MealSelectionGrid
            locale="en"
            mealTypes={mealTypes}
            mealCopy={mealCopy}
            selectedCodes={regMeals}
            onChange={setRegMeals}
          />

          <button
            type="submit"
            disabled={regSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white py-3.5 text-sm font-bold hover:bg-[#5e1020] disabled:opacity-60"
          >
            <UserPlus className="w-4 h-4" />
            {regSubmitting ? 'Registering...' : 'Register & Proceed to Check-in / Pass Verification →'}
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
                onClick={() => { setScanActive((s) => !s); }}
                className="text-xs font-semibold text-[#6b1426] underline"
              >
                {scanActive ? 'Pause Camera' : 'Open Camera'}
              </button>
            </div>
            {scanActive && <WebQrScanner active={scanActive} onDecoded={(txt) => void resolvePass({ qrToken: txt }, 'qr', 'alloc')} />}

            <form
              onSubmit={(e) => { e.preventDefault(); if (manualQuery.trim()) void resolvePass({ registrationId: manualQuery.trim() }, 'manual', 'alloc'); }}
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
              {lastRegisteredPdf && lastRegisteredPdf.regId === resolved.registrationId && (
                <div className="rounded-2xl bg-[#fff8e6] border border-[#dfb85d] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4a2b0d]">
                  <span className="font-semibold">
                    Walk-up registration complete for <strong>{resolved.registrationId}</strong>! Mark Check-in and set Meal Pass quantities below.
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
              {/* Attendance Card */}
              <div className="bg-white rounded-2xl border-2 border-[#c8962e] p-5 shadow-md space-y-3">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#6b1426] bg-[#f6ebd1] px-3 py-1 rounded-lg">{resolved.registrationId}</span>
                  <select
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="rounded-lg border border-[#d6c5a9] px-2.5 py-1 text-xs font-semibold bg-white"
                  >
                    <option value="2026-12-26">Day 1 (2026-12-26)</option>
                    <option value="2026-12-27">Day 2 (2026-12-27)</option>
                  </select>
                </div>
                <div className="text-xl font-bold text-[#3d0b16]">{resolved.fullName}</div>
                <div className="text-xs text-[#6a5256]">
                  {resolved.schoolNameGu} • Batch {resolved.lastStudyYear ?? '—'}{resolved.village ? ` • ${resolved.village}` : ''}
                </div>
                <div className="flex gap-2 text-xs">
                  <span className={`px-2.5 py-1 rounded-full ${resolved.day1CheckedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                    Day 1: {resolved.day1CheckedIn ? 'Checked In' : 'Pending'}
                  </span>
                  <span className={`px-2.5 py-1 rounded-full ${resolved.day2CheckedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                    Day 2: {resolved.day2CheckedIn ? 'Checked In' : 'Pending'}
                  </span>
                </div>
                {(() => {
                  const doneForSelected = selectedDate === '2026-12-27' ? resolved.day2CheckedIn : resolved.day1CheckedIn;
                  return (
                    <div className="flex flex-wrap gap-2 items-center">
                      <button
                        type="button"
                        disabled={doneForSelected}
                        onClick={() => void confirmCheckIn(resolvedSource === 'manual' ? 'manual_web' : 'qr_web')}
                        className="flex-1 rounded-xl bg-emerald-700 text-white py-2.5 font-bold text-sm hover:bg-emerald-800 disabled:bg-amber-600"
                      >
                        {doneForSelected
                          ? `Already Checked In (${selectedDate})`
                          : `${resolvedSource === 'manual' ? 'Manual Check-In' : 'Confirm QR Check-In'} (${selectedDate})`}
                      </button>
                      {doneForSelected && (
                        <Link href="/admin/attendance" className="text-xs text-[#6b1426] underline">
                          Reverse →
                        </Link>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Volunteer Meal Quantity Allocation Card (NO meal counter needed!) */}
              <div className="bg-white rounded-2xl border border-[#dfb85d] p-5 shadow-md space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#f0e5d2] pb-2.5">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-base font-bold text-[#6b1426]">
                      <Utensils className="w-4 h-4" /> Volunteer Meal Quantity Allocation
                    </h3>
                    <p className="text-[11px] text-[#6a5256]">
                      Attendee selected meals only. Enter pass quantities for <strong>selected</strong> meals (0 to {resolved.mealConfig?.maxQtyPerMeal ?? 10}). Desk counter assignment is not required for allocation.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(resolved.meals ?? []).map((m) => (
                    <div
                      key={m.code}
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        !m.selected
                          ? 'bg-gray-50 border-gray-200 opacity-65'
                          : m.lockedByOtherVolunteer
                            ? 'bg-amber-50/70 border-amber-300'
                            : 'bg-[#fffaf0] border-[#d7b159]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase text-[#7a5c54]">
                            {m.eventDate === '2026-12-26' ? '26 Dec (Day 1)' : '27 Dec (Day 2)'}
                          </div>
                          <div className="text-sm font-bold text-[#3d0b16]">{m.nameEn}</div>
                          <div className="text-[11px] text-[#6a5256]">{m.nameGu}</div>
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          m.selected ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-600'
                        }`}>
                          {m.selected ? 'Selected' : 'Not Selected'}
                        </span>
                      </div>

                      {m.selected ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-semibold text-[#3d0b16]">Qty:</label>
                            <input
                              type="number"
                              min={m.issuedQty}
                              max={resolved.mealConfig?.maxQtyPerMeal ?? 10}
                              disabled={!m.canEditAllocation}
                              value={qtyDraft[m.code] ?? String(m.allocatedQty)}
                              onChange={(e) => setQtyDraft((prev) => ({ ...prev, [m.code]: e.target.value }))}
                              className="w-24 rounded-lg border border-[#d6c5a9] bg-white px-2.5 py-1.5 text-sm font-bold disabled:bg-gray-100"
                            />
                            <span className="text-[11px] text-[#6a5256]">
                              Issued: <strong>{m.issuedQty}</strong> • Rem: <strong>{m.remainingQty}</strong>
                            </span>
                          </div>
                          {m.allocatedQty > 0 && (
                            <div className="text-[10px] text-[#7a5c54] flex items-center gap-1">
                              {m.lockedByOtherVolunteer && <Lock className="w-3 h-3 text-amber-700" />}
                              <span>
                                Saved: {m.allocatedQty} by {m.allocatedByName ?? 'Volunteer'}
                                {m.lockedByOtherVolunteer ? ' (locked — Admin edit only)' : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs italic text-gray-500">Disabled — not selected by attendee.</div>
                      )}
                    </div>
                  ))}
                </div>

                {(resolved.meals ?? []).some((m) => m.selected && m.canEditAllocation && m.allocatedQty > 0) && (
                  <input
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Reason for changing an existing allocation (required when editing >0 allocation)..."
                    className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-xs"
                  />
                )}

                <button
                  type="button"
                  disabled={savingAlloc}
                  onClick={() => void saveMealAllocations()}
                  className="w-full rounded-xl bg-[#6b1426] text-white py-3 text-sm font-bold hover:bg-[#5e1020] disabled:opacity-60"
                >
                  {savingAlloc ? 'Saving Allocations...' : 'Confirm Meal Pass Allocations (Audit Logged)'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'issue' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 space-y-3 shadow-sm">
            <label className="block text-xs font-bold text-[#3d0b16]">
              1. Select Assigned Meal Distribution Counter *
            </label>
            <select
              value={selectedCounterId}
              onChange={(e) => { setSelectedCounterId(e.target.value); setIssueResolved(null); setIssueMobileMatches([]); setIssueMobileSearched(false); }}
              className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm bg-white"
            >
              <option value="">-- Choose Meal Counter --</option>
              {counters.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.assignedToMe || c.status !== 'active'}>
                  {c.name} ({c.code}){!c.assignedToMe ? ' — Not Assigned' : c.status !== 'active' ? ' — Inactive' : ''}
                </option>
              ))}
            </select>
            {counters.filter((c) => c.assignedToMe && c.status === 'active').length === 0 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                No active meal counter is assigned to your account. Ask an Admin to assign you in Meal Counters.
              </p>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[#f0e5d2]">
              <span className="text-xs font-bold text-[#3d0b16]">2. Scan QR, Enter Registration ID, or Mobile Number</span>
              <button
                type="button"
                disabled={!selectedCounterId}
                onClick={() => setIssueScanActive((s) => !s)}
                className="text-xs font-semibold text-[#6b1426] underline disabled:opacity-40"
              >
                {issueScanActive ? 'Pause Camera' : 'Open Camera'}
              </button>
            </div>
            {issueScanActive && selectedCounterId && (
              <WebQrScanner active={issueScanActive} onDecoded={(txt) => { setIssueMobileMatches([]); setIssueMobileSearched(false); void resolvePass({ qrToken: txt }, 'qr', 'issue'); }} />
            )}

            <form
              onSubmit={(e) => void lookupForIssue(e)}
              className="flex gap-2"
            >
              <input
                value={issueManualId}
                onChange={(e) => setIssueManualId(e.target.value)}
                placeholder="AM26-000001 or Mobile (9876543210)"
                disabled={!selectedCounterId}
                className="flex-1 rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm"
              />
              <button type="submit" disabled={!selectedCounterId} className="rounded-xl bg-[#6b1426] text-white px-4 py-2 text-sm font-bold disabled:opacity-40">
                Fetch
              </button>
            </form>

            {issueMobileSearched && issueMobileMatches.length > 0 && !issueResolved && (
              <div className="space-y-2 pt-2 border-t border-[#f2e8da]">
                {issueMobileMatches.length > 1 && (
                  <div className="rounded-lg bg-[#fff8e6] border border-[#dfb85d] px-3 py-2 text-xs text-[#4a2b0d] flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>{issueMobileMatches.length} people share this mobile number — verify the name and select the right person.</span>
                  </div>
                )}
                {issueMobileMatches.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#eadbc1] bg-[#fffaf0] px-3.5 py-2.5">
                    <div>
                      <div className="text-sm font-bold text-[#3d0b16]">{m.full_name}</div>
                      <div className="text-[11px] text-[#6a5256]">
                        <span className="font-mono font-bold text-[#6b1426]">{m.registration_id}</span>
                        {' • '}{m.schools?.name_en ?? '—'}
                        {' • '}Batch {m.last_study_year ?? '—'}
                        {(m.village || m.current_city) ? ` • ${m.village ?? m.current_city}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setIssueMobileMatches([]); setIssueMobileSearched(false); void resolvePass({ registrationId: m.registration_id }, 'manual', 'issue'); }}
                      className="rounded-lg bg-[#6b1426] text-white px-3.5 py-1.5 text-xs font-bold hover:bg-[#5e1020]"
                    >
                      Select
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {issueResolved && activeCounter && (
            <div className="bg-white rounded-2xl border-2 border-[#6b1426] p-5 shadow-md space-y-4">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-[#6b1426] bg-[#f6ebd1] px-2.5 py-1 rounded">{issueResolved.registrationId}</span>
                  <div className="text-xl font-bold text-[#3d0b16] mt-1">{issueResolved.fullName}</div>
                  <div className="text-xs text-[#6a5256]">{activeCounter.name}</div>
                </div>
              </div>

              {activeCounterMeal ? (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-[#faf4ea] border border-[#eadbc1] p-3">
                      <div className="text-[11px] text-[#6a5256]">Allocated</div>
                      <div className="text-2xl font-bold text-[#3d0b16]">{activeCounterMeal.allocatedQty}</div>
                    </div>
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                      <div className="text-[11px] text-emerald-700">Already Issued</div>
                      <div className="text-2xl font-bold text-emerald-900">{activeCounterMeal.issuedQty}</div>
                    </div>
                    <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] p-3">
                      <div className="text-[11px] text-[#6b1426]">Remaining</div>
                      <div className="text-2xl font-bold text-[#6b1426]">{activeCounterMeal.remainingQty}</div>
                    </div>
                  </div>

                  {activeCounterMeal.allocatedQty <= 0 ? (
                    <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs text-amber-900 font-semibold">
                      No passes have been allocated for this meal yet. Allocate first in the &ldquo;QR / Allocate&rdquo; tab.
                    </div>
                  ) : activeCounterMeal.remainingQty <= 0 ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3 text-xs text-emerald-900 font-semibold">
                      All {activeCounterMeal.allocatedQty} allocated passes have already been issued.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="text-xs font-bold">
                          Issue Now (max {activeCounterMeal.remainingQty})
                          <input
                            type="number"
                            min={1}
                            max={activeCounterMeal.remainingQty}
                            value={issueQtyInput}
                            onChange={(e) => setIssueQtyInput(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-base font-bold"
                          />
                        </label>
                        <label className="text-xs font-bold sm:col-span-2">
                          Note (optional)
                          <input
                            value={issueNote}
                            onChange={(e) => setIssueNote(e.target.value)}
                            placeholder="e.g. Partial handover to family member"
                            className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm"
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        disabled={issuing}
                        onClick={() => void issuePasses()}
                        className="w-full rounded-xl bg-emerald-700 text-white py-3 text-sm font-bold hover:bg-emerald-800 disabled:opacity-60"
                      >
                        {issuing ? 'Recording Issuance...' : `Issue ${issueQtyInput} Physical Pass(es)`}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-red-700">Meal type not found for selected counter.</div>
              )}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm space-y-2">
            <h3 className="text-xs font-bold text-[#3d0b16] uppercase tracking-wide">Recent Counter Issuance History</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-[#6a5256] border-b border-[#f2e8da]">
                  <tr><th className="py-1.5">Reg ID</th><th>Attendee</th><th>Counter</th><th>Qty</th><th>Issued By</th><th>Time</th></tr>
                </thead>
                <tbody className="divide-y divide-[#f5ece0]">
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="py-1.5 font-mono text-[#6b1426] font-bold">{h.event_registrations?.registration_id ?? '—'}</td>
                      <td>{h.event_registrations?.full_name ?? '—'}</td>
                      <td>{h.meal_counters?.name ?? '—'}</td>
                      <td className="font-bold">{h.issued_qty}</td>
                      <td>{h.profiles?.full_name ?? '—'}</td>
                      <td className="text-[#6a5256]">{new Date(h.issued_at).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                  {history.length === 0 && (
                    <tr><td colSpan={6} className="py-4 text-center text-[#6a5256]">No passes issued yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
