'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';

interface DashboardData {
  totals: {
    registrations: number;
    selfRegistrations: number;
    volunteerRegistrations: number;
    day1Attendance: number;
    day2Attendance: number;
    registeredNotAttended: number;
    unresolvedDuplicates: number;
  };
  syncHealth: { pending: number; leased: number; completed: number; failed: number };
  recentRegistrations: { id: string; registration_id: string; full_name: string; source: string; status: string; created_at: string }[];
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setErr(null);
    apiRequest<DashboardData>('/admin/dashboard').then(setData).catch((e) => setErr(e.message));
  };

  useEffect(() => { load(); }, []);

  if (err) return <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800">{err}</div>;
  if (!data) return <div className="text-sm text-[#6a5256]">Loading dashboard metrics...</div>;

  const cards = [
    { label: 'Total Registrations', value: data.totals.registrations },
    { label: 'Self-Registrations', value: data.totals.selfRegistrations },
    { label: 'Volunteer-Assisted', value: data.totals.volunteerRegistrations },
    { label: 'Day 1 (26 Dec)', value: data.totals.day1Attendance },
    { label: 'Day 2 (27 Dec)', value: data.totals.day2Attendance },
    { label: 'Not Yet Attended', value: data.totals.registeredNotAttended },
    { label: 'Unresolved Duplicates', value: data.totals.unresolvedDuplicates, warn: data.totals.unresolvedDuplicates > 0 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#3d0b16]">Dashboard</h1>
          <p className="text-xs text-[#6a5256]">Live Amrut Mahotsav 2026 metrics (Authoritative Supabase DB)</p>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#d6c5a9] px-3 py-2 text-xs font-semibold hover:bg-[#f6ebd1]">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div key={c.label} className={`rounded-2xl p-4 border shadow-sm ${c.warn ? 'bg-amber-50 border-amber-300' : 'bg-white border-[#eadbc1]'}`}>
            <div className="text-xs font-semibold text-[#6a5256]">{c.label}</div>
            <div className="text-3xl font-bold text-[#3d0b16] mt-1">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm">
          <h2 className="font-bold text-[#3d0b16] mb-3">Recent Registrations</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-[#6a5256] border-b border-[#f0e5d2]">
                <tr><th className="py-2">Reg ID</th><th>Name</th><th>Source</th><th>Status</th></tr>
              </thead>
              <tbody className="divide-y divide-[#f5ece0]">
                {data.recentRegistrations.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 font-mono text-xs text-[#6b1426] font-semibold">{r.registration_id}</td>
                    <td>{r.full_name}</td>
                    <td className="text-xs text-[#6a5256]">{r.source}</td>
                    <td><span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-xs">{r.status}</span></td>
                  </tr>
                ))}
                {data.recentRegistrations.length === 0 && (
                  <tr><td colSpan={4} className="py-6 text-center text-xs text-[#6a5256]">No event registrations yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm space-y-3">
          <h2 className="font-bold text-[#3d0b16]">Excel Sync Health</h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Pending / Retry</span><strong className="text-amber-700">{data.syncHealth.pending}</strong></div>
            <div className="flex justify-between"><span>In Progress (Leased)</span><strong>{data.syncHealth.leased}</strong></div>
            <div className="flex justify-between"><span>Completed</span><strong className="text-emerald-700">{data.syncHealth.completed}</strong></div>
            <div className="flex justify-between"><span>Failed</span><strong className="text-red-700">{data.syncHealth.failed}</strong></div>
          </div>
          <Link href="/admin/sync" className="block text-center rounded-xl bg-[#6b1426] text-white py-2 text-xs font-semibold hover:bg-[#5e1020]">
            Manage Excel Sync →
          </Link>
        </div>
      </div>
    </div>
  );
}
