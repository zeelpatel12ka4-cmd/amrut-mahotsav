'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, XCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api';

export default function QrVerifyPage() {
  const params = useParams<{ token: string }>();
  const [data, setData] = useState<{ valid: boolean; registrationId?: string; message: string; messageGu: string } | null>(null);

  useEffect(() => {
    if (!params.token) return;
    apiRequest<{ valid: boolean; registrationId?: string; message: string; messageGu: string }>(
      `/qr/verify/${encodeURIComponent(params.token)}`,
    )
      .then(setData)
      .catch(() => setData({ valid: false, message: 'Could not verify pass.', messageGu: 'પાસ ચકાસી શકાયો નથી.' }));
  }, [params.token]);

  return (
    <main className="min-h-screen bg-[#faf4ea] flex items-center justify-center p-5">
      <div className="max-w-sm w-full bg-white rounded-3xl border border-[#e5d5bc] shadow p-8 text-center space-y-3">
        {!data ? (
          <p className="text-sm text-[#6a5256]">Verifying pass...</p>
        ) : data.valid ? (
          <>
            <CheckCircle2 className="w-14 h-14 mx-auto text-emerald-600" />
            <h1 className="text-xl font-bold text-emerald-800">{data.messageGu}</h1>
            <p className="text-sm text-[#3d0b16]">{data.message}</p>
            {data.registrationId && (
              <div className="inline-block rounded-lg bg-[#f6ebd1] px-4 py-1.5 font-bold text-[#6b1426]">{data.registrationId}</div>
            )}
            <p className="text-xs text-[#6a5256] pt-2">Personal details are hidden for privacy. Authorized volunteers can check in via the Amrut Mahotsav scanner app.</p>
          </>
        ) : (
          <>
            <XCircle className="w-14 h-14 mx-auto text-red-600" />
            <h1 className="text-xl font-bold text-red-800">{data.messageGu}</h1>
            <p className="text-sm text-[#6a5256]">{data.message}</p>
          </>
        )}
        <Link href="/" className="block text-sm text-[#6b1426] underline pt-3">Home</Link>
      </div>
    </main>
  );
}
