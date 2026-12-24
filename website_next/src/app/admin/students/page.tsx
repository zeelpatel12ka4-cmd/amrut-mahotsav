'use client';

import { useEffect, useState } from 'react';
import { Search, Download, QrCode, Ban, Pencil, Plus, X } from 'lucide-react';
import { API_BASE, apiRequest, type PublicSchool } from '@/lib/api';

interface StudentRow {
  id: string;
  registration_id: string;
  full_name: string;
  mobile_e164: string;
  mobile_verified: boolean;
  school_id: string | null;
  school_other_text: string | null;
  last_study_year: number | null;
  village: string | null;
  current_city: string | null;
  current_address: string | null;
  occupation: string | null;
  source: string;
  status: string;
  duplicate_review_status: string;
  schools?: { name_gu: string; name_en: string } | null;
}

export default function AdminStudentsPage() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [schools, setSchools] = useState<PublicSchool[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null);
  const [editing, setEditing] = useState<StudentRow | null>(null);

  const [formName, setFormName] = useState('');
  const [formMobile, setFormMobile] = useState('');
  const [formSchoolId, setFormSchoolId] = useState('');
  const [formSchoolOther, setFormSchoolOther] = useState('');
  const [formYear, setFormYear] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formOccupation, setFormOccupation] = useState('');
  const [formReason, setFormReason] = useState('');

  const load = (query = q) => {
    apiRequest<StudentRow[]>(`/registrations/search?q=${encodeURIComponent(query)}&pageSize=50`)
      .then(setRows)
      .catch((e) => setMsg(e.message));
  };

  useEffect(() => {
    load('');
    apiRequest<{ schools: PublicSchool[] }>('/config/public').then((c) => setSchools(c.schools)).catch(() => undefined);
  }, []);

  const openAdd = () => {
    setEditing(null);
    setFormName(''); setFormMobile(''); setFormSchoolId(''); setFormSchoolOther(''); setFormYear(''); setFormAddress(''); setFormOccupation(''); setFormReason('');
    setModalMode('add');
  };

  const openEdit = (r: StudentRow) => {
    setEditing(r);
    setFormName(r.full_name);
    setFormMobile(r.mobile_e164);
    setFormSchoolId(r.school_id ?? (r.school_other_text ? 'OTHER' : ''));
    setFormSchoolOther(r.school_other_text ?? '');
    setFormYear(r.last_study_year ? String(r.last_study_year) : '');
    setFormAddress(r.current_address ?? r.village ?? r.current_city ?? '');
    setFormOccupation(r.occupation ?? '');
    setFormReason('');
    setModalMode('edit');
  };

  const saveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const isOther = formSchoolId === 'OTHER' || !formSchoolId;
      if (modalMode === 'add') {
        await apiRequest('/registrations', {
          method: 'POST',
          idempotencyKey: `admin-${crypto.randomUUID()}`,
          body: JSON.stringify({
            fullName: formName,
            mobile: formMobile,
            schoolId: formSchoolId || null,
            lastStudyYear: formYear.trim() ? Number(formYear) : null,
            currentAddress: formAddress.trim(),
            occupation: formOccupation.trim() || null,
            selectedMealCodes: [],
            channel: 'web',
            confirmDistinctFromDuplicate: true,
          }),
        });
        setMsg('Manual registration created & queued for Excel sync.');
      } else if (modalMode === 'edit' && editing) {
        await apiRequest(`/registrations/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: formName,
            mobile: formMobile,
            schoolId: isOther ? null : formSchoolId,
            schoolOtherText: isOther ? formSchoolOther : null,
            lastStudyYear: formYear.trim() ? Number(formYear) : null,
            currentAddress: formAddress.trim() || null,
            occupation: formOccupation.trim() || null,
            reason: formReason || 'Admin portal edit',
          }),
        });
        setMsg(`Updated ${editing.registration_id} (audited + PDF cache invalidated).`);
      }
      setModalMode(null);
      load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const openPdf = (regUuid: string) => {
    window.open(`${API_BASE}/registrations/${regUuid}/id-card.pdf`, '_blank', 'noopener');
  };

  const regenerateQr = async (regUuid: string) => {
    const reason = window.prompt('Reason for revoking and regenerating QR (min 5 chars):');
    if (!reason || reason.trim().length < 5) return;
    await apiRequest(`/registrations/${regUuid}/qr/regenerate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    setMsg('QR regenerated. Previous QR revoked; Registration ID preserved.');
    load();
  };

  const deactivate = async (regUuid: string) => {
    const reason = window.prompt('Super Admin deactivation reason (min 5 chars):');
    if (!reason || reason.trim().length < 5) return;
    try {
      await apiRequest(`/registrations/${regUuid}/deactivate`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMsg('Registration deactivated and logged.');
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Deactivation failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-[#3d0b16]">Student Management</h1>
        <div className="flex flex-wrap gap-2">
          <form onSubmit={(e) => { e.preventDefault(); load(q); }} className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile, or AM26-..." className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white w-56" />
            <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#6b1426] text-white px-4 py-2 text-sm font-semibold">
              <Search className="w-4 h-4" /> Search
            </button>
          </form>
          <button type="button" onClick={openAdd} className="inline-flex items-center gap-1 rounded-xl bg-[#e7c268] text-[#3d0b16] px-4 py-2 text-sm font-bold">
            <Plus className="w-4 h-4" /> Add Student
          </button>
        </div>
      </div>

      {msg && <div className="rounded-xl bg-[#fff8e6] border border-[#dfb85d] px-4 py-2 text-xs text-[#4a2b0d]">{msg}</div>}

      <div className="bg-white rounded-2xl border border-[#eadbc1] shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#f6ebd1] text-left text-xs text-[#3d0b16]">
            <tr>
              <th className="p-3">Reg ID</th><th>First Name</th><th>Mobile</th><th>School</th><th>Year</th><th>Current Address</th><th>Occupation</th><th>Source</th><th>Status</th><th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f2e8da]">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-[#faf6f0]">
                <td className="p-3 font-mono text-xs font-bold text-[#6b1426]">{r.registration_id}</td>
                <td className="font-medium">{r.full_name}</td>
                <td className="text-xs font-mono">{r.mobile_e164}</td>
                <td className="text-xs">{r.schools?.name_gu ?? r.school_other_text ?? 'Other'}</td>
                <td className="text-xs">{r.last_study_year ?? '—'}</td>
                <td className="text-xs max-w-[200px] truncate" title={r.current_address ?? r.village ?? r.current_city ?? ''}>{r.current_address ?? r.village ?? r.current_city ?? '—'}</td>
                <td className="text-xs">{r.occupation ?? '—'}</td>
                <td className="text-xs text-[#6a5256]">{r.source}</td>
                <td className="text-xs">{r.status}</td>
                <td className="p-3 flex gap-1.5">
                  <button type="button" title="Edit Details" onClick={() => openEdit(r)} className="p-1.5 rounded-lg border border-[#d6c5a9] hover:bg-[#f6ebd1]"><Pencil className="w-3.5 h-3.5" /></button>
                  <button type="button" title="ID Card PDF" onClick={() => openPdf(r.id)} className="p-1.5 rounded-lg border border-[#d6c5a9] hover:bg-[#f6ebd1]"><Download className="w-3.5 h-3.5" /></button>
                  <button type="button" title="Regenerate QR" onClick={() => void regenerateQr(r.id)} className="p-1.5 rounded-lg border border-[#d6c5a9] hover:bg-[#f6ebd1]"><QrCode className="w-3.5 h-3.5" /></button>
                  <button type="button" title="Deactivate" onClick={() => void deactivate(r.id)} className="p-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50"><Ban className="w-3.5 h-3.5" /></button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={10} className="p-8 text-center text-xs text-[#6a5256]">No matching registrations found.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <form onSubmit={(e) => void saveModal(e)} className="max-w-md w-full bg-white rounded-2xl p-6 shadow-2xl space-y-3">
            <div className="flex justify-between items-center border-b border-[#f0e5d2] pb-2">
              <h2 className="font-bold text-lg text-[#3d0b16]">{modalMode === 'add' ? 'Add Registration Manually' : `Edit ${editing?.registration_id}`}</h2>
              <button type="button" onClick={() => setModalMode(null)}><X className="w-4 h-4" /></button>
            </div>
            <input required placeholder="First Name *" value={formName} onChange={(e) => setFormName(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
            <input required placeholder="Mobile *" value={formMobile} onChange={(e) => setFormMobile(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
            <select required value={formSchoolId} onChange={(e) => setFormSchoolId(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white">
              <option value="">Select School *</option>
              {schools.map((s) => <option key={s.id} value={s.id}>{s.name_gu} ({s.name_en})</option>)}
              {modalMode === 'edit' && formSchoolId === 'OTHER' && <option value="OTHER">Other / અન્ય (legacy)</option>}
            </select>
            {modalMode === 'edit' && formSchoolId === 'OTHER' && (
              <input required placeholder="Other School Name *" value={formSchoolOther} onChange={(e) => setFormSchoolOther(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
            )}
            <textarea required rows={2} placeholder="Current Address *" value={formAddress} onChange={(e) => setFormAddress(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={1930} max={2026} placeholder="Year (optional)" value={formYear} onChange={(e) => setFormYear(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
              <input placeholder="Occupation (optional)" value={formOccupation} onChange={(e) => setFormOccupation(e.target.value)} className="rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
            </div>
            {modalMode === 'edit' && (
              <input placeholder="Audit Reason (e.g., typo fix)" value={formReason} onChange={(e) => setFormReason(e.target.value)} className="w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm" />
            )}
            <button type="submit" className="w-full rounded-xl bg-[#6b1426] text-white py-2.5 text-sm font-bold">
              {modalMode === 'add' ? 'Create Registration' : 'Save Audited Edit'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
