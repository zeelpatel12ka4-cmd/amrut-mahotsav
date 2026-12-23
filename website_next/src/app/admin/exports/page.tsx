'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { API_BASE, apiRequest, type PublicSchool } from '@/lib/api';

const EXPORTS = [
  { key: 'all_registrations', label: 'All Registrations' },
  { key: 'new_registrations', label: 'New Registrations (Date Filtered)' },
  { key: 'day1_attendance', label: 'Day 1 Attendance (26 Dec)' },
  { key: 'day2_attendance', label: 'Day 2 Attendance (27 Dec)' },
  { key: 'not_attended', label: 'Registered Not Attended' },
  { key: 'school_wise', label: 'School-wise Report (+ D1/D2)' },
  { key: 'duplicate_review', label: 'Duplicate Review Log' },
  { key: 'custom', label: 'Custom Export' },
];

const CUSTOM_COLS = [
  { key: 'registration_id', label: 'Registration ID' },
  { key: 'full_name', label: 'Full Name' },
  { key: 'mobile_e164', label: 'Mobile' },
  { key: 'whatsapp_e164', label: 'WhatsApp' },
  { key: 'school', label: 'School' },
  { key: 'last_study_year', label: 'Last Study Year' },
  { key: 'birth_place', label: 'Birth Place' },
  { key: 'current_city', label: 'Current City' },
  { key: 'year_of_birth', label: 'Year of Birth' },
  { key: 'qualification', label: 'Qualification' },
  { key: 'occupation', label: 'Occupation' },
  { key: 'email', label: 'Email' },
  { key: 'source', label: 'Source' },
  { key: 'status', label: 'Status' },
];

export default function AdminExportsPage() {
  const [format, setFormat] = useState<'xlsx' | 'csv'>('xlsx');
  const [schoolId, setSchoolId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedCols, setSelectedCols] = useState<string[]>(['registration_id', 'full_name', 'mobile_e164', 'school', 'last_study_year']);
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ schools: PublicSchool[] }>('/config/public').then((c) => setSchools(c.schools)).catch(() => undefined);
  }, []);

  const toggleCol = (k: string) => {
    setSelectedCols((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const downloadExport = async (exportType: string) => {
    setMsg(null);
    const res = await fetch(`${API_BASE}/admin/exports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        exportType,
        format,
        ...(schoolId ? { schoolId } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
        ...(exportType === 'custom' ? { columns: selectedCols } : {}),
      }),
    });
    if (!res.ok) {
      setMsg(`Export denied or failed (HTTP ${res.status})`);
      return;
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `amrut-${exportType}.${format}`;
    a.click();
    setMsg(`Downloaded amrut-${exportType}.${format} (action logged in audit trail).`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#3d0b16]">Exports (All 8 PRD Reports)</h1>
          <p className="text-xs text-[#6a5256]">Formula-injection sanitized • Role restricted • Audited</p>
        </div>
        <select value={format} onChange={(e) => setFormat(e.target.value as 'xlsx' | 'csv')} className="rounded-xl border border-[#d6c5a9] bg-white px-3 py-2 text-sm font-semibold">
          <option value="xlsx">Excel (.xlsx)</option>
          <option value="csv">CSV (UTF-8 BOM for Gujarati)</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-[#eadbc1] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 shadow-sm">
        <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white">
          <option value="">All Schools</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name_gu}</option>)}
        </select>
        <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
        <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
      </div>

      <div className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm space-y-2">
        <div className="text-xs font-bold text-[#3d0b16]">Custom Export Columns (allowlisted):</div>
        <div className="flex flex-wrap gap-2">
          {CUSTOM_COLS.map((c) => (
            <label key={c.key} className="inline-flex items-center gap-1.5 text-xs bg-[#faf4ea] px-2.5 py-1 rounded-lg border border-[#e5d5bc] cursor-pointer">
              <input type="checkbox" checked={selectedCols.includes(c.key)} onChange={() => toggleCol(c.key)} className="accent-[#6b1426]" />
              {c.label}
            </label>
          ))}
        </div>
      </div>

      {msg && <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] px-4 py-2 text-xs">{msg}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {EXPORTS.map((ex) => (
          <button
            key={ex.key}
            type="button"
            onClick={() => void downloadExport(ex.key)}
            className="text-left bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm hover:border-[#6b1426] hover:bg-[#fffaf0] transition space-y-2"
          >
            <Download className="w-5 h-5 text-[#6b1426]" />
            <div className="font-bold text-sm text-[#3d0b16]">{ex.label}</div>
            <div className="text-[11px] text-[#6a5256]">Download .{format}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
