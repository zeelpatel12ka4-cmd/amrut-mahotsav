'use client';

import React from 'react';
import { Utensils, CalendarDays, Lock } from 'lucide-react';
import { DEFAULT_MEAL_COPY, FALLBACK_MEAL_TYPES, type MealCopy, type MealType } from '@/lib/api';

interface MealSelectionGridProps {
  locale: 'gu' | 'en';
  mealTypes?: MealType[];
  mealCopy?: MealCopy;
  selectedCodes: string[];
  onChange: (nextCodes: string[]) => void;
  disabled?: boolean;
  lockMessage?: string | null;
}

/**
 * Six-meal bilingual checkbox picker for attendees (NO quantity inputs, NO +/- buttons!).
 * Quantities are strictly entered by volunteers after scanning the attendee's QR code.
 */
export function MealSelectionGrid({
  locale,
  mealTypes,
  mealCopy,
  selectedCodes,
  onChange,
  disabled = false,
  lockMessage = null,
}: MealSelectionGridProps) {
  const isGu = locale === 'gu';
  const list = (mealTypes && mealTypes.length > 0 ? mealTypes : FALLBACK_MEAL_TYPES)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order);
  const copy = mealCopy ?? DEFAULT_MEAL_COPY;

  const dates = [...new Set(list.map((m) => m.event_date))];

  const toggle = (code: string) => {
    if (disabled) return;
    if (selectedCodes.includes(code)) {
      onChange(selectedCodes.filter((c) => c !== code));
    } else {
      onChange([...selectedCodes, code]);
    }
  };

  return (
    <section className="rounded-2xl border border-[#dfb85d] bg-[#fffaf0] p-4 sm:p-5 space-y-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-base font-bold text-[#6b1426]">
          <Utensils className="w-4 h-4 shrink-0" />
          <span>{isGu ? copy.headingGu : copy.headingEn}</span>
        </h2>
        <p className="text-xs sm:text-sm text-[#4a2b0d] leading-relaxed">
          {isGu ? copy.instructionGu : copy.instructionEn}
        </p>
        <p className="text-[11px] text-[#7a5c54]">
          {isGu
            ? 'મરજિયાત પસંદગી — અહીં સંખ્યા દાખલ કરવાની નથી; સ્વયંસેવક QR સ્કેન કરીને પાસની સંખ્યા દાખલ કરશે.'
            : 'Optional selection — no quantity needed here. Volunteers will enter pass quantities when scanning your QR code.'}
        </p>
      </div>

      {lockMessage && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-xs text-amber-900 font-medium">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{lockMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {dates.map((dateStr) => {
          const dayMeals = list.filter((m) => m.event_date === dateStr);
          const dateLabel =
            dateStr === '2026-12-26'
              ? isGu ? '૨૬ ડિસેમ્બર ૨૦૨૬ (દિવસ ૧)' : '26 December 2026 (Day 1)'
              : dateStr === '2026-12-27'
                ? isGu ? '૨૭ ડિસેમ્બર ૨૦૨૬ (દિવસ ૨)' : '27 December 2026 (Day 2)'
                : dateStr;

          return (
            <div key={dateStr} className="rounded-xl bg-white border border-[#eadbc1] p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#3d0b16] border-b border-[#f2e8da] pb-2">
                <CalendarDays className="w-3.5 h-3.5 text-[#6b1426]" />
                <span>{dateLabel}</span>
              </div>
              <div className="space-y-2">
                {dayMeals.map((m) => {
                  const checked = selectedCodes.includes(m.code);
                  return (
                    <label
                      key={m.code}
                      className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition ${
                        checked
                          ? 'bg-[#f6ebd1]/70 border-[#6b1426] text-[#3d0b16]'
                          : 'bg-[#fdfbf7] border-[#e5d5bc] text-[#3d0b16] hover:bg-[#faf4ea]'
                      } ${disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggle(m.code)}
                        className="mt-0.5 h-4 w-4 accent-[#6b1426] shrink-0"
                      />
                      <span className="min-w-0 leading-tight">
                        <span className="block text-sm font-semibold">
                          {isGu ? m.name_gu : m.name_en}
                          <span className="ml-1.5 text-xs font-normal text-[#6a5256]">
                            {isGu ? `(${m.name_en})` : `(${m.name_gu})`}
                          </span>
                        </span>
                        {(m.subtitle_gu || m.subtitle_en) && (
                          <span className="block text-[11px] text-[#7a5c54] mt-0.5">
                            {isGu ? (m.subtitle_gu ?? m.subtitle_en) : (m.subtitle_en ?? m.subtitle_gu)}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
