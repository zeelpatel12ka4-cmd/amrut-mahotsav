'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';

interface DupRow {
  id: string;
  match_score: number;
  match_signals: Record<string, unknown>;
  status: string;
  decision_note: string | null;
  event_registrations?: { registration_id: string; full_name: string; mobile_e164: string; last_study_year: number } | null;
}

export default function AdminDuplicatesPage() {
  const [rows, setRows] = useState<DupRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    apiRequest<DupRow[]>('/admin/duplicates').then(setRows).catch((e) => setMsg(e.message));
  };

  useEffect(() => { load(); }, []);

  const decide = async (id: string, decision: 'confirmed_same_person' | 'different_person_shared_contact') => {
    const note = window.prompt(`Decision note for "${decision}":`);
    if (!note || note.trim().length < 3) return;
    await apiRequest(`/admin/duplicates/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    });
    setMsg('Decision recorded in audit history.');
    load();
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-[#3d0b16]">Duplicate Review Queue</h1>
      <p className="text-xs text-[#6a5256]">Shared family mobile numbers are allowed — never auto-merged or deleted.</p>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-800">{msg}</div>}

      <div className="space-y-3">
        {rows.map((d) => (
          <div key={d.id} className="bg-white rounded-2xl border border-[#eadbc1] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-[#6b1426]">{d.event_registrations?.registration_id}</span>
                <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-xs font-semibold">Score {d.match_score}</span>
                <span className="text-xs text-[#6a5256]">{d.status}</span>
              </div>
              <div className="font-bold mt-1">{d.event_registrations?.full_name}</div>
              <div className="text-xs text-[#6a5256] font-mono">{d.event_registrations?.mobile_e164} • Batch {d.event_registrations?.last_study_year}</div>
              <div className="text-[11px] text-[#7a5c54] mt-1">Signals: {JSON.stringify(d.match_signals)}</div>
              {d.decision_note && <div className="text-xs text-emerald-700 mt-1">Note: {d.decision_note}</div>}
            </div>
            {(d.status === 'possible_match' || d.status === 'needs_review') && (
              <div className="flex gap-2 shrink-0">
                <button type="button" onClick={() => void decide(d.id, 'different_person_shared_contact')} className="rounded-xl bg-emerald-700 text-white px-3 py-2 text-xs font-semibold hover:bg-emerald-800">
                  Different Person (Shared Phone)
                </button>
                <button type="button" onClick={() => void decide(d.id, 'confirmed_same_person')} className="rounded-xl bg-red-700 text-white px-3 py-2 text-xs font-semibold hover:bg-red-800">
                  Confirmed Same Person
                </button>
              </div>
            )}
          </div>
        ))}
        {rows.length === 0 && <div className="bg-white rounded-2xl border border-[#eadbc1] p-8 text-center text-xs text-[#6a5256]">No duplicate flags in queue.</div>}
      </div>
    </div>
  );
}
