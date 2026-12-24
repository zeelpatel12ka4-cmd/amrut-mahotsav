'use client';

import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Utensils } from 'lucide-react';
import { API_BASE, apiRequest, type MealCounter, type PublicSchool } from '@/lib/api';

interface MealSummaryItem {
  mealTypeId: string;
  code: string;
  eventDate: string;
  mealSlot: string;
  nameEn: string;
  nameGu: string;
  totalAttendeesSelecting: number;
  totalAllocatedQty: number;
  totalIssuedQty: number;
  remainingAllocatedQty: number;
  registrationCount: number;
  issuancePercent: number;
}

interface SummaryResponse {
  totals: {
    totalSelections: number;
    totalAllocatedQty: number;
    totalIssuedQty: number;
    totalRemainingQty: number;
    registrationsMatching: number;
    issuancePercent: number;
  };
  meals: MealSummaryItem[];
  volunteers: { id: string; full_name: string; role: string }[];
  counters: MealCounter[];
}

interface RegMealRow {
  id: string;
  registrationId: string;
  fullName: string;
  village: string;
  schoolNameEn: string;
  lastStudyYear: number | null;
  meals: { code: string; selected: boolean; allocatedQty: number; issuedQty: number; remainingQty: number }[];
}

interface MealReportsResponse {
  byCounter: { counterId: string; code: string; name: string; mealNameEn: string; eventDate: string; transactions: number; uniqueAttendees: number; issuedQty: number }[];
  byVolunteer: { volunteerId: string; fullName: string; role: string; allocationsCount: number; totalAllocatedQty: number; issuanceTransactions: number; totalIssuedQty: number }[];
}

export default function AdminMealsPage() {
  const [eventDate, setEventDate] = useState('');
  const [mealCode, setMealCode] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [village, setVillage] = useState('');
  const [counterId, setCounterId] = useState('');
  const [volunteerId, setVolunteerId] = useState('');
  const [searchQ, setSearchQ] = useState('');

  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [regRows, setRegRows] = useState<RegMealRow[]>([]);
  const [reports, setReports] = useState<MealReportsResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'registrations' | 'counters' | 'volunteers'>('registrations');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const buildQs = (extra?: Record<string, string>) => {
    const p = new URLSearchParams();
    if (eventDate) p.set('eventDate', eventDate);
    if (mealCode) p.set('mealCode', mealCode);
    if (schoolId) p.set('schoolId', schoolId);
    if (village.trim()) p.set('village', village.trim());
    if (counterId) p.set('counterId', counterId);
    if (volunteerId) p.set('volunteerId', volunteerId);
    if (extra) Object.entries(extra).forEach(([k, v]) => { if (v) p.set(k, v); });
    return p.toString();
  };

  const loadAll = async () => {
    setErr(null);
    const qs = buildQs();
    try {
      const [sumData, regData, repData] = await Promise.all([
        apiRequest<SummaryResponse>(`/admin/meals/summary?${qs}`),
        apiRequest<RegMealRow[]>(`/admin/meals/registrations?${buildQs({ q: searchQ, pageSize: '50' })}`),
        apiRequest<MealReportsResponse>(`/admin/meals/reports?${qs}`),
      ]);
      setSummary(sumData);
      setRegRows(regData);
      setReports(repData);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load meal pass dashboard');
    }
  };

  useEffect(() => {
    apiRequest<{ schools: PublicSchool[] }>('/config/public')
      .then((c) => setSchools(c.schools ?? []))
      .catch(() => undefined);
    void loadAll();
  }, []);

  const exportFile = async (reportType: 'summary' | 'selections' | 'allocations' | 'issuances' | 'counters' | 'volunteers', format: 'xlsx' | 'csv') => {
    setExportMsg(null);
    try {
      const res = await fetch(`${API_BASE}/admin/meals/export`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportType,
          format,
          ...(eventDate ? { eventDate } : {}),
          ...(mealCode ? { mealCode } : {}),
          ...(schoolId ? { schoolId } : {}),
          ...(village.trim() ? { village: village.trim() } : {}),
          ...(counterId ? { counterId } : {}),
          ...(volunteerId ? { volunteerId } : {}),
        }),
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `amrut-meals-${reportType}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      setExportMsg(`Downloaded amrut-meals-${reportType}.${format}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#3d0b16] flex items-center gap-2">
            <Utensils className="w-6 h-6 text-[#6b1426]" /> Meal Pass Management
          </h1>
          <p className="text-xs text-[#6a5256]">Live selection, volunteer allocation, and physical counter issuance metrics</p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#d6c5a9] px-3.5 py-2 text-xs font-bold hover:bg-[#f6ebd1]"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Apply / Refresh
        </button>
      </div>

      {err && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-800">{err}</div>}
      {exportMsg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-800">{exportMsg}</div>}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#eadbc1] p-4 grid grid-cols-2 md:grid-cols-6 gap-2.5 shadow-sm">
        <select value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2.5 py-2 text-xs bg-white">
          <option value="">All Dates</option>
          <option value="2026-12-26">26 Dec (Day 1)</option>
          <option value="2026-12-27">27 Dec (Day 2)</option>
        </select>
        <select value={mealCode} onChange={(e) => setMealCode(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2.5 py-2 text-xs bg-white">
          <option value="">All Meals (6)</option>
          <option value="d1_breakfast">26 Dec Breakfast</option>
          <option value="d1_lunch">26 Dec Lunch</option>
          <option value="d1_dinner">26 Dec Dinner</option>
          <option value="d2_breakfast">27 Dec Breakfast</option>
          <option value="d2_lunch">27 Dec Lunch</option>
          <option value="d2_dinner">27 Dec Dinner</option>
        </select>
        <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2.5 py-2 text-xs bg-white">
          <option value="">All Schools</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name_en}</option>)}
        </select>
        <input value={village} onChange={(e) => setVillage(e.target.value)} placeholder="Filter Village..." className="rounded-lg border border-[#d6c5a9] px-2.5 py-2 text-xs" />
        <select value={counterId} onChange={(e) => setCounterId(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2.5 py-2 text-xs bg-white">
          <option value="">All Counters</option>
          {(summary?.counters ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={volunteerId} onChange={(e) => setVolunteerId(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2.5 py-2 text-xs bg-white">
          <option value="">All Volunteers</option>
          {(summary?.volunteers ?? []).map((v) => <option key={v.id} value={v.id}>{v.full_name}</option>)}
        </select>
      </div>

      {/* Six Meal Summary Cards */}
      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {summary.meals.map((m) => (
            <div key={m.code} className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm space-y-2.5">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <div className="text-[11px] font-bold text-[#7a5c54]">{m.eventDate === '2026-12-26' ? '26 Dec 2026' : '27 Dec 2026'}</div>
                  <div className="text-base font-bold text-[#3d0b16]">{m.nameEn}</div>
                  <div className="text-xs text-[#6a5256]">{m.nameGu}</div>
                </div>
                <span className="rounded-full bg-[#f6ebd1] text-[#6b1426] px-2.5 py-0.5 text-xs font-bold">
                  {m.issuancePercent}%
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-[#f2e8da]">
                <div>Selected: <strong>{m.totalAttendeesSelecting}</strong></div>
                <div>Registrations: <strong>{m.registrationCount}</strong></div>
                <div>Allocated: <strong className="text-[#6b1426]">{m.totalAllocatedQty}</strong></div>
                <div>Issued: <strong className="text-emerald-700">{m.totalIssuedQty}</strong></div>
                <div className="col-span-2">Remaining Allocated: <strong className="text-amber-700">{m.remainingAllocatedQty}</strong></div>
              </div>
              <div className="h-2 rounded-full bg-[#f0e5d2] overflow-hidden">
                <div className="h-full bg-emerald-600 transition-all" style={{ width: `${Math.min(100, m.issuancePercent)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Exports Bar */}
      <div className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-[#3d0b16] mr-1">Exports:</span>
        {(['summary', 'selections', 'allocations', 'issuances', 'counters', 'volunteers'] as const).map((rt) => (
          <div key={rt} className="inline-flex rounded-lg overflow-hidden border border-[#d6c5a9]">
            <button type="button" onClick={() => void exportFile(rt, 'xlsx')} className="px-2.5 py-1.5 bg-[#faf4ea] hover:bg-[#f6ebd1] font-semibold inline-flex items-center gap-1">
              <Download className="w-3 h-3" /> <span className="capitalize">{rt}</span> .xlsx
            </button>
            <button type="button" onClick={() => void exportFile(rt, 'csv')} className="px-2 py-1.5 bg-white hover:bg-[#f6ebd1] border-l border-[#d6c5a9]">
              .csv
            </button>
          </div>
        ))}
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-2 border-b border-[#e5d5bc]">
        {(['registrations', 'counters', 'volunteers'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setActiveTab(t)}
            className={`px-4 py-2 text-xs font-bold capitalize border-b-2 transition ${
              activeTab === t ? 'border-[#6b1426] text-[#6b1426]' : 'border-transparent text-[#6a5256]'
            }`}
          >
            {t === 'registrations' ? 'Registration-wise Details' : t === 'counters' ? 'Counter-wise Distribution' : 'Volunteer Performance'}
          </button>
        ))}
      </div>

      {activeTab === 'registrations' && (
        <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
          <div className="p-3 border-b border-[#f2e8da] flex gap-2">
            <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search AM26-..., name or village..." className="rounded-lg border border-[#d6c5a9] px-3 py-1.5 text-xs w-64" />
            <button type="button" onClick={() => void loadAll()} className="rounded-lg bg-[#6b1426] text-white px-3 py-1.5 text-xs font-bold">Filter</button>
          </div>
          <table className="w-full text-xs">
            <thead className="bg-[#f6ebd1] text-left text-[#3d0b16]">
              <tr>
                <th className="p-2.5">Reg ID</th><th>First Name</th><th>Village</th>
                <th>26 BF</th><th>26 LN</th><th>26 DN</th><th>27 BF</th><th>27 LN</th><th>27 DN</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f2e8da]">
              {regRows.map((r) => (
                <tr key={r.id} className="hover:bg-[#faf6f0]">
                  <td className="p-2.5 font-mono font-bold text-[#6b1426]">{r.registrationId}</td>
                  <td className="font-medium">{r.fullName}</td>
                  <td>{r.village || '—'}</td>
                  {['d1_breakfast', 'd1_lunch', 'd1_dinner', 'd2_breakfast', 'd2_lunch', 'd2_dinner'].map((code) => {
                    const m = r.meals.find((x) => x.code === code);
                    if (!m || !m.selected) return <td key={code} className="text-gray-400">—</td>;
                    return (
                      <td key={code}>
                        <span className="inline-block rounded bg-[#fff8e6] border border-[#dfb85d] px-1.5 py-0.5 font-semibold text-[#3d0b16]">
                          {m.issuedQty}/{m.allocatedQty}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {regRows.length === 0 && (
                <tr><td colSpan={9} className="p-6 text-center text-[#6a5256]">No matching registrations.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'counters' && (
        <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#f6ebd1] text-left text-xs">
              <tr><th className="p-3">Code</th><th>Counter</th><th>Date</th><th>Meal</th><th>Transactions</th><th>Unique Attendees</th><th className="p-3">Issued Qty</th></tr>
            </thead>
            <tbody className="divide-y divide-[#f2e8da]">
              {(reports?.byCounter ?? []).map((c) => (
                <tr key={c.counterId}>
                  <td className="p-3 font-mono text-xs font-bold text-[#6b1426]">{c.code}</td>
                  <td className="font-medium">{c.name}</td>
                  <td className="text-xs">{c.eventDate}</td>
                  <td className="text-xs">{c.mealNameEn}</td>
                  <td className="text-xs">{c.transactions}</td>
                  <td className="text-xs">{c.uniqueAttendees}</td>
                  <td className="p-3 font-bold text-emerald-700">{c.issuedQty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'volunteers' && (
        <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#f6ebd1] text-left text-xs">
              <tr><th className="p-3">Volunteer</th><th>Role</th><th>Allocations</th><th>Total Allocated Qty</th><th>Issuance Txns</th><th className="p-3">Total Issued Qty</th></tr>
            </thead>
            <tbody className="divide-y divide-[#f2e8da]">
              {(reports?.byVolunteer ?? []).map((v) => (
                <tr key={v.volunteerId}>
                  <td className="p-3 font-medium">{v.fullName}</td>
                  <td className="text-xs">{v.role}</td>
                  <td className="text-xs">{v.allocationsCount}</td>
                  <td className="text-xs font-bold text-[#6b1426]">{v.totalAllocatedQty}</td>
                  <td className="text-xs">{v.issuanceTransactions}</td>
                  <td className="p-3 font-bold text-emerald-700">{v.totalIssuedQty}</td>
                </tr>
              ))}
              {(reports?.byVolunteer ?? []).length === 0 && (
                <tr><td colSpan={6} className="p-6 text-center text-xs text-[#6a5256]">No volunteer meal activity recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
