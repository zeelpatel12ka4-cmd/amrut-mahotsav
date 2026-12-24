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
} from 'lucide-react';
import { apiRequest, ApiError, type MealConfig, type MealCounter, type MealStatusRow } from '@/lib/api';
import { WebQrScanner } from '@/components/WebQrScanner';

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
 *   Tab 2: QR Scan -> Attendance + Volunteer Meal Quantity Allocation (desk-optional, selected meals ONLY)
 *   Tab 3: Counter Pass Issuance (assigned meal counter REQUIRED, atomic partial/full issuance)
 */
export default function AdminCheckInBackupPage() {
  const [tab, setTab] = useState<'mobile' | 'qr' | 'issue'>('qr');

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

  const activeCounter = counters.find((c) => c.id === selectedCounterId) ?? null;
  const activeCounterMeal = issueResolved?.meals?.find((m) => m.mealTypeId === activeCounter?.meal_type_id) ?? null;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#3d0b16]">Check-in, Meal Allocation &amp; Counter Distribution</h1>
        <p className="text-xs text-[#6a5256]">Attendance, quantity allocation (desk-optional), and physical counter issuance are separate audited operations.</p>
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
              onChange={(e) => { setSelectedCounterId(e.target.value); setIssueResolved(null); }}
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
              <span className="text-xs font-bold text-[#3d0b16]">2. Scan Attendee QR or Lookup ID</span>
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
              <WebQrScanner active={issueScanActive} onDecoded={(txt) => void resolvePass({ qrToken: txt }, 'qr', 'issue')} />
            )}

            <form
              onSubmit={(e) => { e.preventDefault(); if (issueManualId.trim() && selectedCounterId) void resolvePass({ registrationId: issueManualId.trim() }, 'manual', 'issue'); }}
              className="flex gap-2"
            >
              <input
                value={issueManualId}
                onChange={(e) => setIssueManualId(e.target.value)}
                placeholder="Registration ID: AM26-000001"
                disabled={!selectedCounterId}
                className="flex-1 rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm"
              />
              <button type="submit" disabled={!selectedCounterId} className="rounded-xl bg-[#6b1426] text-white px-4 py-2 text-sm font-bold disabled:opacity-40">
                Fetch
              </button>
            </form>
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
