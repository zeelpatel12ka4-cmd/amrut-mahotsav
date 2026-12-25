'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  Utensils,
  RotateCcw,
} from 'lucide-react';
import {
  API_BASE,
  FALLBACK_MEAL_TYPES,
  apiRequest,
  ApiError,
  type MealCopy,
  type MealType,
  type PublicConfig,
  type PublicSchool,
} from '@/lib/api';
import { useI18n } from '@/i18n/context';
import { LangToggle } from '@/components/LangToggle';
import { MealSelectionGrid } from '@/components/MealSelectionGrid';

interface LookupMatch {
  kind: 'registered' | 'preregistered';
  id: string;
  registrationId: string | null;
  fullName: string;
  maskedMobile: string;
  schoolNameGu: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  village?: string | null;
  missingSchool: boolean;
  missingYear: boolean;
  day1CheckedIn: boolean;
  day2CheckedIn: boolean;
  alreadyCheckedInToday: boolean;
  checkedInTime: string | null;
  hasMealSelections?: boolean;
  selectedMealCodes?: string[];
  selectedMealQuantities?: Record<string, number>;
  mealEditsAllowed?: boolean;
  mealEditLockReason?: 'deadline_passed' | 'edits_locked' | null;
}

interface LookupResponse {
  activeEventDate: string;
  day1Date: string;
  day2Date: string;
  mealTypes?: MealType[];
  mealCopy?: MealCopy;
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
  selectedMealCodes?: string[];
  selectedMealQuantities?: Record<string, number>;
  qrPayloadUrl: string;
  capabilityToken: string;
}

/**
 * Exact Pre-Registered Alumni Workflow (Part 4 + Correction #6):
 * 1. Enter Mobile -> Check In / Find My Name
 * 2. Display ALL matching records (NEVER auto-select even if only 1 or shared family mobile!)
 * 3. User explicitly selects their own record
 * 4. Show 6-meal checkbox selection BEFORE final QR generation (pre-filled if saved previously)
 * 5. Confirm / Continue -> atomically save preferences (and promote if needed, preserving ID/QR)
 *    If saving fails, show Retry and NEVER reveal final QR state!
 * 6. After save succeeds, show QR Pass + ID Card PDF (attendance remains PENDING until volunteer scans).
 */
export default function QuickAttendPage() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const isGu = locale === 'gu';

  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [mealTypes, setMealTypes] = useState<MealType[]>(FALLBACK_MEAL_TYPES);
  const [mealCopy, setMealCopy] = useState<MealCopy | undefined>(undefined);

  const [mobile, setMobile] = useState('');
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [activeDate, setActiveDate] = useState<string>('');
  const [matches, setMatches] = useState<LookupMatch[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Explicit Step 2 state (must select attendee first, then select meals before QR!)
  const [selectedMatch, setSelectedMatch] = useState<LookupMatch | null>(null);
  const [mealCodes, setMealCodes] = useState<string[]>([]);
  const [mealQuantities, setMealQuantities] = useState<Record<string, number>>({});
  const [savingMeals, setSavingMeals] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [confirmed, setConfirmed] = useState<ConfirmedPass | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [overrideSchool, setOverrideSchool] = useState<Record<string, string>>({});
  const [overrideYear, setOverrideYear] = useState<Record<string, string>>({});

  useEffect(() => {
    apiRequest<PublicConfig>('/config/public')
      .then((c) => {
        setConfig(c);
        setSchools(c.schools ?? []);
        setActiveDate(c.day1Date);
        if (c.mealTypes?.length) setMealTypes(c.mealTypes);
        if (c.mealCopy) setMealCopy(c.mealCopy);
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
    setSaveError(null);
    setSelectedMatch(null);
    setConfirmed(null);
    setQrDataUrl(null);
    try {
      const data = await apiRequest<LookupResponse>('/quick-checkin/lookup', {
        method: 'POST',
        body: JSON.stringify({ mobile: cleaned }),
      });
      setMatches(data.matches);
      setActiveDate(data.activeEventDate);
      if (data.mealTypes?.length) setMealTypes(data.mealTypes);
      if (data.mealCopy) setMealCopy(data.mealCopy);
      setSearched(true);
      if (data.matches.length === 0) {
        // Not registered or pre-registered -> automatically open Registration with mobile pre-filled!
        setTimeout(() => {
          router.push(`/register?mobile=${encodeURIComponent(cleaned)}`);
        }, 650);
      }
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

  const openMealSelection = (m: LookupMatch) => {
    setSelectedMatch(m);
    const codes = m.selectedMealCodes ?? [];
    setMealCodes(codes);
    const qmap: Record<string, number> = {};
    for (const c of codes) {
      qmap[c] = Math.max(1, m.selectedMealQuantities?.[c] ?? 1);
    }
    setMealQuantities(qmap);
    setSaveError(null);
    setError(null);
  };

  const handleSaveAndGenerateQr = async () => {
    if (!selectedMatch) return;
    setSavingMeals(true);
    setSaveError(null);
    try {
      const yearRaw = overrideYear[selectedMatch.id]?.trim();
      const parsedYear = yearRaw ? Number(yearRaw) : undefined;
      if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1930 || parsedYear > 2026)) {
        setSaveError(isGu ? 'વર્ષ ૧૯૩૦ થી ૨૦૨૬ વચ્ચે દાખલ કરો.' : 'Enter a valid year between 1930 and 2026.');
        setSavingMeals(false);
        return;
      }

      const editsLocked = selectedMatch.mealEditsAllowed === false;
      const res = await apiRequest<ConfirmedPass>('/quick-checkin/confirm', {
        method: 'POST',
        body: JSON.stringify({
          kind: selectedMatch.kind,
          id: selectedMatch.id,
          mode: 'pass_only',
          eventDate: activeDate || undefined,
          overrideSchoolId: overrideSchool[selectedMatch.id] || null,
          overrideYear: parsedYear ?? null,
          ...(editsLocked ? {} : {
            selectedMealCodes: mealCodes,
            mealSelections: mealCodes.map((code) => ({
              mealCode: code,
              quantity: Math.max(1, mealQuantities[code] ?? 1),
            })),
            mealSelectionsSubmitted: true,
          }),
        }),
      });
      setConfirmed(res);
      if (res.qrPayloadUrl) {
        const dataUrl = await QRCode.toDataURL(res.qrPayloadUrl, { width: 240, margin: 1 });
        setQrDataUrl(dataUrl);
      }
      setMatches((prev) =>
        prev.map((row) =>
          row.id === selectedMatch.id
            ? {
                ...row,
                kind: 'registered',
                id: res.id,
                registrationId: res.registrationId,
                hasMealSelections: true,
                selectedMealCodes: res.selectedMealCodes ?? mealCodes,
                selectedMealQuantities: res.selectedMealQuantities ?? mealQuantities,
                day1CheckedIn: Boolean(res.day1CheckedIn ?? row.day1CheckedIn),
                day2CheckedIn: Boolean(res.day2CheckedIn ?? row.day2CheckedIn),
              }
            : row,
        ),
      );
      setSelectedMatch(null);
    } catch (err) {
      // CRITICAL: On failure, NEVER show final QR state — stay on Meal Selection with Retry!
      setSaveError(
        err instanceof ApiError
          ? (isGu && err.messageGu ? err.messageGu : err.message)
          : (isGu ? 'ભોજન પાસ પસંદગી સાચવવામાં ભૂલ આવી. ફરી પ્રયાસ કરો.' : 'Could not save meal preferences. Please retry.'),
      );
    } finally {
      setSavingMeals(false);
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
            {isGu ? 'નોંધાયેલ છો? / QR પાસ મેળવો' : 'Registered? / Get QR Pass'}
          </h1>
          <p className="mt-2 text-sm text-[#f6ebd1]">
            {isGu
              ? 'પહેલા તમારો મોબાઇલ નંબર દાખલ કરી ચકાસો. નોંધાયેલ હશો તો ભોજન પસંદ કરી QR પાસ મળશે; ન હોવ તો નવી નોંધણીનું પેજ આપમેળે ખુલશે.'
              : 'First check your mobile number. If registered or pre-registered, select your name & meals to get your QR pass; otherwise the registration form opens automatically.'}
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
            </div>

            {qrDataUrl && (
              <div className="flex justify-center">
                <div className="p-3 bg-white rounded-2xl border border-[#eadbc1] shadow-inner">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrDataUrl} alt="Digital Entry QR Code" className="w-52 h-52" />
                </div>
              </div>
            )}

            {!confirmed.attendanceMarked && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-left text-xs sm:text-sm text-emerald-950 space-y-1">
                <p className="font-bold text-emerald-900">{t.mealPassNoticeTitle}</p>
                <p className="leading-relaxed">{t.mealPassNoticeBody}</p>
              </div>
            )}

            <div className="rounded-xl bg-[#fffaf0] border border-[#eadbc1] p-3 text-left text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-[#6b1426]">
                <Utensils className="w-3.5 h-3.5" />
                <span>{isGu ? 'સાચવેલ ભોજન પાસ પસંદગી' : 'Saved Meal Preferences'}</span>
              </div>
              {(() => {
                const codes = confirmed.selectedMealCodes ?? [];
                const qtys = confirmed.selectedMealQuantities ?? mealQuantities;
                const chosen = mealTypes.filter((m) => codes.includes(m.code));
                if (chosen.length === 0) {
                  return <p className="text-[#6a5256]">{isGu ? 'કોઈ ભોજન પસંદ કરેલ નથી.' : 'No meals selected.'}</p>;
                }
                return (
                  <ul className="list-disc pl-4 space-y-0.5 text-[#3d0b16]">
                    {chosen.map((m) => (
                      <li key={m.code}>
                        {m.event_date === '2026-12-26' ? (isGu ? '26 ડિસે.' : '26 Dec') : (isGu ? '27 ડિસે.' : '27 Dec')} — {isGu ? m.name_gu : m.name_en}
                        <span className="ml-1 font-bold text-[#6b1426]">× {Math.max(1, qtys[m.code] ?? 1)}</span>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </div>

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
                  ? (isGu ? 'પરિવારના અન્ય સભ્ય પસંદ કરો' : 'Select another family member')
                  : (isGu ? 'બીજો નંબર શોધો' : 'Check another mobile')}
              </button>
            </div>
          </div>
        ) : selectedMatch ? (
          /* STEP 2: Explicit Meal Selection BEFORE Final QR Generation */
          <div className="bg-white rounded-3xl border border-[#dfb85d] p-5 sm:p-6 shadow-lg space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#f2e8da] pb-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b1426]">
                  {isGu ? 'પગલું ૨ / ૨ — ભોજન પાસ પસંદગી' : 'Step 2 of 2 — Meal Pass Selection'}
                </div>
                <div className="text-xl font-bold text-[#3d0b16] mt-0.5">{selectedMatch.fullName}</div>
                <div className="text-xs text-[#6a5256]">
                  {(isGu ? selectedMatch.schoolNameGu : selectedMatch.schoolNameEn) || '—'} • {isGu ? 'વર્ષ' : 'Batch'} {selectedMatch.lastStudyYear ?? '—'} • <span className="font-mono">{selectedMatch.maskedMobile}</span>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#f6ebd1] text-[#6b1426] shrink-0">
                {selectedMatch.kind === 'registered' ? selectedMatch.registrationId : (isGu ? 'પૂર્વ-નોંધાયેલ' : 'Pre-registered')}
              </span>
            </div>

            {selectedMatch.kind === 'preregistered' && (selectedMatch.missingSchool || selectedMatch.missingYear) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectedMatch.missingSchool && (
                  <select
                    value={overrideSchool[selectedMatch.id] ?? ''}
                    onChange={(e) => setOverrideSchool((prev) => ({ ...prev, [selectedMatch.id]: e.target.value }))}
                    className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-xs bg-white"
                  >
                    <option value="">{isGu ? 'શાળા પસંદ કરો (મરજિયાત)' : 'Add school (optional)'}</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>{isGu ? s.name_gu : s.name_en}</option>
                    ))}
                  </select>
                )}
                {selectedMatch.missingYear && (
                  <input
                    type="number"
                    min={1930}
                    max={2026}
                    value={overrideYear[selectedMatch.id] ?? ''}
                    onChange={(e) => setOverrideYear((prev) => ({ ...prev, [selectedMatch.id]: e.target.value }))}
                    placeholder={isGu ? 'અભ્યાસ વર્ષ (મરજિયાત)' : 'Passing year (optional)'}
                    className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-xs"
                  />
                )}
              </div>
            )}

            <MealSelectionGrid
              locale={locale}
              mealTypes={mealTypes}
              mealCopy={mealCopy}
              selectedCodes={mealCodes}
              onChange={setMealCodes}
              quantities={mealQuantities}
              onQuantitiesChange={setMealQuantities}
              maxQty={config?.mealConfig?.maxQtyPerMeal ?? 10}
              disabled={selectedMatch.mealEditsAllowed === false}
              lockMessage={
                selectedMatch.mealEditsAllowed === false
                  ? selectedMatch.mealEditLockReason === 'deadline_passed'
                    ? (isGu ? 'ભોજન પસંદગીની સમયમર્યાદા પૂર્ણ થઈ ગઈ છે — અગાઉ સાચવેલ પસંદગી બતાવેલ છે.' : 'Meal selection deadline has passed — showing saved selections.')
                    : (isGu ? 'ભોજન પસંદગી લોક છે — અગાઉ સાચવેલ પસંદગી બતાવેલ છે.' : 'Meal selections are locked — showing saved selections.')
                  : null
              }
            />

            {saveError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-3 text-xs text-red-900 space-y-2">
                <div className="font-semibold">{saveError}</div>
                <div className="text-[11px]">{isGu ? 'ભોજન પસંદગી સાચવાઈ નથી તેથી QR પાસ બતાવેલ નથી.' : 'QR pass is withheld until preferences are saved successfully.'}</div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={savingMeals}
                onClick={() => { setSelectedMatch(null); setSaveError(null); }}
                className="rounded-xl border border-[#d6c5a9] bg-white px-4 py-3 text-sm font-semibold text-[#3d0b16] hover:bg-[#f6ebd1]"
              >
                ← {isGu ? 'પાછા જાઓ' : 'Back'}
              </button>
              <button
                type="button"
                disabled={savingMeals}
                onClick={() => void handleSaveAndGenerateQr()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white py-3 text-sm font-bold hover:bg-[#5e1020] disabled:opacity-60"
              >
                {saveError ? <RotateCcw className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                {savingMeals
                  ? (isGu ? 'સાચવી રહ્યા છીએ...' : 'Saving & preparing QR...')
                  : saveError
                    ? (isGu ? 'ફરી પ્રયાસ કરો (Retry)' : 'Retry Save & Continue')
                    : (isGu ? 'કન્ફર્મ કરો અને QR પાસ મેળવો' : 'Confirm & Continue to QR Pass')}
              </button>
            </div>
          </div>
        ) : (
          /* STEP 1: Mobile Lookup + Explicit Record Selection */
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
                    : (isGu ? 'ચેક ઇન / શોધો' : 'Check In')}
                </button>
              </div>
              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 font-medium">
                  {error}
                </div>
              )}
            </form>

            {searched && matches.length === 0 && !error && (
              <div className="bg-white rounded-2xl border border-[#dfb85d] p-6 text-center space-y-3 shadow-sm">
                <p className="font-bold text-[#3d0b16]">
                  {isGu
                    ? 'આ મોબાઇલ નંબર નોંધાયેલ નથી — નોંધણી પેજ ખુલી રહ્યું છે...'
                    : 'This number is not registered yet — opening registration page...'}
                </p>
                <p className="text-xs text-[#6a5256]">
                  {isGu
                    ? 'જો પેજ આપમેળે ન ખુલે તો નીચેના બટન પર ક્લિક કરો.'
                    : 'If it does not open automatically, click the button below.'}
                </p>
                <Link
                  href={`/register?mobile=${encodeURIComponent(mobile.trim())}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#e7c268] text-[#3d0b16] px-5 py-2.5 text-sm font-bold hover:bg-[#f0d07e]"
                >
                  <UserPlus className="w-4 h-4" />
                  {isGu ? 'નવી નોંધણી કરો' : 'Open Registration Form'}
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
                        : `${matches.length} records share this mobile number (family members). Please select the correct person before meal selection and QR generation.`}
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
                          {m.village ? ` • ${m.village}` : ''}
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
                      {m.hasMealSelections && (
                        <span className="px-2.5 py-1 rounded-full font-semibold bg-[#f6ebd1] text-[#6b1426]">
                          <Utensils className="w-3 h-3 inline mr-1" />
                          {isGu ? `${(m.selectedMealCodes ?? []).length} ભોજન પસંદ` : `${(m.selectedMealCodes ?? []).length} meals saved`}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openMealSelection(m)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white py-3 text-sm font-bold hover:bg-[#5e1020] transition"
                    >
                      <Utensils className="w-4 h-4" />
                      {m.hasMealSelections
                        ? (isGu ? 'ભોજન પસંદગી જુઓ / બદલો અને QR મેળવો →' : 'Review Meals & View QR Pass →')
                        : (isGu ? 'આ નામ પસંદ કરો અને ભોજન પાસ પસંદ કરો →' : 'Select & Choose Meals →')}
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
