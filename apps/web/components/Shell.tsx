'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { NAV_GROUP_ORDER, RESOURCE_LIST } from '@/lib/resources';
import { canRead, useAuth } from './auth';
import { Skeleton } from './ui';

const EXTRA_LINKS: { label: string; href: string; group: string; permission: string }[] = [
  { label: 'Mark Attendance', href: '/attendance-mark', group: 'Attendance', permission: 'attendance' },
  { label: 'Marks Entry', href: '/marks-entry', group: 'Examinations', permission: 'marks' },
  { label: 'Operations (Generate / Issue)', href: '/operations', group: 'Fees & Finance', permission: 'fees' },
  { label: 'Reports', href: '/reports', group: 'Administration', permission: 'reports' },
  { label: 'School Settings', href: '/settings', group: 'Administration', permission: 'schools' },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [schoolName, setSchoolName] = useState('School ERP');
  const [menuOpen, setMenuOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = typeof window !== 'undefined' && window.localStorage.getItem('school_erp_theme') === 'dark';
    setDark(saved);
    document.documentElement.classList.toggle('dark', saved);
  }, []);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname || '/')}`);
    else if (!loading && user?.mustChangePassword) router.replace('/change-password');
  }, [loading, user, router, pathname]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        if (user.schoolId) {
          const s = await api.getOne('schools', user.schoolId);
          if (!cancelled && typeof s.name === 'string') { setSchoolName(s.name); return; }
        }
        const list = await api.list('schools', { pageSize: 1 });
        const first = list.data?.[0];
        if (!cancelled && first && typeof first.name === 'string') setSchoolName(first.name);
      } catch { /* keep default name */ }
    })();
    return () => { cancelled = true; };
  }, [user]);

  const groups = useMemo(() => {
    return NAV_GROUP_ORDER.map((group) => ({
      group,
      links: [
        ...RESOURCE_LIST.filter((r) => r.group === group && canRead(user, r.permission))
          .map((r) => ({ label: r.title, href: `/${r.resource}` })),
        ...EXTRA_LINKS.filter((l) => l.group === group && canRead(user, l.permission))
          .map((l) => ({ label: l.label, href: l.href })),
      ],
    })).filter((g) => g.links.length > 0);
  }, [user]);

  if (loading || !user) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <p className="mb-2 text-sm text-slate-500">Loading your workspace…</p>
        <Skeleton rows={8} />
      </div>
    );
  }

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try { window.localStorage.setItem('school_erp_theme', next ? 'dark' : 'light'); } catch { /* ignore */ }
  };

  const nav = (
    <nav className="space-y-4 px-3 pb-6" aria-label="Main navigation">
      <Link
        href="/"
        onClick={() => setMenuOpen(false)}
        className={`block rounded-lg px-3 py-2 text-sm font-semibold ${pathname === '/' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
      >
        🏠 Dashboard
      </Link>
      {groups.map(({ group, links }) => (
        <div key={group}>
          <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{group}</p>
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              className={`block rounded-lg px-3 py-1.5 text-sm ${pathname === l.href ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
            >
              {l.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );

  const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;

  return (
    <div className="flex min-h-screen">
      {/* Sidebar (desktop) */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        <div className="px-5 py-4">
          <p className="text-lg font-bold leading-tight">🎓 {schoolName}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Enterprise School ERP</p>
        </div>
        {nav}
      </aside>

      {/* Sidebar (mobile drawer) */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 overflow-y-auto bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between px-5 py-4">
              <p className="font-bold">🎓 {schoolName}</p>
              <button onClick={() => setMenuOpen(false)} aria-label="Close menu" className="px-2 text-slate-500">✕</button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-6">
          <button className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">☰</button>
          <p className="min-w-0 flex-1 truncate font-semibold lg:hidden">{schoolName}</p>
          <p className="hidden flex-1 text-sm text-slate-500 dark:text-slate-400 lg:block">{schoolName}</p>
          <button onClick={toggleDark} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm dark:border-slate-700" aria-label="Toggle dark mode">
            {dark ? '☀️ Light' : '🌙 Dark'}
          </button>
          <div className="text-right">
            <p className="text-sm font-medium leading-tight">{displayName}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{String(user.role).replace(/_/g, ' ')}</p>
          </div>
          <button
            onClick={async () => { await logout(); router.replace('/login'); }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Logout
          </button>
        </header>
        <main className="mx-auto max-w-[1400px] p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
