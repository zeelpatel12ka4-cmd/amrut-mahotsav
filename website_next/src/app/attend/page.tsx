'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Phone,
  Search,
  UserPlus,
  Download,
  ArrowLeft,
  AlertTriangle,
  Users,
  CalendarDays,
} from 'lucide-react';
import { API_BASE, apiRequest, ApiError, type PublicConfig, type PublicSchool } from '@/lib/api';
import { useI18n } from '@/i18n/context';
import { LangToggle } from '@/components/LangToggle';

interface LookupMatch {
  kind: 'registered' | 'preregistered';
  id: string;
  registrationId: string | null;
  fullName: string;
  maskedMobile: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  missingSchool: boolean;
  missingYear: boolean;
  day1CheckedIn: boolean;
  day2CheckedIn: boolean;
  alreadyCheckedInToday: boolean;
  checkedInTime: string | null;
}

interface LookupResponse {
  activeEventDate: string;
  day1Date: string;
  day2Date: string;
  matches: LookupMatch[];
}

interface ConfirmedPass {
  id: string;
  registrationId: string;
  fullName: string;
  schoolNameGu: string;
  lastStudyYear: number | null;
  eventDate: string;
  promoted: boolean;
  attendanceMarked?: boolean;
  day1CheckedIn?: boolean;
  day2CheckedIn?: boolean;
  qrPayloadUrl: string;
  capabilityToken: string;
}

export default function QuickAttendPage() {
  const { locale } = useI18n();
  const isGu = locale === 'gu';

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [mobile, setMobile] = useState('');
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [activeDate, setActiveDate] = useState<string>('');
  const [matches, setMatches] = useState<LookupMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedPass | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Per-card optional overrides when a pre-registered row has missing School or Year
  const [overrideSchool, setOverrideSchool] = useState<Record<string, string>>({});
  const [overrideYear, setOverrideYear] = useState<Record<string, string>>({});

  useEffect(() => {
    apiRequest<PublicConfig>('/config/public')
      .then((c) => {
        setConfig(c);
        setSchools(c.schools ?? []);
        setActiveDate(c.day1Date);
      })
      .catch(() => undefined);
  }, []);

  const handleLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = mobile.trim();
    if (cleaned.length < 6) {
      setError(isGu ? 'માન્ય મોબાઇલ નંબર દાખલ કરો.' : 'Please enter a valid mobile number.');
      return;
    }
    setSearching(true);
    setError(null);
    setConfirmed(null);
    setQrDataUrl(null);
    try {
      const data = await apiRequest<LookupResponse>('/quick-checkin/lookup', {
        method: 'POST',
        body: JSON.stringify({ mobile: cleaned }),
      });
      setMatches(data.matches);
      setActiveDate(data.activeEventDate);
      setSearched(true);
    } catch (err) {
      setMatches([]);
      setSearched(true);
      setError(
        err instanceof ApiError
          ? (isGu && err.messageGu ? err.messageGu : err.message)
          : (isGu ? 'શોધવામાં ભૂલ આવી. ફરી પ્રયાસ કરો.' : 'Lookup failed. Please try again.'),
      );
    } finally {
      setSearching(false);
    }
  };

  const handleConfirm = async (m: LookupMatch) => {
    setConfirmingId(m.id);
    setError(null);
    try {
      const yearRaw = overrideYear[m.id]?.trim();
      const parsedYear = yearRaw ? Number(yearRaw) : undefined;
      if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1930 || parsedYear > 2026)) {
        setError(isGu ? 'વર્ષ ૧૯૩૦ થી ૨૦૨૬ વચ્ચે દાખલ કરો.' : 'Enter a valid year between 1930 and 2026.');
        setConfirmingId(null);
        return;
      }

      const res = await apiRequest<ConfirmedPass>('/quick-checkin/confirm', {
        method: 'POST',
        body: JSON.stringify({
          kind: m.kind,
          id: m.id,
          mode: 'pass_only',
          eventDate: activeDate || undefined,
          overrideSchoolId: overrideSchool[m.id] || null,
          overrideYear: parsedYear ?? null,
        }),
      });
      setConfirmed(res);
      if (res.qrPayloadUrl) {
        const dataUrl = await QRCode.toDataURL(res.qrPayloadUrl, { width: 240, margin: 1 });
        setQrDataUrl(dataUrl);
      }
      // Reflect updated attendance state if user returns to family list
      setMatches((prev) =>
        prev.map((row) =>
          row.id === m.id
            ? {
                ...row,
                kind: 'registered',
                id: res.id,
                registrationId: res.registrationId,
                alreadyCheckedInToday: res.attendanceMarked ? true : row.alreadyCheckedInToday,
                day1CheckedIn: Boolean(res.day1CheckedIn ?? row.day1CheckedIn),
                day2CheckedIn: Boolean(res.day2CheckedIn ?? row.day2CheckedIn),
              }
            : row,
        ),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (isGu && err.messageGu ? err.messageGu : err.message)
          : (isGu ? 'હાજરી નોંધવામાં ભૂલ આવી.' : 'Could not mark attendance.'),
      );
    } finally {
      setConfirmingId(null);
    }
  };

  const disabledByAdmin = config?.selfCheckInByMobileEnabled === false;

  return (
    <main className="min-h-screen bg-[#faf4ea] flex flex-col">
      <header className="heritage-gradient text-[#fff8ed] px-5 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#f6ebd1] hover:text-white">
            <ArrowLeft className="w-4 h-4" />
            {isGu ? 'મુખ્ય પૃષ્ઠ' : 'Home'}
          </Link>
          <LangToggle />
        </div>
        <div className="max-w-2xl mx-auto text-center pt-5 pb-7">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#e7c268]/20 border border-[#e7c268]/50 px-3 py-1 text-xs font-semibold text-[#f6e1ad] mb-3">
            <CalendarDays className="w-3.5 h-3.5" />
            {isGu ? '૨૬ અને ૨૭ ડિસેમ્બર ૨૦૨૬' : '26 & 27 December 2026'}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold">
            {isGu ? 'પૂર્વ-નોંધાયેલ QR પાસ મેળવો (મોબાઇલ નંબર દ્વારા)' : 'Get Your QR Pass by Mobile'}
          </h1>
          <p className="mt-2 text-sm text-[#f6ebd1]">
            {isGu
              ? 'તમારો મોબાઇલ નંબર દાખલ કરી QR પાસ અને ID કાર્ડ PDF મેળવો. સ્થળ પર સ્વયંસેવક QR સ્કેન કરશે અથવા કાઉન્ટર પર મંજૂરી આપશે ત્યારે તમારી હાજરી નોંધાશે.'
              : 'Enter your registered mobile number to get your official QR pass & ID card PDF. Your attendance is marked when a volunteer scans your QR code or approves check-in at the gate.'}
          </p>
        </div>
      </header>

      <section className="max-w-2xl w-full mx-auto px-4 -mt-5 pb-16 space-y-5">
        {disabledByAdmin ? (
          <div className="bg-white rounded-2xl border border-amber-300 p-6 shadow-sm text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
            <h2 className="font-bold text-lg text-[#3d0b16]">
              {isGu ? 'સેલ્ફ ચેક-ઇન હાલમાં બંધ છે' : 'Mobile Self Check-in is Currently Closed'}
            </h2>
            <p className="text-sm text-[#6a5256]">
              {isGu
                ? 'કૃપા કરીને સ્થળ પરના સ્વયંસેવક કાઉન્ટર પર જાઓ અથવા નવી નોંધણી કરો.'
                : 'Please visit a volunteer check-in counter at the venue, or register below.'}
            </p>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-xl bg-[#6b1426] text-white px-5 py-2.5 text-sm font-bold"
            >
              <UserPlus className="w-4 h-4" />
              {isGu ? 'નવી નોંધણી કરો' : 'New Registration'}
            </Link>
          </div>
        ) : confirmed ? (
          <div className={`bg-white rounded-3xl border-2 p-6 shadow-lg text-center space-y-4 ${confirmed.attendanceMarked ? 'border-emerald-500' : 'border-[#c8962e]'}`}>
            <div className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold ${confirmed.attendanceMarked ? 'bg-emerald-100 text-emerald-900' : 'bg-[#fff3d1] text-[#6b1426]'}`}>
              <CheckCircle2 className="w-5 h-5" />
              {confirmed.attendanceMarked
                ? (isGu ? 'હાજરી સફળતાપૂર્વક નોંધાઈ!' : 'Attendance Marked Successfully!')
                : (isGu ? 'QR પાસ તૈયાર છે — હાજરી બાકી છે' : 'QR Pass Ready — Attendance Pending')}
            </div>
            <div className="font-mono text-lg font-bold text-[#6b1426] bg-[#f6ebd1] border border-[#e7c268] inline-block px-4 py-1 rounded-xl">
              {confirmed.registrationId}
            </div>
            <div>
              <div className="text-2xl font-bold text-[#3d0b16]">{confirmed.fullName}</div>
              <div className="text-sm text-[#6a5256] mt-0.5">
                {confirmed.schoolNameGu || '—'} • {isGu ? 'વર્ષ' : 'Batch'} {confirmed.lastStudyYear ?? '—'}
              </div>
              <div className="mt-2 flex justify-center gap-2 text-[11px]">
                <span className={`px-2.5 py-1 rounded-full font-semibold ${confirmed.day1CheckedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                  {isGu ? 'દિવસ ૧' : 'Day 1'}: {confirmed.day1CheckedIn ? (isGu ? 'હાજર ✓' : 'Checked In ✓') : (isGu ? 'બાકી' : 'Pending')}
                </span>
                <span className={`px-2.5 py-1 rounded-full font-semibold ${confirmed.day2CheckedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                  {isGu ? 'દિવસ ૨' : 'Day 2'}: {confirmed.day2CheckedIn ? (isGu ? 'હાજર ✓' : 'Checked In ✓') : (isGu ? 'બાકી' : 'Pending')}
                </span>
              </div>
              {confirmed.promoted && (
                <div className="mt-2 text-xs font-medium text-[#6b1426]">
                  {isGu
                    ? 'તમારી પૂર્વ-નોંધણી સત્તાવાર ઇવેન્ટ પાસમાં રૂપાંતરિત થઈ ગઈ છે.'
                    : 'Your pre-registered Excel record has been converted into an official event pass.'}
                </div>
              )}
            </div>

            {qrDataUrl && (
              <div className="flex justify-center">
                <div className="p-3 bg-white rounded-2xl border border-[#eadbc1] shadow-inner">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrDataUrl} alt="Digital Entry QR Code" className="w-52 h-52" />
                </div>
              </div>
            )}

            <p className="text-xs text-[#6a5256]">
              {confirmed.attendanceMarked
                ? (isGu
                    ? 'આ QR પાસ ૨૬ અને ૨૭ ડિસેમ્બર બંને દિવસ માન્ય છે.'
                    : 'Save this pass — your QR code is valid on both 26 & 27 December 2026.')
                : (isGu
                    ? 'હાજરી નોંધાવવા માટે આ QR કોડ સ્થળ પરના સ્વયંસેવકને બતાવો (સ્કેન અથવા કાઉન્ટર મંજૂરી).'
                    : 'Show this QR code to a volunteer at the venue gate to mark your attendance (scan or counter approval).')}
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
              <a
                href={`${API_BASE}/registrations/${confirmed.id}/id-card.pdf?token=${encodeURIComponent(confirmed.capabilityToken)}`}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white px-5 py-3 text-sm font-bold hover:bg-[#5e1020]"
              >
                <Download className="w-4 h-4" />
                {isGu ? 'આઈડી કાર્ડ PDF ડાઉનલોડ કરો' : 'Download ID Card PDF'}
              </a>
              <button
                type="button"
                onClick={() => setConfirmed(null)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#d6c5a9] bg-white px-5 py-3 text-sm font-semibold text-[#3d0b16] hover:bg-[#f6ebd1]"
              >
                {matches.length > 1
                  ? (isGu ? 'પરિવારના અન્ય સભ્યની હાજરી' : 'Check in another family member')
                  : (isGu ? 'બીજો નંબર શોધો' : 'Check another mobile')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <form onSubmit={(e) => void handleLookup(e)} className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-md space-y-3">
              <label className="block text-sm font-bold text-[#3d0b16]">
                {isGu ? 'નોંધાયેલ મોબાઇલ નંબર' : 'Registered Mobile Number'}
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Phone className="w-4 h-4 text-[#6b1426] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder={isGu ? 'દા.ત. 9876543210' : 'e.g. 9876543210'}
                    className="w-full rounded-xl border border-[#d6c5a9] pl-10 pr-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-[#c8962e]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white px-6 py-3 text-sm font-bold hover:bg-[#5e1020] disabled:opacity-60"
                >
                  <Search className="w-4 h-4" />
                  {searching
                    ? (isGu ? 'શોધી રહ્યા છીએ...' : 'Searching...')
                    : (isGu ? 'મારું નામ શોધો' : 'Find My Name')}
                </button>
              </div>
              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-medium">
                  {error}
                </div>
              )}
            </form>

            {searched && matches.length === 0 && !error && (
              <div className="bg-white rounded-2xl border border-[#eadbc1] p-6 text-center space-y-3 shadow-sm">
                <p className="font-bold text-[#3d0b16]">
                  {isGu
                    ? 'આ મોબાઇલ નંબર સાથે કોઈ પૂર્વ-નોંધાયેલ નામ મળ્યું નથી.'
                    : 'No pre-registered record found for this mobile number.'}
                </p>
                <p className="text-xs text-[#6a5256]">
                  {isGu
                    ? 'ચિંતા કરશો નહીં — તમે માત્ર ૧ મિનિટમાં નવી નોંધણી કરી શકો છો.'
                    : 'No worries — you can create a new registration in under a minute.'}
                </p>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#e7c268] text-[#3d0b16] px-5 py-2.5 text-sm font-bold hover:bg-[#f0d07e]"
                >
                  <UserPlus className="w-4 h-4" />
                  {isGu ? 'નવી નોંધણી કરો' : 'Create New Registration'}
                </Link>
              </div>
            )}

            {matches.length > 0 && (
              <div className="space-y-3">
                {matches.length > 1 && (
                  <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] px-4 py-3 flex items-start gap-2.5 text-xs text-[#4a2b0d]">
                    <Users className="w-4 h-4 shrink-0 mt-0.5 text-[#8a5a10]" />
                    <span>
                      {isGu
                        ? `આ મોબાઇલ નંબર પર ${matches.length} નામો મળ્યા છે (પરિવારના સભ્યો). કૃપા કરીને તમારું સાચું નામ પસંદ કરો.`
                        : `${matches.length} records share this mobile number (family members). Please select the correct person carefully.`}
                    </span>
                  </div>
                )}

                {matches.map((m) => (
                  <div
                    key={`${m.kind}-${m.id}`}
                    className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-lg font-bold text-[#3d0b16]">{m.fullName}</div>
                        <div className="text-xs text-[#6a5256] mt-0.5">
                          {(isGu ? m.schoolNameGu : m.schoolNameEn) || (isGu ? 'શાળા નોંધાયેલ નથી' : 'School not recorded')}
                          {' • '}
                          {isGu ? 'વર્ષ' : 'Batch'} {m.lastStudyYear ?? '—'}
                          {' • '}
                          <span className="font-mono">{m.maskedMobile}</span>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                          m.kind === 'registered'
                            ? 'bg-blue-100 text-blue-900'
                            : 'bg-[#f6ebd1] text-[#6b1426]'
                        }`}
                      >
                        {m.kind === 'registered'
                          ? m.registrationId
                          : (isGu ? 'પૂર્વ-નોંધાયેલ (Excel)' : 'Pre-registered')}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <span className={`px-2.5 py-1 rounded-full font-semibold ${m.day1CheckedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                        {isGu ? 'દિવસ ૧' : 'Day 1'}: {m.day1CheckedIn ? (isGu ? 'હાજર ✓' : 'Checked In ✓') : (isGu ? 'બાકી' : 'Pending')}
                      </span>
                      <span className={`px-2.5 py-1 rounded-full font-semibold ${m.day2CheckedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                        {isGu ? 'દિવસ ૨' : 'Day 2'}: {m.day2CheckedIn ? (isGu ? 'હાજર ✓' : 'Checked In ✓') : (isGu ? 'બાકી' : 'Pending')}
                      </span>
                    </div>

                    {m.kind === 'preregistered' && (m.missingSchool || m.missingYear) && !m.alreadyCheckedInToday && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#f2e8da]">
                        {m.missingSchool && (
                          <select
                            value={overrideSchool[m.id] ?? ''}
                            onChange={(e) => setOverrideSchool((prev) => ({ ...prev, [m.id]: e.target.value }))}
                            className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-xs bg-white"
                          >
                            <option value="">{isGu ? 'શાળા પસંદ કરો (મરજિયાત)' : 'Add school (optional)'}</option>
                            {schools.map((s) => (
                              <option key={s.id} value={s.id}>{isGu ? s.name_gu : s.name_en}</option>
                            ))}
                          </select>
                        )}
                        {m.missingYear && (
                          <input
                            type="number"
                            min={1930}
                            max={2026}
                            value={overrideYear[m.id] ?? ''}
                            onChange={(e) => setOverrideYear((prev) => ({ ...prev, [m.id]: e.target.value }))}
                            placeholder={isGu ? 'છેલ્લું અભ્યાસ વર્ષ (મરજિયાત)' : 'Last study year (optional)'}
                            className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-xs"
                          />
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={confirmingId === m.id}
                      onClick={() => void handleConfirm(m)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white py-3 text-sm font-bold hover:bg-[#5e1020] disabled:opacity-60 transition"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {confirmingId === m.id
                        ? (isGu ? 'પાસ તૈયાર થઈ રહ્યો છે...' : 'Generating pass...')
                        : m.alreadyCheckedInToday
                          ? (isGu ? 'QR પાસ ફરી જુઓ (આજે હાજર ✓)' : 'View QR Pass (Checked In ✓)')
                          : (isGu ? 'મારો QR પાસ મેળવો' : 'Get My QR Pass')}
                    </button>
                  </div>
                ))}

                <div className="text-center pt-2">
                  <Link href="/register" className="text-xs font-semibold text-[#6b1426] underline">
                    {isGu
                      ? 'યાદીમાં તમારું નામ નથી? નવી નોંધણી કરો →'
                      : "Don't see your name? Register as a new alumni →"}
                  </Link>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
