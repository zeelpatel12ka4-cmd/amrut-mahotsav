'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';

interface AuditRow {
  id: string; actor_role: string; action: string; target_table: string; target_id: string | null;
  reason: string | null; created_at: string;
}

export default function AdminAuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  useEffect(() => {
    apiRequest<AuditRow[]>('/admin/audit').then(setRows).catch(() => undefined);
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-[#3d0b16]">Immutable Audit Logs</h1>
      <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[#f6ebd1] text-left">
            <tr><th className="p-3">Time</th><th>Role</th><th>Action</th><th>Table</th><th>Target</th><th>Reason</th></tr>
          </thead>
          <tbody className="divide-y divide-[#f2e8da]">
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="p-3">{new Date(a.created_at).toLocaleString()}</td>
                <td>{a.actor_role}</td>
                <td className="font-mono font-semibold text-[#6b1426]">{a.action}</td>
                <td>{a.target_table}</td>
                <td className="font-mono">{a.target_id ?? '—'}</td>
                <td>{a.reason ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
