'use client';

import { useEffect, useState } from 'react';
import { Search, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequest, ApiError, type PublicSchool } from '@/lib/api';

interface AlumniRow {
  id: string;
  source_row_number: number;
  full_name_raw: string;
  mobile_e164: string | null;
  school_id: string | null;
  school_raw: string | null;
  last_study_year_num: number | null;
  current_city_raw: string | null;
  schools?: { name_gu: string; name_en: string } | null;
  promoted: { regUuid: string; regCode: string; d1: boolean; d2: boolean } | null;
}

export default function AdminAlumniPage() {
  const [q, setQ] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<AlumniRow[]>([]);
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const pageSize = 50;

  const load = async (nextPage = page, nextQ = q, nextSchool = schoolId) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(nextPage),
        pageSize: String(pageSize),
        ...(nextQ.trim() ? { q: nextQ.trim() } : {}),
        ...(nextSchool ? { schoolId: nextSchool } : {}),
      });
      const res = await fetch(`/api/v1/admin/alumni?${qs.toString()}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok || json.success === false) {
        throw new Error(json.error?.message ?? 'Failed to load alumni directory');
      }
      setRows(json.data as AlumniRow[]);
      setTotal(Number(json.meta?.pagination?.total ?? json.meta?.total ?? 0));
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Failed to load alumni directory' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    apiRequest<{ schools: PublicSchool[] }>('/config/public')
      .then((c) => setSchools(c.schools ?? []))
      .catch(() => undefined);
    void load(1, '', '');
  }, []);

  const checkInRow = async (r: AlumniRow) => {
    setBusyId(r.id);
    setMsg(null);
    try {
      const kind = r.promoted ? 'registered' : 'preregistered';
      const id = r.promoted ? r.promoted.regUuid : r.id;
      const res = await apiRequest<{ registrationId: string; fullName: string; eventDate: string; promoted: boolean }>(
        '/quick-checkin/confirm',
        {
          method: 'POST',
          body: JSON.stringify({ kind, id, mode: 'check_in' }),
        },
      );
      setMsg({
        kind: 'ok',
        text: `Checked in ${res.fullName} → ${res.registrationId} (${res.eventDate})${res.promoted ? ' [Promoted from Excel]' : ''}.`,
      });
      await load(page, q, schoolId);
    } catch (e) {
      setMsg({
        kind: 'err',
        text: e instanceof ApiError ? e.message : 'Check-in failed',
      });
    } finally {
      setBusyId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#3d0b16]">Pre-registered Alumni ({total})</h1>
          <p className="text-xs text-[#6a5256]">
            Imported Excel workbook directory • 1-click check-in promotes a row to <span className="font-mono">AM26-XXXXXX</span> + QR pass
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            void load(1, q, schoolId);
          }}
          className="flex flex-wrap gap-2"
        >
          <select
            value={schoolId}
            onChange={(e) => {
              setSchoolId(e.target.value);
              setPage(1);
              void load(1, q, e.target.value);
            }}
            className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white"
          >
            <option value="">All Schools</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>{s.name_en}</option>
            ))}
          </select>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or mobile..."
            className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white w-56"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-[#6b1426] text-white px-4 py-2 text-sm font-semibold"
          >
            <Search className="w-4 h-4" /> Search
          </button>
        </form>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            msg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#f6ebd1] text-left text-xs text-[#3d0b16]">
            <tr>
              <th className="p-3">#</th>
              <th>Full Name</th>
              <th>Mobile</th>
              <th>School</th>
              <th>Year</th>
              <th>City</th>
              <th>Status</th>
              <th>Attendance</th>
              <th className="p-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f2e8da]">
            {loading ? (
              <tr><td colSpan={9} className="p-8 text-center text-xs text-[#6a5256]">Loading alumni records...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={9} className="p-8 text-center text-xs text-[#6a5256]">No matching pre-registered alumni.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="hover:bg-[#faf6f0]">
                  <td className="p-3 text-xs text-[#6a5256]">{r.source_row_number}</td>
                  <td className="font-medium text-[#3d0b16]">{r.full_name_raw}</td>
                  <td className="text-xs font-mono">{r.mobile_e164 ?? '—'}</td>
                  <td className="text-xs">{r.schools?.name_en ?? r.school_raw ?? '—'}</td>
                  <td className="text-xs">{r.last_study_year_num ?? '—'}</td>
                  <td className="text-xs text-[#6a5256]">{r.current_city_raw ?? '—'}</td>
                  <td className="text-xs">
                    {r.promoted ? (
                      <span className="font-mono font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                        {r.promoted.regCode}
                      </span>
                    ) : (
                      <span className="text-[#6b1426] bg-[#f6ebd1] px-2 py-0.5 rounded-full font-semibold">
                        Pre-reg
                      </span>
                    )}
                  </td>
                  <td className="text-[11px]">
                    {r.promoted ? (
                      <div className="flex gap-1">
                        <span className={`px-1.5 py-0.5 rounded ${r.promoted.d1 ? 'bg-emerald-100 text-emerald-800 font-bold' : 'bg-gray-100 text-gray-500'}`}>D1</span>
                        <span className={`px-1.5 py-0.5 rounded ${r.promoted.d2 ? 'bg-emerald-100 text-emerald-800 font-bold' : 'bg-gray-100 text-gray-500'}`}>D2</span>
                      </div>
                    ) : '—'}
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void checkInRow(r)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 text-white px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {busyId === r.id ? '...' : 'Check In'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-[#6a5256]">
        <span>Page {page} of {totalPages} • {total} total records</span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => {
              const p = page - 1;
              setPage(p);
              void load(p, q, schoolId);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#d6c5a9] bg-white px-3 py-1.5 disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => {
              const p = page + 1;
              setPage(p);
              void load(p, q, schoolId);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#d6c5a9] bg-white px-3 py-1.5 disabled:opacity-40"
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
