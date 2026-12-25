'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { ArrowLeft, CheckCircle2, Download, AlertTriangle, Utensils } from 'lucide-react';
import { useI18n } from '@/i18n/context';
import { LangToggle } from '@/components/LangToggle';
import { MealSelectionGrid } from '@/components/MealSelectionGrid';
import {
  API_BASE,
  FALLBACK_MEAL_TYPES,
  apiRequest,
  ApiError,
  type PublicConfig,
} from '@/lib/api';

interface RegResult {
  id: string;
  registrationId: string;
  qrPayloadUrl: string;
  capabilityToken: string;
  mobileVerified: boolean;
  duplicateWarnings: number;
  currentAddress?: string;
  occupation?: string | null;
  selectedMealCodes?: string[];
  selectedMealQuantities?: Record<string, number>;
}

export default function RegisterPage() {
  const { locale, t } = useI18n();
  const isGu = locale === 'gu';
  const [config, setConfig] = useState<PublicConfig | null>(null);

  // Registration Form (4 active schools, Current Address required, Current Occupation optional) + 6 Meal Checkboxes
  const [firstName, setFirstName] = useState('');
  const [mobile, setMobile] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [schoolOtherText, setSchoolOtherText] = useState('');
  const [lastStudyYear, setLastStudyYear] = useState('');
  const [currentAddress, setCurrentAddress] = useState('');
  const [occupation, setOccupation] = useState('');
  const [selectedMealCodes, setSelectedMealCodes] = useState<string[]>([]);
  const [mealQuantities, setMealQuantities] = useState<Record<string, number>>({});

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{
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
  const [result, setResult] = useState<RegResult | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [idemKey] = useState(() => `web-${crypto.randomUUID()}`);

  useEffect(() => {
    apiRequest<PublicConfig>('/config/public').then(setConfig).catch(() => undefined);
    const params = new URLSearchParams(window.location.search);
    const prefill = params.get('mobile')?.trim();
    if (prefill) setMobile(prefill);
  }, []);

  const mealTypes = config?.mealTypes && config.mealTypes.length > 0 ? config.mealTypes : FALLBACK_MEAL_TYPES;

  const submitForm = async (confirmDistinct = false) => {
    setError(null);
    setDuplicateConflict(null);
    const nameTrim = firstName.trim();
    const addressTrim = currentAddress.trim();
    const occupationTrim = occupation.trim();
    if (!nameTrim) {
      setError(isGu ? 'પ્રથમ નામ દાખલ કરો.' : 'First name is required.');
      return;
    }
    if (!schoolId) {
      setError(isGu ? 'શાળા / સંસ્થા પસંદ કરો.' : 'Please select a school / institute.');
      return;
    }
    const isOtherSchool = schoolId === 'OTHER';
    const schoolOtherTrim = schoolOtherText.trim();
    if (isOtherSchool && schoolOtherTrim.length < 2) {
      setError(isGu ? 'કૃપા કરીને તમારી શાળાનું નામ દાખલ કરો.' : 'Please enter your school name.');
      return;
    }
    if (addressTrim.length < 2) {
      setError(isGu ? 'હાલનું સરનામું દાખલ કરો.' : 'Current address is required.');
      return;
    }
    const yearTrim = lastStudyYear.trim();
    const parsedYear = yearTrim ? Number(yearTrim) : null;
    if (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1930 || parsedYear > 2026)) {
      setError(isGu ? 'અભ્યાસ વર્ષ ૧૯૩૦ થી ૨૦૨૬ વચ્ચે દાખલ કરો (અથવા ખાલી રાખો).' : 'Passing year must be between 1930 and 2026 (or leave blank).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<RegResult>('/registrations', {
        method: 'POST',
        idempotencyKey: confirmDistinct ? `${idemKey}-distinct` : idemKey,
        body: JSON.stringify({
          fullName: nameTrim,
          mobile: mobile.trim(),
          schoolId: isOtherSchool ? null : schoolId,
          schoolOtherText: isOtherSchool ? schoolOtherTrim : null,
          lastStudyYear: parsedYear,
          currentAddress: addressTrim,
          occupation: occupationTrim || null,
          selectedMealCodes,
          mealSelections: selectedMealCodes.map((code) => ({
            mealCode: code,
            quantity: Math.max(1, mealQuantities[code] ?? 1),
          })),
          channel: 'web',
          confirmDistinctFromDuplicate: confirmDistinct,
        }),
      });
      setResult(res);
      if (res.qrPayloadUrl) {
        const dataUrl = await QRCode.toDataURL(res.qrPayloadUrl, { width: 260, margin: 1 });
        setQrDataUrl(dataUrl);
      }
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
        setDuplicateConflict({
          existingRegistrationId: d.existingRegistrationId,
          existingMatches: d.existingMatches ?? [],
          message: isGu ? e.messageGu ?? e.message : e.message,
        });
      } else {
        setError(e instanceof ApiError ? (isGu ? e.messageGu ?? e.message : e.message) : (isGu ? 'નોંધણી નિષ્ફળ ગઈ. ફરી પ્રયાસ કરો.' : 'Submission failed. Please retry.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    const pdfHref = `${API_BASE}/registrations/${encodeURIComponent(result.id)}/id-card.pdf?token=${encodeURIComponent(result.capabilityToken)}`;
    const savedCodes = result.selectedMealCodes ?? selectedMealCodes;
    const savedQtys = result.selectedMealQuantities ?? mealQuantities;
    const savedMeals = mealTypes.filter((m) => savedCodes.includes(m.code));

    return (
      <main className="min-h-screen bg-[#faf4ea] p-4 sm:p-8 flex items-center justify-center">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#dfb85d] shadow-lg overflow-hidden">
          <div className="heritage-gradient text-[#fff8ed] p-6 text-center">
            <CheckCircle2 className="w-12 h-12 mx-auto text-[#e7c268] mb-2" />
            <h1 className="text-xl font-bold">{t.successTitle}</h1>
            <p className="text-sm text-[#f6ebd1] mt-1">{t.eventDates}</p>
          </div>
          <div className="p-6 text-center space-y-4">
            <div className="inline-block rounded-lg bg-[#f6ebd1] border border-[#d7b159] px-5 py-2 font-bold text-[#6b1426] text-lg tracking-wider">
              {result.registrationId}
            </div>
            <div>
              <p className="font-bold text-lg text-[#3d0b16]">{firstName.trim()}</p>
              <p className="text-xs text-[#6a5256]">
                {result.currentAddress ?? currentAddress.trim()}
                {lastStudyYear.trim() ? ` • ${lastStudyYear.trim()}` : ''}
                {(result.occupation ?? occupation.trim()) ? ` • ${result.occupation ?? occupation.trim()}` : ''}
              </p>
            </div>
            {qrDataUrl && (
              <img src={qrDataUrl} alt="Event Entry QR Pass" className="mx-auto w-48 h-48 rounded-xl border border-[#e5d5bc] p-2 bg-white" />
            )}
            <div className="rounded-xl bg-emerald-50 border border-emerald-300 px-4 py-3 text-left text-xs sm:text-sm text-emerald-950 space-y-1">
              <p className="font-bold text-emerald-900">{t.mealPassNoticeTitle}</p>
              <p className="leading-relaxed">{t.mealPassNoticeBody}</p>
            </div>
            <div className="rounded-xl bg-[#fffaf0] border border-[#eadbc1] p-3 text-left text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-[#6b1426]">
                <Utensils className="w-3.5 h-3.5" />
                <span>{isGu ? 'પસંદ કરેલ ભોજન પાસ' : 'Selected Meal Preferences'}</span>
              </div>
              {savedMeals.length === 0 ? (
                <p className="text-[#6a5256]">{isGu ? 'કોઈ ભોજન પસંદ કરેલ નથી.' : 'No meals selected.'}</p>
              ) : (
                <ul className="list-disc pl-4 space-y-0.5 text-[#3d0b16]">
                  {savedMeals.map((m) => (
                    <li key={m.code}>
                      {m.event_date === '2026-12-26' ? (isGu ? '26 ડિસે.' : '26 Dec') : (isGu ? '27 ડિસે.' : '27 Dec')} — {isGu ? m.name_gu : m.name_en}
                      <span className="ml-1 font-bold text-[#6b1426]">× {Math.max(1, savedQtys[m.code] ?? 1)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="text-xs text-[#6a5256]">
              {result.mobileVerified ? 'Verified mobile contact.' : t.unverifiedMobile}
            </p>
            <a
              href={pdfHref}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#6b1426] text-white py-3 font-semibold hover:bg-[#5e1020] transition"
            >
              <Download className="w-4 h-4" />
              {t.downloadPdf}
            </a>
            <Link href="/" className="block text-sm text-[#6b1426] underline pt-1">
              ← Back to Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#faf4ea] pb-16">
      <header className="heritage-gradient text-[#fff8ed] sticky top-0 z-10 shadow">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold hover:text-[#e7c268]">
            <ArrowLeft className="w-4 h-4" />
            {t.appTitle}
          </Link>
          <LangToggle />
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 mt-5 space-y-4">
        <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] p-4 text-xs sm:text-sm text-[#4a2b0d]">
          {t.newRegBanner}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void submitForm(false); }}
          className="bg-white rounded-2xl border border-[#e5d5bc] shadow-sm p-5 sm:p-7 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0e5d2] pb-3">
            <h1 className="text-xl font-bold text-[#3d0b16]">{t.ctaRegister}</h1>
            <span className="text-xs text-[#6a5256]">{t.noPhotoNote}</span>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800">{error}</div>
          )}

          {duplicateConflict && (
            <div className="rounded-xl bg-amber-50 border-2 border-amber-400 p-4 space-y-3 text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <p className="font-bold text-sm">{t.duplicateTitle}</p>
                  <p className="text-xs mt-1">{duplicateConflict.message}</p>
                </div>
              </div>
              {(duplicateConflict.existingMatches ?? []).length > 0 && (
                <div className="space-y-2">
                  {(duplicateConflict.existingMatches ?? []).map((m) => (
                    <div key={m.id} className="bg-white rounded-xl border border-amber-300 p-3 text-xs">
                      <div className="font-bold text-[#3d0b16]">{m.fullName || 'Existing Registration'}</div>
                      <div className="text-[#6a5256]">
                        <span className="font-mono font-semibold text-[#6b1426]">{m.registrationId}</span>
                        {m.schoolNameEn || m.schoolNameGu ? ` • ${isGu ? (m.schoolNameGu || m.schoolNameEn) : (m.schoolNameEn || m.schoolNameGu)}` : ''}
                        {m.lastStudyYear ? ` • ${m.lastStudyYear}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Link
                href="/attend"
                className="block w-full text-center rounded-lg bg-emerald-700 text-white py-2.5 text-sm font-bold hover:bg-emerald-800"
              >
                {isGu ? 'પહેલેથી નોંધાયેલ છે? QR પાસ મેળવો →' : 'Already Registered? Get QR Pass →'}
              </Link>
              <button
                type="button"
                onClick={() => void submitForm(true)}
                className="w-full rounded-lg border border-amber-700 bg-white text-amber-900 py-2 text-xs font-bold hover:bg-amber-100"
              >
                {t.duplicateConfirmBtn}
              </button>
            </div>
          )}

          {/* Final 5 Simplified Fields */}
          <div className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold">{t.fields.firstName ?? t.fields.fullName} <span className="text-red-700">*</span></span>
              <input
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                placeholder={isGu ? 'દા.ત. રમેશ / Ramesh' : 'e.g. Ramesh / રમેશ'}
              />
            </label>

            <div>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.mobile} <span className="text-red-700">*</span></span>
                <input
                  required
                  type="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                  placeholder="+91 98765 43210"
                />
              </label>
              <p className="mt-1 text-[11px] text-[#7a5c54]">
                {isGu
                  ? 'પરિવારના સભ્યો માટે સમાન મોબાઇલ નંબર માન્ય છે. NRI નંબર માટે દેશ કોડ (+1, +44) સાથે લખો.'
                  : 'Shared family mobile numbers are allowed. For NRI numbers include country code (e.g. +1, +44).'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.school} <span className="text-red-700">*</span></span>
                <select
                  required
                  value={schoolId}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSchoolId(next);
                    if (next !== 'OTHER') setSchoolOtherText('');
                  }}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                >
                  <option value="">-- Select / પસંદ કરો --</option>
                  {(config?.schools ?? []).map((s) => (
                    <option key={s.id} value={s.id}>{isGu ? s.name_gu : s.name_en}</option>
                  ))}
                  <option value="OTHER">{isGu ? 'અન્ય (Other)' : 'Other / અન્ય'}</option>
                </select>
              </label>

              <label className="block">
                <span className="text-sm font-semibold">{t.fields.lastStudyYear}</span>
                <input
                  type="number"
                  min={1930}
                  max={2026}
                  value={lastStudyYear}
                  onChange={(e) => setLastStudyYear(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                  placeholder={isGu ? 'દા.ત. 2005 (મરજિયાત)' : 'e.g. 2005 (optional)'}
                />
              </label>
            </div>

            {schoolId === 'OTHER' && (
              <label className="block">
                <span className="text-sm font-semibold">
                  {isGu ? 'તમારી શાળાનું નામ' : 'Enter Your School Name'} <span className="text-red-700">*</span>
                </span>
                <input
                  required
                  value={schoolOtherText}
                  onChange={(e) => setSchoolOtherText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                  placeholder={isGu ? 'શાળા / સંસ્થાનું પૂરું નામ લખો' : 'Type full school / institute name'}
                />
              </label>
            )}

            <label className="block">
              <span className="text-sm font-semibold">{t.fields.currentAddress} <span className="text-red-700">*</span></span>
              <textarea
                required
                rows={2}
                value={currentAddress}
                onChange={(e) => setCurrentAddress(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                placeholder={isGu ? 'ઘર નં., સોસાયટી, વિસ્તાર, ગામ/શહેર' : 'House no., society, area, village/city'}
              />
            </label>

            <label className="block">
              <span className="text-sm font-semibold">{t.fields.occupation}</span>
              <input
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                placeholder={isGu ? 'દા.ત. શિક્ષક, વ્યવસાય, નોકરી (મરજિયાત)' : 'e.g. Teacher, Business, Job (optional)'}
              />
            </label>
          </div>

          {/* Six Meal Pass Checkboxes with per-meal quantity */}
          <MealSelectionGrid
            locale={locale}
            mealTypes={mealTypes}
            mealCopy={config?.mealCopy}
            selectedCodes={selectedMealCodes}
            onChange={setSelectedMealCodes}
            quantities={mealQuantities}
            onQuantitiesChange={setMealQuantities}
            maxQty={config?.mealConfig?.maxQtyPerMeal ?? 10}
          />

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#6b1426] text-[#fff8ed] py-3.5 text-base font-bold shadow hover:bg-[#5e1020] disabled:opacity-60 transition"
          >
            {submitting ? t.submitting : t.submit}
          </button>
        </form>
      </div>
    </main>
  );
}
