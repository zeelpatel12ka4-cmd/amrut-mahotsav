'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';

interface CounterRow { id: string; code: string; name: string; }
interface VolunteerRow {
  id: string; full_name: string; email: string; role: string; status: string;
  assigned_counter_id: string | null;
  counters?: { id: string; code: string; name: string } | null;
}

export default function AdminVolunteersPage() {
  const [rows, setRows] = useState<VolunteerRow[]>([]);
  const [counters, setCounters] = useState<CounterRow[]>([]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'volunteer' | 'admin'>('volunteer');
  const [counterId, setCounterId] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    apiRequest<VolunteerRow[]>('/admin/volunteers').then(setRows).catch((e) => setMsg(e.message));
    apiRequest<CounterRow[]>('/admin/counters').then(setCounters).catch(() => undefined);
  };

  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/admin/volunteers', {
      method: 'POST',
      body: JSON.stringify({ fullName, email, password, role, assignedCounterId: counterId || null }),
    });
    setFullName(''); setEmail(''); setPassword(''); setCounterId('');
    setMsg('Individual account created.');
    load();
  };

  const assignCounter = async (v: VolunteerRow, newCounterId: string) => {
    await apiRequest(`/admin/volunteers/${v.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ assignedCounterId: newCounterId || null }),
    });
    setMsg(`Updated counter assignment for ${v.full_name}.`);
    load();
  };

  const toggleStatus = async (v: VolunteerRow) => {
    const status = v.status === 'active' ? 'suspended' : 'active';
    await apiRequest(`/admin/volunteers/${v.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    load();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#3d0b16]">Volunteers &amp; Counters (Super Admin)</h1>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-800">{msg}</div>}

      <form onSubmit={(e) => void create(e)} className="bg-white rounded-2xl border border-[#eadbc1] p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 shadow-sm">
        <input required placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
        <input required type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
        <input required type="password" placeholder="Password (8+)" value={password} onChange={(e) => setPassword(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
        <select value={role} onChange={(e) => setRole(e.target.value as 'volunteer' | 'admin')} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white">
          <option value="volunteer">Volunteer</option>
          <option value="admin">Admin</option>
        </select>
        <select value={counterId} onChange={(e) => setCounterId(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white">
          <option value="">No Counter</option>
          {counters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="submit" className="rounded-xl bg-[#6b1426] text-white font-bold text-sm py-2">Create Account</button>
      </form>

      <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#f6ebd1] text-left text-xs">
            <tr><th className="p-3">Name</th><th>Email</th><th>Role</th><th>Assigned Counter</th><th>Status</th><th className="p-3">Action</th></tr>
          </thead>
          <tbody className="divide-y divide-[#f2e8da]">
            {rows.map((v) => (
              <tr key={v.id}>
                <td className="p-3 font-medium">{v.full_name}</td>
                <td className="text-xs">{v.email}</td>
                <td className="text-xs">{v.role}</td>
                <td className="text-xs">
                  <select
                    value={v.assigned_counter_id ?? ''}
                    onChange={(e) => void assignCounter(v, e.target.value)}
                    className="rounded-lg border border-[#d6c5a9] px-2 py-1 text-xs bg-white"
                  >
                    <option value="">Unassigned</option>
                    {counters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </td>
                <td className="text-xs">{v.status}</td>
                <td className="p-3"><button type="button" onClick={() => void toggleStatus(v)} className="text-xs underline text-[#6b1426]">{v.status === 'active' ? 'Suspend' : 'Activate'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
