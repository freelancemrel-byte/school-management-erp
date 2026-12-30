'use client';
import { useState } from 'react';
import {
  btnPrimary, btnSecondary, cardCls, EmptyState, formatValue, inputCls, labelCls, PageHeader, Skeleton,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { humanize } from '@/lib/resources';

const REPORT_TYPES = [
  'students', 'attendance', 'fees', 'expenses', 'payroll',
  'transport', 'staff', 'examinations', 'library',
] as const;

type Row = Record<string, unknown>;

function extractRows(payload: unknown): Row[] {
  if (Array.isArray(payload)) return payload.filter((x) => x && typeof x === 'object') as Row[];
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    for (const key of ['data', 'rows', 'records', 'items']) {
      if (Array.isArray(obj[key])) return extractRows(obj[key]);
    }
    return [obj];
  }
  return [];
}

export default function ReportsPage() {
  const [type, setType] = useState<string>('students');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  async function preview() {
    setLoading(true);
    setError('');
    try {
      const payload = await api.get<unknown>(`/reports/${type}?format=json`);
      setRows(extractRows(payload));
    } catch (err) {
      setRows(null);
      setError(err instanceof ApiError ? err.message : 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }

  async function downloadCsv() {
    setDownloading(true);
    setError('');
    try {
      await api.download(`/reports/${type}?format=csv`, `${type}-report.csv`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'CSV download failed.');
    } finally {
      setDownloading(false);
    }
  }

  const columns = rows && rows.length > 0
    ? Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).slice(0, 10)
    : [];

  return (
    <div>
      <PageHeader title="Reports" subtitle="Preview a report or download it as CSV." />
      <div className={`${cardCls} mb-5 flex flex-wrap items-end gap-3 p-5`}>
        <div className="min-w-[220px] flex-1 sm:max-w-xs">
          <label className={labelCls}>Report type</label>
          <select className={inputCls} value={type} onChange={(e) => { setType(e.target.value); setRows(null); }}>
            {REPORT_TYPES.map((tp) => <option key={tp} value={tp}>{humanize(tp)}</option>)}
          </select>
        </div>
        <button className={btnSecondary} onClick={() => void preview()} disabled={loading}>
          {loading ? 'Loading…' : 'Preview'}
        </button>
        <button className={btnPrimary} onClick={() => void downloadCsv()} disabled={downloading}>
          {downloading ? 'Downloading…' : '⬇ Download CSV'}
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>
      )}

      <div className={cardCls}>
        {loading ? (
          <Skeleton rows={8} />
        ) : rows === null ? (
          <EmptyState message="Choose a report type and click Preview, or download the CSV directly." />
        ) : rows.length === 0 ? (
          <EmptyState message={`The ${type} report has no rows yet.`} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50">
                  {columns.map((c) => <th key={c} className="whitespace-nowrap px-4 py-3 font-semibold">{humanize(c)}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 100).map((row, i) => (
                  <tr key={i} className="border-b border-slate-100 dark:border-slate-800">
                    {columns.map((c) => (
                      <td key={c} className="whitespace-nowrap px-4 py-2.5">{formatValue(row[c])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 100 && (
              <p className="p-4 text-sm text-slate-500">Showing first 100 of {rows.length} rows. Download the CSV for the full report.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
