'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertTriangle, XCircle, Search, Phone, QrCode, Users } from 'lucide-react';
import { apiRequest, ApiError } from '@/lib/api';
import { WebQrScanner } from '@/components/WebQrScanner';

interface ResolvedPass {
  registrationUuid: string;
  registrationId: string;
  fullName: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  activeEventDate: string;
  day1CheckedIn: boolean;
  day2CheckedIn: boolean;
  alreadyCheckedInToday: boolean;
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

/**
 * Counter Check-in Page: Tab 1 = Quick Mobile Check-in (Excel pre-registered + registered),
 * Tab 2 = Backup Web QR Camera Scanner + AM26-ID lookup.
 */
export default function AdminCheckInBackupPage() {
  const [tab, setTab] = useState<'mobile' | 'qr'>('mobile');

  // QR scanner state
  const [scanActive, setScanActive] = useState(true);
  const [manualQuery, setManualQuery] = useState('');
  const [resolved, setResolved] = useState<ResolvedPass | null>(null);
  const [resolvedSource, setResolvedSource] = useState<'qr' | 'manual'>('qr');
  const [selectedDate, setSelectedDate] = useState<string>('2026-12-26');

  // Quick mobile state
  const [mobileQuery, setMobileQuery] = useState('');
  const [activeEventDate, setActiveEventDate] = useState('');
  const [mobileMatches, setMobileMatches] = useState<QuickMatch[]>([]);
  const [mobileSearched, setMobileSearched] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ kind: 'success' | 'warn' | 'error'; text: string } | null>(null);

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

  const resolvePass = async (payload: { qrToken?: string; registrationId?: string }, src: 'qr' | 'manual') => {
    setFeedback(null);
    setResolved(null);
    try {
      const data = await apiRequest<ResolvedPass>('/check-ins/resolve', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResolved(data);
      setResolvedSource(src);
      setSelectedDate(data.activeEventDate);
      setScanActive(false);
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
      setFeedback({ kind: 'success', text: `Checked in ${resolved.fullName} (${resolved.registrationId}) for ${selectedDate || resolved.activeEventDate}!` });
      setResolved(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ALREADY_CHECKED_IN') {
        setFeedback({ kind: 'warn', text: `${e.messageGu ?? ''} Already checked in for ${selectedDate}.` });
      } else {
        setFeedback({ kind: 'error', text: e instanceof Error ? e.message : 'Check-in failed' });
      }
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#3d0b16]">Counter Check-in (Mobile &amp; QR)</h1>
        <p className="text-xs text-[#6a5256]">Online server confirmation required • Paper sheets only when offline</p>
      </div>

      <div className="grid grid-cols-2 gap-2 bg-[#f0e5d2] p-1 rounded-xl">
        <button
          type="button"
          onClick={() => setTab('mobile')}
          className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-bold transition ${
            tab === 'mobile' ? 'bg-white text-[#6b1426] shadow-sm' : 'text-[#6a5256]'
          }`}
        >
          <Phone className="w-4 h-4" /> Quick Mobile
        </button>
        <button
          type="button"
          onClick={() => setTab('qr')}
          className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-bold transition ${
            tab === 'qr' ? 'bg-white text-[#6b1426] shadow-sm' : 'text-[#6a5256]'
          }`}
        >
          <QrCode className="w-4 h-4" /> QR Scanner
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

      {tab === 'mobile' ? (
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
      ) : (
        <>
          <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm">Camera QR Scanner</h2>
              <button
                type="button"
                onClick={() => { setScanActive((s) => !s); setResolved(null); }}
                className="text-xs font-semibold text-[#6b1426] underline"
              >
                {scanActive ? 'Pause Camera' : 'Resume Camera'}
              </button>
            </div>
            <WebQrScanner active={scanActive} onDecoded={(txt) => void resolvePass({ qrToken: txt }, 'qr')} />

        <form
          onSubmit={(e) => { e.preventDefault(); if (manualQuery.trim()) void resolvePass({ registrationId: manualQuery.trim() }, 'manual'); }}
          className="flex gap-2 pt-2 border-t border-[#f0e5d2]"
        >
          <input
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
            placeholder="Manual Check-in ID: AM26-000001"
            className="flex-1 rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm"
          />
          <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#6b1426] text-white px-4 py-2 text-sm font-semibold">
            <Search className="w-4 h-4" /> Manual Lookup
          </button>
        </form>
      </div>

      {resolved && (
        <div className="bg-white rounded-2xl border-2 border-[#c8962e] p-5 shadow-md space-y-3">
          <div className="flex justify-between items-center gap-2">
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
          <div className="text-xl font-bold">{resolved.fullName}</div>
          <div className="text-sm text-[#6a5256]">{resolved.schoolNameGu} • Batch {resolved.lastStudyYear ?? '—'}</div>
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
              <>
                <button
                  type="button"
                  disabled={doneForSelected}
                  onClick={() => void confirmCheckIn(resolvedSource === 'manual' ? 'manual_web' : 'qr_web')}
                  className="w-full rounded-xl bg-emerald-700 text-white py-3 font-bold text-base hover:bg-emerald-800 disabled:bg-amber-600"
                >
                  {doneForSelected
                    ? `Already Checked In (${selectedDate})`
                    : `${resolvedSource === 'manual' ? 'Manual Check-In' : 'Confirm QR Check-In'} (${selectedDate})`}
                </button>
                {doneForSelected && (
                  <Link href="/admin/attendance" className="block text-center text-xs text-[#6b1426] underline">
                    Need to undo an accidental check-in? Open Attendance &amp; Reverse w/ reason →
                  </Link>
                )}
              </>
            );
          })()}
        </div>
      )}
        </>
      )}
    </div>
  );
}
