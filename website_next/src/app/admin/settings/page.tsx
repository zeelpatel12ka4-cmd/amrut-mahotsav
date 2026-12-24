'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';

interface EventCfg {
  eventNameEn: string;
  eventNameGu: string;
  legacyPeriod: string;
  day1Date: string;
  day2Date: string;
  timezone: string;
  registrationPrefix: string;
  selfRegistrationOpen: boolean;
  selfCheckInByMobileEnabled?: boolean;
  otpEnabled: boolean;
  volunteerEditEnabled: boolean;
}

interface CardCfg {
  preset: 'A6_4UP_A4' | 'CR80_8UP_A4';
  widthMm: number;
  heightMm: number;
  orientation: 'portrait' | 'landscape';
  marginMm: number;
  showPhoto: false;
}

interface MealCfg {
  maxQtyPerMeal: number;
  selectionDeadline: string | null;
  allowSelectionEdits: boolean;
}

export default function AdminSettingsPage() {
  const [eventCfg, setEventCfg] = useState<EventCfg | null>(null);
  const [cardCfg, setCardCfg] = useState<CardCfg | null>(null);
  const [mealCfg, setMealCfg] = useState<MealCfg>({ maxQtyPerMeal: 10, selectionDeadline: null, allowSelectionEdits: true });
  const [deadlineLocal, setDeadlineLocal] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ key: string; value: unknown }[]>('/admin/settings')
      .then((items) => {
        const ec = items.find((i) => i.key === 'event_config')?.value as EventCfg | undefined;
        const cc = items.find((i) => i.key === 'id_card_layout')?.value as CardCfg | undefined;
        const mc = items.find((i) => i.key === 'meal_config')?.value as MealCfg | undefined;
        if (ec) setEventCfg(ec);
        if (cc) setCardCfg(cc);
        if (mc) {
          setMealCfg(mc);
          if (mc.selectionDeadline) setDeadlineLocal(mc.selectionDeadline.slice(0, 16));
        }
      })
      .catch((e) => setMsg(e.message));
  }, []);

  const saveMealCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      maxQtyPerMeal: Number(mealCfg.maxQtyPerMeal),
      selectionDeadline: deadlineLocal ? new Date(deadlineLocal).toISOString() : null,
      allowSelectionEdits: Boolean(mealCfg.allowSelectionEdits),
    };
    await apiRequest('/admin/settings/meal_config', { method: 'PATCH', body: JSON.stringify(payload) });
    setMsg('Saved meal_config (audited — Super Admin only).');
  };

  const saveEventCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventCfg) return;
    await apiRequest('/admin/settings/event_config', { method: 'PATCH', body: JSON.stringify(eventCfg) });
    setMsg('Saved event_config (audited).');
  };

  const saveCardCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardCfg) return;
    await apiRequest('/admin/settings/id_card_layout', { method: 'PATCH', body: JSON.stringify({ ...cardCfg, showPhoto: false }) });
    setMsg('Saved id_card_layout (audited).');
  };

  return (
    <div className="max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold text-[#3d0b16]">System Settings (Super Admin)</h1>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-800">{msg}</div>}

      {eventCfg && (
        <form onSubmit={(e) => void saveEventCfg(e)} className="bg-white rounded-2xl border border-[#eadbc1] p-5 space-y-3 shadow-sm">
          <h2 className="font-bold text-sm text-[#6b1426]">event_config</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <label className="text-xs font-semibold">Day 1 Date<input type="date" value={eventCfg.day1Date} onChange={(e) => setEventCfg({ ...eventCfg, day1Date: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d6c5a9] px-3 py-2" /></label>
            <label className="text-xs font-semibold">Day 2 Date<input type="date" value={eventCfg.day2Date} onChange={(e) => setEventCfg({ ...eventCfg, day2Date: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d6c5a9] px-3 py-2" /></label>
            <label className="text-xs font-semibold">Registration Prefix<input value={eventCfg.registrationPrefix} onChange={(e) => setEventCfg({ ...eventCfg, registrationPrefix: e.target.value.toUpperCase() })} className="mt-1 w-full rounded-lg border border-[#d6c5a9] px-3 py-2 font-mono" /></label>
            <label className="flex items-center gap-2 pt-5 text-xs font-semibold">
              <input type="checkbox" checked={eventCfg.selfRegistrationOpen} onChange={(e) => setEventCfg({ ...eventCfg, selfRegistrationOpen: e.target.checked })} className="accent-[#6b1426]" />
              Public self-registration open
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={eventCfg.selfCheckInByMobileEnabled !== false} onChange={(e) => setEventCfg({ ...eventCfg, selfCheckInByMobileEnabled: e.target.checked })} className="accent-[#6b1426]" />
              Public quick check-in by mobile (/attend)
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={eventCfg.otpEnabled} onChange={(e) => setEventCfg({ ...eventCfg, otpEnabled: e.target.checked })} className="accent-[#6b1426]" />
              OTP enabled (requires provider)
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={eventCfg.volunteerEditEnabled} onChange={(e) => setEventCfg({ ...eventCfg, volunteerEditEnabled: e.target.checked })} className="accent-[#6b1426]" />
              Allow limited volunteer edit
            </label>
          </div>
          <button type="submit" className="rounded-xl bg-[#6b1426] text-white px-4 py-2 text-xs font-bold">Save Event Settings</button>
        </form>
      )}

      {cardCfg && (
        <form onSubmit={(e) => void saveCardCfg(e)} className="bg-white rounded-2xl border border-[#eadbc1] p-5 space-y-3 shadow-sm">
          <h2 className="font-bold text-sm text-[#6b1426]">id_card_layout (Photo disabled per PRD)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <select
              value={cardCfg.preset}
              onChange={(e) => {
                const preset = e.target.value as CardCfg['preset'];
                setCardCfg(preset === 'CR80_8UP_A4'
                  ? { ...cardCfg, preset, widthMm: 85.6, heightMm: 54, orientation: 'landscape' }
                  : { ...cardCfg, preset, widthMm: 105, heightMm: 148, orientation: 'portrait' });
              }}
              className="rounded-lg border border-[#d6c5a9] px-3 py-2 text-xs bg-white"
            >
              <option value="A6_4UP_A4">A6 (105 × 148 mm)</option>
              <option value="CR80_8UP_A4">CR80 (85.6 × 54 mm)</option>
            </select>
            <input type="number" value={cardCfg.widthMm} onChange={(e) => setCardCfg({ ...cardCfg, widthMm: Number(e.target.value) })} className="rounded-lg border border-[#d6c5a9] px-3 py-2 text-xs" />
            <input type="number" value={cardCfg.heightMm} onChange={(e) => setCardCfg({ ...cardCfg, heightMm: Number(e.target.value) })} className="rounded-lg border border-[#d6c5a9] px-3 py-2 text-xs" />
          </div>
          <button type="submit" className="rounded-xl bg-[#6b1426] text-white px-4 py-2 text-xs font-bold">Save Card Layout</button>
        </form>
      )}

      <form onSubmit={(e) => void saveMealCfg(e)} className="bg-white rounded-2xl border border-[#eadbc1] p-5 space-y-3 shadow-sm">
        <h2 className="font-bold text-sm text-[#6b1426]">meal_config (Super Admin only)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <label className="text-xs font-semibold">
            Max Pass Quantity per Meal (Volunteer Limit)
            <input
              type="number"
              min={1}
              max={100}
              required
              value={mealCfg.maxQtyPerMeal}
              onChange={(e) => setMealCfg({ ...mealCfg, maxQtyPerMeal: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-[#d6c5a9] px-3 py-2"
            />
          </label>
          <label className="text-xs font-semibold">
            Meal Selection Deadline (leave blank = open)
            <input
              type="datetime-local"
              value={deadlineLocal}
              onChange={(e) => setDeadlineLocal(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#d6c5a9] px-3 py-2"
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-2">
            <input
              type="checkbox"
              checked={mealCfg.allowSelectionEdits}
              onChange={(e) => setMealCfg({ ...mealCfg, allowSelectionEdits: e.target.checked })}
              className="accent-[#6b1426]"
            />
            Allow attendees to edit saved meal selections before deadline
          </label>
        </div>
        <button type="submit" className="rounded-xl bg-[#6b1426] text-white px-4 py-2 text-xs font-bold">Save Meal Settings</button>
      </form>
    </div>
  );
}
