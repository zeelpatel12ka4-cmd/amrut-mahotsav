'use client';

import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';

interface SyncPayload {
  jobs: { id: string; entity_type: string; operation: string; status: string; attempt_count: number; lease_owner: string | null; last_error: string | null; created_at: string }[];
  latestSnapshot: { versionKey?: string; generatedAt?: string; registrationCount?: number; attendanceCount?: number } | null;
}

export default function AdminSyncPage() {
  const [data, setData] = useState<SyncPayload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    apiRequest<SyncPayload>('/admin/sync/jobs').then(setData).catch((e) => setMsg(e.message));
  };

  useEffect(() => { load(); }, []);

  const reconcile = async () => {
    setMsg('Rebuilding 7-sheet master Excel snapshot...');
    const res = await apiRequest<{ versionKey: string; regCount: number; attCount: number }>('/admin/sync/reconcile', { method: 'POST' });
    setMsg(`Snapshot uploaded: ${res.versionKey} (${res.regCount} regs, ${res.attCount} attendance rows)`);
    load();
  };

  const downloadMaster = async () => {
    const res = await apiRequest<{ url: string }>('/admin/sync/master/download');
    window.open(res.url, '_blank');
  };

  const retry = async (id: string) => {
    await apiRequest(`/admin/sync/jobs/${id}/retry`, { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#3d0b16]">Excel Outbox Synchronization</h1>
          <p className="text-xs text-[#6a5256]">Supabase is authoritative • Leased worker writes versioned 7-sheet snapshots</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void reconcile()} className="inline-flex items-center gap-1.5 rounded-xl bg-[#6b1426] text-white px-4 py-2 text-xs font-semibold">
            <RefreshCw className="w-3.5 h-3.5" /> Reconcile Now
          </button>
          <button type="button" onClick={() => void downloadMaster()} className="inline-flex items-center gap-1.5 rounded-xl bg-[#e7c268] text-[#3d0b16] px-4 py-2 text-xs font-bold">
            <Download className="w-3.5 h-3.5" /> Download Master .xlsx
          </button>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] px-4 py-2 text-xs">{msg}</div>}

      {data?.latestSnapshot && (
        <div className="bg-white rounded-2xl border border-[#eadbc1] p-4 text-xs flex flex-wrap gap-6">
          <span>Latest: <code className="font-mono">{data.latestSnapshot.versionKey}</code></span>
          <span>Regs: <strong>{data.latestSnapshot.registrationCount}</strong></span>
          <span>Attendance: <strong>{data.latestSnapshot.attendanceCount}</strong></span>
          <span>Updated: {data.latestSnapshot.generatedAt}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[#f6ebd1] text-left">
            <tr><th className="p-3">Entity</th><th>Op</th><th>Status</th><th>Attempts</th><th>Lease</th><th>Error</th><th className="p-3">Action</th></tr>
          </thead>
          <tbody className="divide-y divide-[#f2e8da]">
            {(data?.jobs ?? []).map((j) => (
              <tr key={j.id}>
                <td className="p-3">{j.entity_type}</td>
                <td>{j.operation}</td>
                <td>{j.status}</td>
                <td>{j.attempt_count}</td>
                <td className="font-mono">{j.lease_owner ?? '—'}</td>
                <td className="text-red-700 max-w-xs truncate">{j.last_error ?? '—'}</td>
                <td className="p-3">{j.status === 'failed' && <button type="button" onClick={() => void retry(j.id)} className="text-[#6b1426] underline">Retry</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
