'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import gu from './gu.json';
import en from './en.json';

export type Locale = 'gu' | 'en';
type Dict = typeof en;

const dicts: Record<Locale, Dict> = { gu, en };

interface I18nCtx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: Dict;
}

const Ctx = createContext<I18nCtx>({ locale: 'en', setLocale: () => {}, t: en });

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');

  useEffect(() => {
    const saved = window.localStorage.getItem('am_locale');
    if (saved === 'en' || saved === 'gu') {
      setLocaleState(saved);
      document.documentElement.lang = saved;
    }
  }, []);

  const setLocale = (l: Locale) => {
    setLocaleState(l);
    window.localStorage.setItem('am_locale', l);
    document.documentElement.lang = l;
  };

  return <Ctx.Provider value={{ locale, setLocale, t: dicts[locale] }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  return useContext(Ctx);
}
