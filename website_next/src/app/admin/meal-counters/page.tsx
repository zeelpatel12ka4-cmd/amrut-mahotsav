'use client';

import React, { useEffect, useState } from 'react';
import { Store, Save } from 'lucide-react';
import { apiRequest, type MealCounter } from '@/lib/api';

interface VolunteerOption {
  id: string;
  full_name: string;
  email: string;
  role: string;
}

export default function AdminMealCountersPage() {
  const [counters, setCounters] = useState<MealCounter[]>([]);
  const [volunteers, setVolunteers] = useState<VolunteerOption[]>([]);
  const [assignDraft, setAssignDraft] = useState<Record<string, string[]>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setErr(null);
    try {
      const [cList, sumData] = await Promise.all([
        apiRequest<MealCounter[]>('/meals/counters'),
        apiRequest<{ volunteers: VolunteerOption[] }>('/admin/meals/summary'),
      ]);
      setCounters(cList);
      setVolunteers(sumData.volunteers ?? []);
      const drafts: Record<string, string[]> = {};
      for (const c of cList) {
        drafts[c.id] = (c.volunteers ?? []).map((v) => v.profileId);
      }
      setAssignDraft(drafts);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load meal counters');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleVolunteer = (counterId: string, profileId: string) => {
    setAssignDraft((prev) => {
      const cur = prev[counterId] ?? [];
      return {
        ...prev,
        [counterId]: cur.includes(profileId) ? cur.filter((x) => x !== profileId) : [...cur, profileId],
      };
    });
  };

  const saveAssignments = async (c: MealCounter) => {
    setMsg(null);
    setErr(null);
    try {
      await apiRequest(`/admin/meal-counters/${c.id}/assignments`, {
        method: 'PUT',
        body: JSON.stringify({ volunteerIds: assignDraft[c.id] ?? [] }),
      });
      setMsg(`Saved volunteer assignments for ${c.name}.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Save failed');
    }
  };

  const toggleCounterStatus = async (c: MealCounter) => {
    const nextStatus = c.status === 'active' ? 'inactive' : 'active';
    await apiRequest(`/admin/meal-counters/${c.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    setMsg(`${c.name} marked ${nextStatus}.`);
    await load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#3d0b16] flex items-center gap-2">
          <Store className="w-6 h-6 text-[#6b1426]" /> Meal Counters &amp; Volunteer Assignments
        </h1>
        <p className="text-xs text-[#6a5256]">
          Admin &amp; Super Admin manage the 6 meal distribution counters. Volunteers can issue passes only at assigned counters.
        </p>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-900">{msg}</div>}
      {err && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2 text-xs text-red-900">{err}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {counters.map((c) => {
          const picked = assignDraft[c.id] ?? [];
          return (
            <div key={c.id} className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2 border-b border-[#f2e8da] pb-2.5">
                <div>
                  <span className="font-mono text-xs font-bold text-[#6b1426] bg-[#f6ebd1] px-2 py-0.5 rounded">{c.code}</span>
                  <h2 className="text-base font-bold text-[#3d0b16] mt-1">{c.name}</h2>
                  <p className="text-xs text-[#6a5256]">
                    {c.meal_types?.event_date} • {c.meal_types?.name_en} ({c.meal_types?.name_gu}) • {c.location ?? 'Venue'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleCounterStatus(c)}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                    c.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {c.status}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[#3d0b16]">Assigned Volunteers ({picked.length})</div>
                {volunteers.length === 0 ? (
                  <p className="text-xs text-[#6a5256]">No staff accounts found.</p>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1 border border-[#f2e8da] rounded-xl p-2 bg-[#faf6f0]">
                    {volunteers.map((v) => (
                      <label key={v.id} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={picked.includes(v.id)}
                          onChange={() => toggleVolunteer(c.id, v.id)}
                          className="accent-[#6b1426]"
                        />
                        <span className="font-medium">{v.full_name}</span>
                        <span className="text-[10px] text-[#6a5256]">({v.role})</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void saveAssignments(c)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#6b1426] text-white px-4 py-2 text-xs font-bold hover:bg-[#5e1020]"
              >
                <Save className="w-3.5 h-3.5" /> Save Assignments
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
