'use client';

import Link from 'next/link';
import { CheckCircle2, ArrowRight } from 'lucide-react';

export default function RetiredMealCountersPage() {
  return (
    <div className="max-w-xl mx-auto mt-8 bg-white rounded-2xl border border-[#dfb85d] p-6 shadow-sm space-y-4">
      <div className="flex items-center gap-2 text-[#6b1426] font-bold text-lg">
        <CheckCircle2 className="w-5 h-5" />
        Meal Counters Removed (Unified Desk)
      </div>
      <p className="text-sm text-[#4a2b0d]">
        Separate meal distribution counters and per-counter volunteer assignments are no longer needed.
        Every active volunteer can now check in attendees, edit all 6 meal pass quantities, and automatically
        issue passes directly from the unified Check-in &amp; Meals console.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/admin/check-in"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#6b1426] text-white px-4 py-2.5 text-sm font-bold hover:bg-[#5e1020]"
        >
          Open Check-in &amp; Meals <ArrowRight className="w-4 h-4" />
        </Link>
        <Link
          href="/admin/meals"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#d6c5a9] px-4 py-2.5 text-sm font-bold text-[#3d0b16] hover:bg-[#faf4ea]"
        >
          View Meal Pass Management
        </Link>
      </div>
    </div>
  );
}
