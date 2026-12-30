'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { recordLabel } from '@/lib/resources';
import { inputCls } from './ui';

type Row = Record<string, unknown>;

/** Loads options for a relation resource from the API (name/title shown, id submitted). */
export function useRelationOptions(resource: string | undefined) {
  const [options, setOptions] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!resource) return;
    let cancelled = false;
    setLoading(true);
    api.list(resource, { pageSize: 100, sortBy: 'createdAt', sortDir: 'asc' })
      .then((res) => { if (!cancelled) setOptions(res.data ?? []); })
      .catch(() => { if (!cancelled) setOptions([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [resource]);
  return { options, loading };
}

export function RelationSelect({ resource, value, onChange, required, placeholder }: {
  resource: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  placeholder?: string;
}) {
  const { options, loading } = useRelationOptions(resource);
  return (
    <select
      className={inputCls}
      value={value}
      required={required}
      onChange={(e) => onChange(e.target.value)}
      aria-label={placeholder ?? `Select ${resource}`}
    >
      <option value="">{loading ? 'Loading…' : placeholder ?? '— Select —'}</option>
      {options.map((o) => (
        <option key={String(o.id)} value={String(o.id)}>{recordLabel(o)}</option>
      ))}
      {value && !options.some((o) => String(o.id) === value) && (
        <option value={value}>{value.slice(0, 8)}…</option>
      )}
    </select>
  );
}
