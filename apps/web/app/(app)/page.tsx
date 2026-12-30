'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth';
import { cardCls, EmptyState, ErrorState, formatValue, money, PageHeader, Skeleton } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

type Stats = Record<string, unknown>;

/** Defensive lookup: the stats payload may nest values under several names. */
function pick(stats: Stats, keys: string[]): unknown {
  const queue: unknown[] = [stats];
  while (queue.length) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) continue;
    const obj = cur as Record<string, unknown>;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && typeof obj[k] !== 'object') return obj[k];
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) queue.push(v);
    }
  }
  return undefined;
}

function pickList(stats: Stats, keys: string[]): Record<string, unknown>[] {
  for (const k of keys) {
    const v = stats[k];
    if (Array.isArray(v)) return v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[];
  }
  return [];
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setStats(await api.get<Stats>('/dashboard/stats'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard statistics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const cards = stats
    ? [
        { label: 'Students', icon: '👩‍🎓', href: '/students', value: pick(stats, ['totalStudents', 'students', 'studentCount']) },
        { label: 'Teachers', icon: '👩‍🏫', href: '/teachers', value: pick(stats, ['totalTeachers', 'teachers', 'teacherCount']) },
        { label: 'Staff / Employees', icon: '🧑‍💼', href: '/employees', value: pick(stats, ['totalStaff', 'totalEmployees', 'staff', 'employees', 'employeeCount']) },
        { label: 'Present Today', icon: '✅', href: '/attendance', value: pick(stats, ['presentToday', 'present', 'attendancePresent']) },
        { label: 'Absent Today', icon: '❌', href: '/attendance', value: pick(stats, ['absentToday', 'absent', 'attendanceAbsent']) },
        { label: 'Fee Collection', icon: '💰', href: '/payments', value: pick(stats, ['feeCollection', 'totalCollected', 'collectedFees', 'feesCollected']), isMoney: true },
        { label: 'Outstanding Fees', icon: '🧾', href: '/invoices', value: pick(stats, ['outstanding', 'outstandingFees', 'pendingFees', 'totalOutstanding']), isMoney: true },
        { label: 'Pending Admissions', icon: '📥', href: '/admissions', value: pick(stats, ['pendingAdmissions', 'admissionsPending']) },
      ]
    : [];

  const upcomingExams = stats ? pickList(stats, ['upcomingExams', 'exams']) : [];
  const upcomingEvents = stats ? pickList(stats, ['upcomingEvents', 'events']) : [];
  const recentActivity = stats ? pickList(stats, ['recentActivity', 'activity', 'recentActivities']) : [];
  const alertsRaw = stats ? stats.alerts : undefined;
  const alerts: string[] = Array.isArray(alertsRaw)
    ? alertsRaw.map((a) => (typeof a === 'string' ? a : formatValue((a as Record<string, unknown>)?.message ?? a)))
    : [];

  return (
    <div>
      <PageHeader
        title={`Welcome${user?.firstName ? `, ${user.firstName}` : ''}`}
        subtitle="Live overview of your school"
      />

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={cardCls}><Skeleton rows={3} /></div>
          ))}
        </div>
      ) : error ? (
        <div className={cardCls}>
          <ErrorState message={error} onRetry={() => void load()} />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((c) => (
              <Link key={c.label} href={c.href} className={`${cardCls} p-5 transition hover:shadow-md`}>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{c.label}</p>
                  <span className="text-2xl" aria-hidden>{c.icon}</span>
                </div>
                <p className="mt-2 text-3xl font-bold">
                  {c.value === undefined ? '—' : c.isMoney ? money(c.value) : formatValue(c.value)}
                </p>
              </Link>
            ))}
          </div>

          {alerts.length > 0 && (
            <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-950/40">
              <h2 className="font-semibold text-amber-900 dark:text-amber-200">⚠️ Alerts</h2>
              <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-800 dark:text-amber-300">
                {alerts.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </div>
          )}

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            {[
              { title: 'Upcoming Examinations', items: upcomingExams, empty: 'No upcoming examinations.' },
              { title: 'Upcoming Events', items: upcomingEvents, empty: 'No upcoming events.' },
              { title: 'Recent Activity', items: recentActivity, empty: 'No recent activity recorded.' },
            ].map((section) => (
              <section key={section.title} className={`${cardCls} p-5`}>
                <h2 className="mb-3 font-semibold">{section.title}</h2>
                {section.items.length === 0 ? (
                  <EmptyState message={section.empty} />
                ) : (
                  <ul className="space-y-3 text-sm">
                    {section.items.slice(0, 6).map((item, i) => (
                      <li key={i} className="border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800">
                        <p className="font-medium">
                          {formatValue(item.title ?? item.name ?? item.action ?? item.message ?? item.description)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatValue(item.startDate ?? item.date ?? item.createdAt ?? item.entity ?? '')}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            {[
              ['Mark Attendance', '/attendance-mark'],
              ['New Admission', '/admissions'],
              ['Generate Invoice', '/operations'],
              ['Marks Entry', '/marks-entry'],
              ['Reports', '/reports'],
              ['School Settings', '/settings'],
            ].map(([label, href]) => (
              <Link
                key={href + label}
                href={href}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
              >
                {label}
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
