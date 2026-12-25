'use client';

import React from 'react';
import { Utensils, CalendarDays, Lock, Minus, Plus } from 'lucide-react';
import { DEFAULT_MEAL_COPY, FALLBACK_MEAL_TYPES, type MealCopy, type MealType } from '@/lib/api';

interface MealSelectionGridProps {
  locale: 'gu' | 'en';
  mealTypes?: MealType[];
  mealCopy?: MealCopy;
  selectedCodes: string[];
  onChange: (nextCodes: string[]) => void;
  quantities?: Record<string, number>;
  onQuantitiesChange?: (nextQuantities: Record<string, number>) => void;
  maxQty?: number;
  disabled?: boolean;
  lockMessage?: string | null;
}

/**
 * Six-meal bilingual selector with per-meal pass quantity controls (1..maxQty).
 * Checking a meal defaults its quantity to 1; unchecking or stepping down to 0 removes it.
 */
export function MealSelectionGrid({
  locale,
  mealTypes,
  mealCopy,
  selectedCodes,
  onChange,
  quantities,
  onQuantitiesChange,
  maxQty = 10,
  disabled = false,
  lockMessage = null,
}: MealSelectionGridProps) {
  const isGu = locale === 'gu';
  const cap = Math.max(1, Math.min(100, Number(maxQty) || 10));
  const list = (mealTypes && mealTypes.length > 0 ? mealTypes : FALLBACK_MEAL_TYPES)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order);
  const copy = mealCopy ?? DEFAULT_MEAL_COPY;

  const dates = [...new Set(list.map((m) => m.event_date))];

  const qtyOf = (code: string) => {
    if (!selectedCodes.includes(code)) return 0;
    const raw = quantities?.[code];
    return typeof raw === 'number' && raw >= 1 ? Math.min(cap, raw) : 1;
  };

  const setQty = (code: string, rawNext: number) => {
    if (disabled) return;
    const nextQty = Math.max(0, Math.min(cap, Math.floor(Number.isFinite(rawNext) ? rawNext : 0)));
    const nextQtys = { ...(quantities ?? {}) };
    if (nextQty <= 0) {
      delete nextQtys[code];
      onChange(selectedCodes.filter((c) => c !== code));
    } else {
      nextQtys[code] = nextQty;
      if (!selectedCodes.includes(code)) {
        onChange([...selectedCodes, code]);
      }
    }
    onQuantitiesChange?.(nextQtys);
  };

  const toggle = (code: string) => {
    if (disabled) return;
    if (selectedCodes.includes(code)) {
      setQty(code, 0);
    } else {
      setQty(code, 1);
    }
  };

  const totalRequested = selectedCodes.reduce((sum, code) => sum + qtyOf(code), 0);

  return (
    <section className="rounded-2xl border border-[#dfb85d] bg-[#fffaf0] p-4 sm:p-5 space-y-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#6b1426]">
            <Utensils className="w-4 h-4 shrink-0" />
            <span>{isGu ? copy.headingGu : copy.headingEn}</span>
          </h2>
          {totalRequested > 0 && (
            <span className="inline-flex items-center rounded-full bg-[#6b1426] text-white px-2.5 py-0.5 text-[11px] font-bold">
              {isGu ? `કુલ પાસ: ${totalRequested}` : `Total passes: ${totalRequested}`}
            </span>
          )}
        </div>
        <p className="text-xs sm:text-sm text-[#4a2b0d] leading-relaxed">
          {isGu ? copy.instructionGu : copy.instructionEn}
        </p>
        <p className="text-[11px] text-[#7a5c54]">
          {isGu
            ? `મરજિયાત — દરેક ભોજન માટે 1 થી ${cap} પાસ પસંદ કરી શકો છો. રજિસ્ટ્રેશન ડેસ્ક પર સ્વયંસેવક QR સ્કેન કરી પુષ્ટિ કરશે.`
            : `Optional — choose 1 to ${cap} passes per selected meal. Volunteers will confirm and issue them when scanning your QR code.`}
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
                  const qty = qtyOf(m.code);
                  return (
                    <div
                      key={m.code}
                      className={`rounded-xl border px-3 py-2.5 transition space-y-2 ${
                        checked
                          ? 'bg-[#f6ebd1]/70 border-[#6b1426] text-[#3d0b16]'
                          : 'bg-[#fdfbf7] border-[#e5d5bc] text-[#3d0b16] hover:bg-[#faf4ea]'
                      } ${disabled ? 'opacity-70' : ''}`}
                    >
                      <label className={`flex items-start gap-2.5 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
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

                      {checked && onQuantitiesChange && (
                        <div className="flex items-center justify-between gap-2 pl-6 pt-1 border-t border-[#e5d5bc]/70">
                          <span className="text-[11px] font-semibold text-[#6b1426]">
                            {isGu ? 'પાસની સંખ્યા' : 'Pass Quantity'}
                          </span>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={disabled}
                              aria-label={`Decrease ${m.name_en} quantity`}
                              onClick={() => setQty(m.code, qty - 1)}
                              className="w-7 h-7 rounded-lg border border-[#d6c5a9] bg-white flex items-center justify-center hover:bg-[#f6ebd1] disabled:opacity-50"
                            >
                              <Minus className="w-3.5 h-3.5 text-[#6b1426]" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={cap}
                              disabled={disabled}
                              value={qty}
                              onChange={(e) => {
                                const parsed = parseInt(e.target.value, 10);
                                if (!Number.isNaN(parsed)) setQty(m.code, parsed);
                              }}
                              className="w-12 rounded-lg border border-[#d6c5a9] bg-white px-1 py-0.5 text-center text-sm font-bold"
                            />
                            <button
                              type="button"
                              disabled={disabled || qty >= cap}
                              aria-label={`Increase ${m.name_en} quantity`}
                              onClick={() => setQty(m.code, qty + 1)}
                              className="w-7 h-7 rounded-lg border border-[#d6c5a9] bg-white flex items-center justify-center hover:bg-[#f6ebd1] disabled:opacity-50"
                            >
                              <Plus className="w-3.5 h-3.5 text-[#6b1426]" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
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
