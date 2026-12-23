'use client';

import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { apiRequest } from '@/lib/api';

interface ReportData {
  attendanceOverlap: { bothDays: number; day1Only: number; day2Only: number; neither: number };
  bySchool: { label: string; count: number }[];
  byYear: { label: string; count: number }[];
  byCity: { label: string; count: number }[];
  byRegistrationDate: { date: string; count: number }[];
}

export default function AdminReportsPage() {
  const [data, setData] = useState<ReportData | null>(null);

  useEffect(() => {
    apiRequest<ReportData>('/admin/reports').then(setData).catch(() => undefined);
  }, []);

  if (!data) return <div className="text-sm text-[#6a5256]">Loading analytics...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#3d0b16]">Reports &amp; Analytics</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Attended Both Days', data.attendanceOverlap.bothDays],
          ['Day 1 Only (26 Dec)', data.attendanceOverlap.day1Only],
          ['Day 2 Only (27 Dec)', data.attendanceOverlap.day2Only],
          ['Neither Day Yet', data.attendanceOverlap.neither],
        ].map(([lbl, val]) => (
          <div key={String(lbl)} className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm">
            <div className="text-xs text-[#6a5256] font-semibold">{lbl}</div>
            <div className="text-2xl font-bold text-[#3d0b16] mt-1">{val}</div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm">
        <h2 className="font-bold text-sm mb-3">Registrations by Date</h2>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.byRegistrationDate}>
              <XAxis dataKey="date" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill="#6b1426" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm">
          <h2 className="font-bold text-sm mb-3">By School / Institute</h2>
          <div className="space-y-2 text-xs">
            {data.bySchool.map((s) => (
              <div key={s.label} className="flex justify-between border-b border-[#f5ece0] pb-1">
                <span>{s.label}</span><strong>{s.count}</strong>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm">
          <h2 className="font-bold text-sm mb-3">Top Cities / Villages</h2>
          <div className="space-y-2 text-xs">
            {data.byCity.map((c) => (
              <div key={c.label} className="flex justify-between border-b border-[#f5ece0] pb-1">
                <span>{c.label}</span><strong>{c.count}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
