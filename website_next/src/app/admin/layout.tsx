'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  GitCompareArrows,
  QrCode,
  CalendarCheck,
  Upload,
  Download,
  BarChart3,
  RefreshCw,
  ScrollText,
  UserCog,
  Settings,
  LogOut,
  ShieldCheck,
  Menu,
  X,
  Utensils,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';

interface StaffProfile {
  id: string;
  fullName: string;
  email: string;
  role: 'super_admin' | 'admin' | 'volunteer';
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: StaffProfile['role'][];
}

const navItems: NavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'super_admin'] },
  { href: '/admin/students', label: 'Students', icon: Users, roles: ['admin', 'super_admin'] },
  { href: '/admin/alumni', label: 'Alumni (Pre-reg)', icon: Users, roles: ['admin', 'super_admin'] },
  { href: '/admin/duplicates', label: 'Duplicates', icon: GitCompareArrows, roles: ['admin', 'super_admin'] },
  { href: '/admin/check-in', label: 'Check-in & Meals', icon: QrCode, roles: ['volunteer', 'admin', 'super_admin'] },
  { href: '/admin/meals', label: 'Meal Passes', icon: Utensils, roles: ['admin', 'super_admin'] },
  { href: '/admin/attendance', label: 'Attendance & Offline', icon: CalendarCheck, roles: ['admin', 'super_admin'] },
  { href: '/admin/import', label: 'Bulk Import', icon: Upload, roles: ['admin', 'super_admin'] },
  { href: '/admin/exports', label: 'Exports (8)', icon: Download, roles: ['admin', 'super_admin'] },
  { href: '/admin/reports', label: 'Reports', icon: BarChart3, roles: ['admin', 'super_admin'] },
  { href: '/admin/sync', label: 'Excel Sync', icon: RefreshCw, roles: ['admin', 'super_admin'] },
  { href: '/admin/volunteers', label: 'Volunteers', icon: UserCog, roles: ['super_admin'] },
  { href: '/admin/audit', label: 'Audit Logs', icon: ScrollText, roles: ['admin', 'super_admin'] },
  { href: '/admin/settings', label: 'Settings', icon: Settings, roles: ['super_admin'] },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [checking, setChecking] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<StaffProfile>('/auth/me')
      .then((p) => setProfile(p))
      .catch(() => setProfile(null))
      .finally(() => setChecking(false));
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setLoggingIn(true);
    setLoginErr(null);
    try {
      const res = await apiRequest<{ profile: StaffProfile }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setProfile(res.profile);
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setProfile(null);
    setMobileMenuOpen(false);
    router.push('/admin');
  };

  if (checking) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-[#6a5256]">Loading admin portal...</div>;
  }

  if (!profile) {
    return (
      <main className="min-h-screen heritage-gradient flex items-center justify-center p-4">
        <form onSubmit={(e) => void handleLogin(e)} className="max-w-sm w-full bg-white rounded-3xl p-7 shadow-2xl space-y-4">
          <div className="text-center">
            <ShieldCheck className="w-10 h-10 mx-auto text-[#6b1426] mb-2" />
            <h1 className="text-xl font-bold text-[#3d0b16]">Admin &amp; Volunteer Login</h1>
            <p className="text-xs text-[#6a5256] mt-1">Amrut Mahotsav 2026 • HttpOnly secure session</p>
          </div>
          {loginErr && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{loginErr}</div>}
          <label className="block">
            <span className="text-xs font-semibold">Email</span>
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm" />
          </label>
          <label className="block">
            <span className="text-xs font-semibold">Password</span>
            <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border border-[#d6c5a9] px-3 py-2.5 text-sm" />
          </label>
          <button type="submit" disabled={loggingIn} className="w-full rounded-xl bg-[#6b1426] text-white py-3 font-bold text-sm hover:bg-[#5e1020] disabled:opacity-60">
            {loggingIn ? 'Signing in...' : 'Sign In'}
          </button>
          <Link href="/" className="block text-center text-xs text-[#6b1426] underline">← Back to public site</Link>
        </form>
      </main>
    );
  }

  const visibleItems = navItems.filter((item) => !item.roles || item.roles.includes(profile.role));

  const renderLinks = (onNavigate?: () => void) => (
    <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition ${
              active ? 'bg-[#e7c268] text-[#3d0b16]' : 'text-[#fff8ed]/90 hover:bg-white/10'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#faf4ea]">
      {/* Mobile Header + Drawer */}
      <header className="md:hidden bg-[#4b0d1b] text-[#fff8ed] px-4 py-3 flex items-center justify-between sticky top-0 z-30 shadow">
        <div>
          <div className="text-sm font-bold leading-tight">Amrut Mahotsav Admin</div>
          <div className="text-[10px] text-[#e7c268]">{profile.fullName} • {profile.role}</div>
        </div>
        <button
          type="button"
          aria-label="Toggle Menu"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-lg hover:bg-white/10"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-40 flex">
          <div className="w-64 bg-[#4b0d1b] text-[#fff8ed] flex flex-col h-full shadow-2xl">
            <div className="p-4 border-b border-white/15 flex items-center justify-between">
              <span className="font-bold text-sm">1952 – 2026</span>
              <button type="button" aria-label="Close Menu" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderLinks(() => setMobileMenuOpen(false))}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="m-3 flex items-center justify-center gap-2 rounded-xl border border-white/25 py-2 text-xs font-semibold hover:bg-white/10"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col bg-[#4b0d1b] text-[#fff8ed] shrink-0">
        <div className="p-5 border-b border-white/15">
          <div className="text-xs font-semibold tracking-wider text-[#e7c268]">1952 – 2026</div>
          <div className="text-lg font-bold leading-snug">Amrut Mahotsav</div>
          <div className="text-[11px] text-[#f6ebd1]/80 mt-0.5">{profile.fullName} • {profile.role}</div>
        </div>
        {renderLinks()}
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="m-3 flex items-center justify-center gap-2 rounded-xl border border-white/25 py-2 text-xs font-semibold hover:bg-white/10"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto">{children}</main>
    </div>
  );
}
