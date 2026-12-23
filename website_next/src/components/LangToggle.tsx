'use client';

import { useI18n } from '@/i18n/context';

export function LangToggle() {
  const { locale, setLocale } = useI18n();
  return (
    <div className="inline-flex rounded-full bg-white/15 p-1 border border-white/25 backdrop-blur-sm">
      <button
        type="button"
        onClick={() => setLocale('gu')}
        className={`px-3 py-1 rounded-full text-sm font-semibold transition ${
          locale === 'gu' ? 'bg-[#e7c268] text-[#3d0b16]' : 'text-white hover:bg-white/10'
        }`}
      >
        ગુજરાતી
      </button>
      <button
        type="button"
        onClick={() => setLocale('en')}
        className={`px-3 py-1 rounded-full text-sm font-semibold transition ${
          locale === 'en' ? 'bg-[#e7c268] text-[#3d0b16]' : 'text-white hover:bg-white/10'
        }`}
      >
        English
      </button>
    </div>
  );
}
