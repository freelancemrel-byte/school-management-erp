'use client';
import Link from 'next/link';
import { ReactNode, useEffect, useState } from 'react';
import { btnPrimary, btnSecondary, ErrorState, Skeleton } from './ui';
import { api, ApiError } from '@/lib/api';
import { safeImageUrl } from '@/lib/safe-url';

export type Row = Record<string, unknown>;

export function usePrintData<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [school, setSchool] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const [result, schools] = await Promise.all([
          loader(),
          api.list('schools', { pageSize: 1 }).catch(() => null),
        ]);
        if (cancelled) return;
        setData(result);
        setSchool(schools?.data?.[0] ?? null);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Failed to load print data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, reloadKey]);

  return { data, school, loading, error, retry: () => setReloadKey((k) => k + 1) };
}

export function PrintShell({ title, school, loading, error, onRetry, children }: {
  title: string;
  school: Row | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  const schoolName = typeof school?.name === 'string' ? school.name : 'Greenwood International School';
  const addressLine = [school?.address, school?.city, school?.state, school?.postalCode]
    .filter((v) => typeof v === 'string' && v)
    .join(', ');
  const contactLine = [school?.email, school?.phone, school?.website]
    .filter((v) => typeof v === 'string' && v)
    .join(' · ');

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <div className="no-print mb-4 flex items-center justify-between gap-2">
        <Link href="/" className={btnSecondary}>← Back to ERP</Link>
        <button onClick={() => window.print()} className={btnPrimary}>🖨 Print</button>
      </div>
      <div className="print-area rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm sm:p-10">
        <header className="border-b-2 border-indigo-600 pb-4 text-center">
          {safeImageUrl(school?.logoUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={safeImageUrl(school?.logoUrl) as string} alt="" referrerPolicy="no-referrer" className="mx-auto mb-2 h-16 object-contain" />
          )}
          <h1 className="text-2xl font-bold">{schoolName}</h1>
          {addressLine && <p className="mt-1 text-sm text-slate-600">{addressLine}</p>}
          {contactLine && <p className="text-sm text-slate-600">{contactLine}</p>}
          <h2 className="mt-3 text-lg font-semibold uppercase tracking-wide text-indigo-700">{title}</h2>
        </header>
        {loading ? (
          <Skeleton rows={8} />
        ) : error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : (
          <div className="pt-5">{children}</div>
        )}
        <footer className="mt-10 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
          {schoolName} · Generated on {new Date().toLocaleDateString('en-IN', { dateStyle: 'medium' })}
        </footer>
      </div>
    </main>
  );
}

export function personName(row: Row | null | undefined): string {
  if (!row) return '—';
  const full = [row.firstName, row.lastName].filter((v) => typeof v === 'string' && v).join(' ');
  return full || (typeof row.name === 'string' ? row.name : '—');
}
