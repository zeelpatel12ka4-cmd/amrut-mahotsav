'use client';

import { useState } from 'react';
import { Upload, Download } from 'lucide-react';
import { API_BASE, apiRequest } from '@/lib/api';

interface PreviewRes {
  batch: { id: string; import_type: string; file_name: string; file_sha256: string; total_rows: number; valid_rows: number; error_rows: number };
  headers: string[];
  sampleErrors: { row: number; message: string }[];
}

export default function AdminImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [importType, setImportType] = useState<'alumni_reference' | 'event_registration'>('alumni_reference');
  const [mapName, setMapName] = useState('');
  const [mapMobile, setMapMobile] = useState('');
  const [mapSchool, setMapSchool] = useState('');
  const [mapYear, setMapYear] = useState('');
  const [preview, setPreview] = useState<PreviewRes | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const runPreview = async () => {
    if (!file) return;
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('importType', importType);
      const columnMap: Record<string, string> = {};
      if (mapName.trim()) columnMap.fullName = mapName.trim();
      if (mapMobile.trim()) columnMap.mobile = mapMobile.trim();
      if (mapSchool.trim()) columnMap.school = mapSchool.trim();
      if (mapYear.trim()) columnMap.lastStudyYear = mapYear.trim();
      if (Object.keys(columnMap).length > 0) fd.append('columnMap', JSON.stringify(columnMap));
      const res = await apiRequest<PreviewRes>('/admin/imports/preview', { method: 'POST', body: fd });
      setPreview(res);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Preview failed');
    }
  };

  const commit = async () => {
    if (!preview) return;
    const res = await apiRequest<{ committedRows: number; skippedRows: number; targetTable: string }>(`/admin/imports/${preview.batch.id}/commit`, { method: 'POST' });
    setMsg(`Committed ${res.committedRows} rows (skipped ${res.skippedRows}) into ${res.targetTable}.`);
    setPreview(null);
  };

  return (
    <div className="max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold text-[#3d0b16]">Bulk Import (XLSX &amp; CSV)</h1>
      <p className="text-xs text-[#6a5256]">Historical workbook defaults to <code>alumni_master</code> (reference only) — never silently overwrites or merges people.</p>
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">{msg}</div>}

      <div className="bg-white rounded-2xl border border-[#eadbc1] p-6 shadow-sm space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-semibold">
            Target Import Type
            <select value={importType} onChange={(e) => setImportType(e.target.value as 'alumni_reference' | 'event_registration')} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2 text-sm bg-white">
              <option value="alumni_reference">Historical Alumni Reference (alumni_master)</option>
              <option value="event_registration">Event Registrations (validated via pipeline)</option>
            </select>
          </label>
          <label className="block text-xs font-semibold">
            File (.xlsx or .csv)
            <input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block text-xs" />
          </label>
        </div>

        <details className="text-xs text-[#6a5256]">
          <summary className="cursor-pointer font-semibold text-[#6b1426]">Optional: Custom column header mapping</summary>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <input placeholder="Full Name header" value={mapName} onChange={(e) => setMapName(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2 py-1.5" />
            <input placeholder="Mobile header" value={mapMobile} onChange={(e) => setMapMobile(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2 py-1.5" />
            <input placeholder="School header" value={mapSchool} onChange={(e) => setMapSchool(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2 py-1.5" />
            <input placeholder="Last Study Year header" value={mapYear} onChange={(e) => setMapYear(e.target.value)} className="rounded-lg border border-[#d6c5a9] px-2 py-1.5" />
          </div>
        </details>

        <button type="button" disabled={!file} onClick={() => void runPreview()} className="inline-flex items-center gap-2 rounded-xl bg-[#6b1426] text-white px-5 py-2.5 text-sm font-semibold disabled:opacity-50">
          <Upload className="w-4 h-4" /> Validate &amp; Preview
        </button>
      </div>

      {preview && (
        <div className="bg-white rounded-2xl border border-[#dfb85d] p-5 space-y-3">
          <div className="font-bold">{preview.batch.file_name} ({preview.batch.import_type})</div>
          <div className="text-xs font-mono text-[#6a5256]">SHA-256: {preview.batch.file_sha256.slice(0, 20)}...</div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span>Total: <strong>{preview.batch.total_rows}</strong></span>
            <span className="text-emerald-700">Valid: <strong>{preview.batch.valid_rows}</strong></span>
            <span className="text-red-700">Errors: <strong>{preview.batch.error_rows}</strong></span>
          </div>
          {preview.sampleErrors.length > 0 && (
            <div className="space-y-2">
              <div className="max-h-36 overflow-y-auto rounded-lg bg-red-50 p-3 text-xs text-red-800">
                {preview.sampleErrors.map((e, i) => <div key={i}>Row {e.row}: {e.message}</div>)}
              </div>
              <a
                href={`${API_BASE}/admin/imports/${preview.batch.id}/errors.xlsx`}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6b1426] underline"
              >
                <Download className="w-3.5 h-3.5" /> Download full error report (.xlsx)
              </a>
            </div>
          )}
          <button type="button" onClick={() => void commit()} className="rounded-xl bg-emerald-700 text-white px-5 py-2.5 text-sm font-bold">
            Approve &amp; Commit Batch
          </button>
        </div>
      )}
    </div>
  );
}
