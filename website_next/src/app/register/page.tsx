'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { ArrowLeft, CheckCircle2, Download, Search, AlertTriangle } from 'lucide-react';
import { useI18n } from '@/i18n/context';
import { LangToggle } from '@/components/LangToggle';
import { API_BASE, apiRequest, ApiError, type PublicConfig } from '@/lib/api';

interface RegResult {
  id: string;
  registrationId: string;
  qrPayloadUrl: string;
  capabilityToken: string;
  mobileVerified: boolean;
  duplicateWarnings: number;
}

interface RefMatch {
  alumniId: string;
  fullName: string;
  maskedMobile: string;
  schoolId: string | null;
  schoolRaw: string | null;
  lastStudyYear: number | null;
  yearOfBirth: number | null;
  birthPlace: string | null;
  currentCity: string | null;
  qualification: string | null;
  occupation: string | null;
}

export default function RegisterPage() {
  const { locale, t } = useI18n();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [schoolOther, setSchoolOther] = useState('');
  const [lastStudyYear, setLastStudyYear] = useState('');
  const [whatsappSame, setWhatsappSame] = useState(true);
  const [whatsapp, setWhatsapp] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [currentCity, setCurrentCity] = useState('');
  const [currentAddress, setCurrentAddress] = useState('');
  const [yearOfBirth, setYearOfBirth] = useState('');
  const [qualification, setQualification] = useState('');
  const [occupation, setOccupation] = useState('');
  const [email, setEmail] = useState('');
  const [additionalNote, setAdditionalNote] = useState('');
  const [matchedAlumniId, setMatchedAlumniId] = useState<string | null>(null);

  const [refMatches, setRefMatches] = useState<RefMatch[]>([]);
  const [refBusy, setRefBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{ existingRegistrationId?: string; message: string } | null>(null);
  const [result, setResult] = useState<RegResult | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [idemKey] = useState(() => `web-${crypto.randomUUID()}`);

  useEffect(() => {
    apiRequest<PublicConfig>('/config/public').then(setConfig).catch(() => undefined);
  }, []);

  const handleReferenceLookup = async () => {
    if (mobile.trim().length < 6) return;
    setRefBusy(true);
    setError(null);
    try {
      const data = await apiRequest<{ matches: RefMatch[] }>('/reference/lookup', {
        method: 'POST',
        body: JSON.stringify({ mobile, fullName: fullName || undefined }),
      });
      setRefMatches(data.matches);
    } catch (e) {
      setError(e instanceof ApiError ? (locale === 'gu' ? e.messageGu ?? e.message : e.message) : 'Lookup failed');
    } finally {
      setRefBusy(false);
    }
  };

  const applyPrefill = (m: RefMatch) => {
    setFullName(m.fullName || fullName);
    if (m.schoolId) setSchoolId(m.schoolId);
    else if (m.schoolRaw) { setSchoolId('OTHER'); setSchoolOther(m.schoolRaw); }
    if (m.lastStudyYear) setLastStudyYear(String(m.lastStudyYear));
    if (m.yearOfBirth) setYearOfBirth(String(m.yearOfBirth));
    if (m.birthPlace) setBirthPlace(m.birthPlace);
    if (m.currentCity) setCurrentCity(m.currentCity);
    if (m.qualification) setQualification(m.qualification);
    if (m.occupation) setOccupation(m.occupation);
    setMatchedAlumniId(m.alumniId);
    setRefMatches([]);
  };

  const submitForm = async (confirmDistinct = false) => {
    setSubmitting(true);
    setError(null);
    setDuplicateConflict(null);
    try {
      const isOther = schoolId === 'OTHER' || !schoolId;
      const res = await apiRequest<RegResult>('/registrations', {
        method: 'POST',
        idempotencyKey: confirmDistinct ? `${idemKey}-distinct` : idemKey,
        body: JSON.stringify({
          fullName,
          mobile,
          schoolId: isOther ? null : schoolId,
          schoolOtherText: isOther ? schoolOther : null,
          lastStudyYear: Number(lastStudyYear),
          whatsappSameAsMobile: whatsappSame,
          whatsapp: whatsappSame ? null : whatsapp || null,
          birthPlace: birthPlace || null,
          currentCity: currentCity || null,
          currentAddress: currentAddress || null,
          yearOfBirth: yearOfBirth ? Number(yearOfBirth) : null,
          qualification: qualification || null,
          occupation: occupation || null,
          email: email || '',
          additionalNote: additionalNote || null,
          channel: 'web',
          matchedAlumniId,
          confirmDistinctFromDuplicate: confirmDistinct,
        }),
      });
      setResult(res);
      const dataUrl = await QRCode.toDataURL(res.qrPayloadUrl, { width: 260, margin: 1 });
      setQrDataUrl(dataUrl);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'POSSIBLE_DUPLICATE_FOUND') {
        const d = (e.details ?? {}) as { existingRegistrationId?: string };
        setDuplicateConflict({
          existingRegistrationId: d.existingRegistrationId,
          message: locale === 'gu' ? e.messageGu ?? e.message : e.message,
        });
      } else {
        setError(e instanceof ApiError ? (locale === 'gu' ? e.messageGu ?? e.message : e.message) : 'Submission failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    const pdfHref = `${API_BASE}/registrations/${encodeURIComponent(result.id)}/id-card.pdf?token=${encodeURIComponent(result.capabilityToken)}`;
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
            <p className="font-bold text-lg">{fullName}</p>
            {qrDataUrl && (
              <img src={qrDataUrl} alt="Event Entry QR Pass" className="mx-auto w-48 h-48 rounded-xl border border-[#e5d5bc] p-2 bg-white" />
            )}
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
          <div className="flex items-center justify-between border-b border-[#f0e5d2] pb-3">
            <h1 className="text-xl font-bold text-[#3d0b16]">{t.ctaRegister}</h1>
            <span className="text-xs text-[#6a5256]">{t.noPhotoNote}</span>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800">{error}</div>
          )}

          {duplicateConflict && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 space-y-3 text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <p className="font-bold text-sm">{t.duplicateTitle}</p>
                  <p className="text-xs mt-1">{duplicateConflict.message}</p>
                  {duplicateConflict.existingRegistrationId && (
                    <p className="text-xs font-mono mt-1">Ref: {duplicateConflict.existingRegistrationId}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void submitForm(true)}
                className="w-full rounded-lg bg-amber-700 text-white py-2.5 text-sm font-semibold hover:bg-amber-800"
              >
                {t.duplicateConfirmBtn}
              </button>
            </div>
          )}

          {/* Required 4 fields */}
          <div className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold">{t.fields.fullName} <span className="text-red-700">*</span></span>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                placeholder="Ex. Patel Rameshbhai / પટેલ રમેશભાઈ"
              />
            </label>

            <div>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.mobile} <span className="text-red-700">*</span></span>
                <div className="mt-1 flex gap-2">
                  <input
                    required
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="flex-1 rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                    placeholder="+91 98765 43210"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReferenceLookup()}
                    disabled={refBusy}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#6b1426] text-[#6b1426] px-3 text-xs font-semibold hover:bg-[#faf4ea] shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    {refBusy ? '...' : 'Prefill'}
                  </button>
                </div>
              </label>
              {!config?.otpEnabled && <p className="mt-1 text-[11px] text-[#7a5c54]">{t.unverifiedMobile}</p>}
              {refMatches.length > 0 && (
                <div className="mt-2 rounded-xl border border-[#dfb85d] bg-[#fffaf0] p-3 space-y-2">
                  <p className="text-xs font-semibold text-[#6b1426]">Past alumni matches (reference only — click to prefill):</p>
                  {refMatches.map((m) => (
                    <button
                      key={m.alumniId}
                      type="button"
                      onClick={() => applyPrefill(m)}
                      className="w-full text-left rounded-lg bg-white border border-[#eadbc1] px-3 py-2 text-xs hover:bg-[#f6ebd1]"
                    >
                      <span className="font-bold">{m.fullName}</span> • {m.schoolRaw ?? '—'} ({m.lastStudyYear ?? '—'}) • {m.maskedMobile}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.school} <span className="text-red-700">*</span></span>
                <select
                  required
                  value={schoolId}
                  onChange={(e) => setSchoolId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                >
                  <option value="">-- Select / પસંદ કરો --</option>
                  {(config?.schools ?? []).map((s) => (
                    <option key={s.id} value={s.id}>{locale === 'gu' ? s.name_gu : s.name_en}</option>
                  ))}
                  <option value="OTHER">Other / અન્ય</option>
                </select>
              </label>

              <label className="block">
                <span className="text-sm font-semibold">{t.fields.lastStudyYear} <span className="text-red-700">*</span></span>
                <input
                  required
                  type="number"
                  min={1930}
                  max={2026}
                  value={lastStudyYear}
                  onChange={(e) => setLastStudyYear(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[#6b1426]"
                  placeholder="2005"
                />
              </label>
            </div>

            {schoolId === 'OTHER' && (
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.schoolOther} <span className="text-red-700">*</span></span>
                <input
                  required
                  value={schoolOther}
                  onChange={(e) => setSchoolOther(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5 text-base"
                />
              </label>
            )}
          </div>

          {/* Optional 9 fields */}
          <fieldset className="border-t border-[#f0e5d2] pt-4 space-y-4">
            <legend className="text-sm font-bold text-[#6b1426] pr-2">{t.optionalSection}</legend>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={whatsappSame} onChange={(e) => setWhatsappSame(e.target.checked)} className="w-4 h-4 accent-[#6b1426]" />
              {t.fields.whatsappSame}
            </label>
            {!whatsappSame && (
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.whatsapp}</span>
                <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.birthPlace}</span>
                <input value={birthPlace} onChange={(e) => setBirthPlace(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.currentCity}</span>
                <input value={currentCity} onChange={(e) => setCurrentCity(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.yearOfBirth}</span>
                <input type="number" min={1900} max={2026} value={yearOfBirth} onChange={(e) => setYearOfBirth(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.qualification}</span>
                <input value={qualification} onChange={(e) => setQualification(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.occupation}</span>
                <input value={occupation} onChange={(e) => setOccupation(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">{t.fields.email}</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
              </label>
            </div>

            <label className="block">
              <span className="text-sm font-semibold">{t.fields.currentAddress}</span>
              <textarea rows={2} value={currentAddress} onChange={(e) => setCurrentAddress(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
            </label>

            <label className="block">
              <span className="text-sm font-semibold">{t.fields.additionalNote}</span>
              <textarea rows={2} value={additionalNote} onChange={(e) => setAdditionalNote(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3.5 py-2.5" />
            </label>
          </fieldset>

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
