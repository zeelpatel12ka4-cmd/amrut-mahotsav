'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';

interface Props {
  onDecoded: (text: string) => void;
  active: boolean;
}

/**
 * Guarded React 19 client wrapper around html5-qrcode (used for R8 backup web check-in).
 * Prevents Strict Mode double-mount DOM conflicts & guarantees camera cleanup on unmount.
 */
export function WebQrScanner({ onDecoded, active }: Props) {
  const instanceRef = useRef<Html5Qrcode | null>(null);
  const startedRef = useRef(false);
  const onDecodedRef = useRef(onDecoded);
  const [camError, setCamError] = useState<string | null>(null);
  const regionId = 'amrut-web-qr-region';

  useEffect(() => {
    onDecodedRef.current = onDecoded;
  }, [onDecoded]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const scanner = new Html5Qrcode(regionId);
    instanceRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          onDecodedRef.current(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        },
      )
      .then(() => {
        if (!cancelled) startedRef.current = true;
      })
      .catch((err) => {
        if (!cancelled) setCamError(err instanceof Error ? err.message : 'Camera permission denied or unavailable.');
      });

    return () => {
      cancelled = true;
      const cur = instanceRef.current;
      if (cur && startedRef.current) {
        startedRef.current = false;
        cur.stop().then(() => cur.clear()).catch(() => undefined);
      }
      instanceRef.current = null;
    };
  }, [active]);

  return (
    <div className="space-y-2">
      <div id={regionId} className="w-full max-w-sm mx-auto rounded-xl overflow-hidden border border-[#d7b159] bg-black min-h-[260px]" />
      {camError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-center">
          Camera error: {camError}. Use manual Registration ID search below.
        </p>
      )}
    </div>
  );
}
