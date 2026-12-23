'use client';

import Link from 'next/link';
import { CalendarDays, QrCode, ShieldCheck, UserPlus, Sparkles, CheckCircle2 } from 'lucide-react';
import { useI18n } from '@/i18n/context';
import { LangToggle } from '@/components/LangToggle';

export default function HomePage() {
  const { t } = useI18n();
  return (
    <main className="min-h-screen flex flex-col">
      <header className="heritage-gradient text-[#fff8ed]">
        <div className="max-w-5xl mx-auto px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center h-9 w-9 rounded-full bg-[#e7c268] text-[#3d0b16] font-bold text-sm">
              75
            </span>
            <span className="text-sm font-semibold tracking-wide text-[#f6e1ad]">{t.legacy}</span>
          </div>
          <LangToggle />
        </div>

        <section className="max-w-5xl mx-auto px-5 pt-10 pb-16 text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#e7c268]/20 border border-[#e7c268]/50 px-4 py-1 text-xs font-semibold text-[#f6e1ad] mb-5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.legacy}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold leading-tight tracking-tight">{t.appTitle}</h1>
          <p className="mt-3 text-base sm:text-xl text-[#f6ebd1] max-w-2xl mx-auto">{t.appSubtitle}</p>

          <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-white/10 px-5 py-2 text-sm font-medium border border-white/20">
            <CalendarDays className="w-4 h-4 text-[#e7c268]" />
            <span>{t.eventDates}</span>
          </div>

          <div className="mt-9 flex flex-col sm:flex-row gap-3 justify-center flex-wrap">
            <Link
              href="/attend"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white px-7 py-3.5 text-base font-bold shadow-lg hover:bg-emerald-700 transition"
            >
              <CheckCircle2 className="w-5 h-5" />
              Pre-registered? Get QR Pass
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#e7c268] text-[#3d0b16] px-7 py-3.5 text-base font-bold shadow-lg hover:bg-[#f0d07e] transition"
            >
              <UserPlus className="w-5 h-5" />
              {t.ctaRegister}
            </Link>
            <Link
              href="/admin"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 text-white border border-white/30 px-7 py-3.5 text-base font-semibold hover:bg-white/20 transition"
            >
              <ShieldCheck className="w-5 h-5" />
              {t.ctaAdmin}
            </Link>
          </div>
        </section>
      </header>

      <section className="max-w-5xl mx-auto w-full px-5 -mt-8 pb-16 space-y-6">
        <div className="rounded-2xl bg-[#fff8e6] border border-[#dfb85d] p-5 shadow-sm text-[#4a2b0d] text-sm sm:text-base leading-relaxed flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <span>
            Already in the alumni Excel list? Enter your mobile number to get your official QR pass &amp; ID card PDF. Your attendance is marked when a volunteer scans your QR code or approves check-in at the gate.
          </span>
          <Link href="/attend" className="shrink-0 inline-flex items-center gap-1.5 font-bold text-[#6b1426] underline">
            <CheckCircle2 className="w-4 h-4" /> /attend →
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-white p-6 border border-[#eadbc1] shadow-sm">
            <UserPlus className="w-6 h-6 text-[#6b1426] mb-3" />
            <h2 className="font-bold text-lg text-[#3d0b16]">Fast Bilingual Registration</h2>
            <p className="mt-1.5 text-sm text-[#6a5256]">
              Only 4 required fields in Gujarati or English. Shared family mobile numbers are supported safely.
            </p>
          </div>
          <div className="rounded-2xl bg-white p-6 border border-[#eadbc1] shadow-sm">
            <QrCode className="w-6 h-6 text-[#6b1426] mb-3" />
            <h2 className="font-bold text-lg text-[#3d0b16]">Secure Two-Day QR Pass</h2>
            <p className="mt-1.5 text-sm text-[#6a5256]">
              Instant unique Registration ID and opaque QR pass valid across both 26 &amp; 27 December. {t.noPhotoNote}
            </p>
          </div>
          <div className="rounded-2xl bg-white p-6 border border-[#eadbc1] shadow-sm">
            <ShieldCheck className="w-6 h-6 text-[#6b1426] mb-3" />
            <h2 className="font-bold text-lg text-[#3d0b16]">Committee Admin &amp; Excel Sync</h2>
            <p className="mt-1.5 text-sm text-[#6a5256]">
              Live dashboards, duplicate review, role-based access, audit logs, and automatic 7-sheet Excel synchronization.
            </p>
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-[#e5d5bc] py-5 text-center text-xs text-[#6a5256]">
        Amrut Mahotsav 2026 ({t.legacy}) • Jotana Kelavani Mandal • Data protected &amp; audited
      </footer>
    </main>
  );
}
