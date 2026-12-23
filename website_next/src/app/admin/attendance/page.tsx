'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';

interface AttendanceRow {
  id: string;
  event_date: string;
  check_in_time: string;
  scan_method: string;
  status: string;
  offline_sheet_ref: string | null;
  correction_reason: string | null;
  event_registrations?: { registration_id: string; full_name: string } | null;
}

export default function AdminAttendancePage() {
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [offlineText, setOfflineText] = useState('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    apiRequest<AttendanceRow[]>('/admin/check-ins').then(setRows).catch((e) => setMsg(e.message));
  };

  useEffect(() => { load(); }, []);

  const correct = async (id: string) => {
    const reason = window.prompt('Mandatory attendance correction reason (min 5 chars):');
    if (!reason || reason.trim().length < 5) return;
    await apiRequest(`/check-ins/${id}/corrections`, {
      method: 'POST',
      body: JSON.stringify({ action: 'reverse', reason }),
    });
    setMsg('Attendance correction recorded with audit trail.');
    load();
  };

  const reconcileOffline = async () => {
    setMsg(null);
    const lines = offlineText.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      setValidationErrors(['Paste at least one CSV line first.']);
      return;
    }
    const errs: string[] = [];
    const entries: { registrationId: string; eventDate: string; offlineSheetRef: string }[] = [];
    lines.forEach((line, idx) => {
      const parts = line.split(',').map((s) => s.trim());
      if (parts.length < 3 || !parts[0] || !/^\d{4}-\d{2}-\d{2}$/.test(parts[1]) || parts[2].length < 2) {
        errs.push(`Line ${idx + 1}: Expected "REG_ID, YYYY-MM-DD, SHEET_REF"`);
      } else {
        entries.push({ registrationId: parts[0], eventDate: parts[1], offlineSheetRef: parts[2] });
      }
    });
    if (errs.length > 0) {
      setValidationErrors(errs);
      return;
    }
    setValidationErrors([]);
    const res = await apiRequest<{ total: number; results: { registrationId: string; outcome: string }[] }>('/admin/offline-reconcile', {
      method: 'POST',
      body: JSON.stringify({ entries }),
    });
    setMsg(`Reconciled ${res.total} rows: ${res.results.map((r) => `${r.registrationId}=${r.outcome}`).join(', ')}`);
    setOfflineText('');
    load();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#3d0b16]">Attendance &amp; Offline Paper Reconciliation</h1>
      {msg && <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] px-4 py-2 text-xs text-[#4a2b0d]">{msg}</div>}

      <div className="bg-white rounded-2xl border border-[#eadbc1] p-5 shadow-sm space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="font-bold text-sm text-[#3d0b16]">Paper Offline Sheet Reconciliation (TR-FR-026)</h2>
          <button type="button" onClick={() => window.print()} className="rounded-lg border border-[#d6c5a9] px-3 py-1 text-xs font-semibold hover:bg-[#f6ebd1]">
            Print Blank Sheet
          </button>
        </div>
        <p className="text-xs text-[#6a5256]">Paste CSV lines: <code>AM26-000001, 2026-12-26, OFF-D1-C1-001#1</code></p>
        <textarea rows={3} value={offlineText} onChange={(e) => setOfflineText(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] p-3 text-xs font-mono" />
        {validationErrors.length > 0 && (
          <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-800 space-y-0.5">
            {validationErrors.map((e, i) => <div key={i}>{e}</div>)}
          </div>
        )}
        <button type="button" onClick={() => void reconcileOffline()} className="rounded-xl bg-[#6b1426] text-white px-4 py-2 text-xs font-semibold">
          Reconcile Offline Entries
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#f6ebd1] text-left text-xs text-[#3d0b16]">
            <tr><th className="p-3">Reg ID</th><th>Name</th><th>Event Date</th><th>Time</th><th>Method</th><th>Status</th><th>Offline Ref</th><th className="p-3">Correction</th></tr>
          </thead>
          <tbody className="divide-y divide-[#f2e8da]">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="p-3 font-mono text-xs font-bold text-[#6b1426]">{r.event_registrations?.registration_id}</td>
                <td>{r.event_registrations?.full_name}</td>
                <td className="text-xs">{r.event_date}</td>
                <td className="text-xs">{new Date(r.check_in_time).toLocaleString()}</td>
                <td className="text-xs">{r.scan_method}</td>
                <td className="text-xs">{r.status}</td>
                <td className="text-xs font-mono">{r.offline_sheet_ref ?? '—'}</td>
                <td className="p-3">
                  {r.status === 'checked_in' && (
                    <button type="button" onClick={() => void correct(r.id)} className="text-xs text-red-700 underline">Reverse w/ reason</button>
                  )}
                  {r.correction_reason && <div className="text-[10px] text-[#6a5256]">{r.correction_reason}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
