'use client';
import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { FieldDef, humanize, recordLabel, ResourceConfig, RowAction } from '@/lib/resources';
import { RelationSelect, useRelationOptions } from './RelationSelect';
import {
  Badge, btnPrimary, btnSecondary, btnSmall, cardCls, ConfirmDialog, EmptyState,
  ErrorState, formatValue, inputCls, labelCls, Modal, PageHeader, Skeleton,
} from './ui';

type Row = Record<string, unknown>;
const PAGE_SIZE = 20;
const STATUS_KEYS = new Set(['status', 'type', 'audience', 'method', 'gender', 'role', 'frequency']);

function CellValue({ config, column, row, relationMaps }: {
  config: ResourceConfig; column: string; row: Row;
  relationMaps: Record<string, Record<string, string>>;
}) {
  const value = row[column];
  // Nested relation object, e.g. row.class = {name}
  const nestedKey = column.replace(/Id$/, '');
  const nested = row[nestedKey];
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    return <span>{recordLabel(nested as Row)}</span>;
  }
  const field = config.fields.find((f) => f.name === column);
  if (field?.relation && typeof value === 'string' && relationMaps[field.relation]?.[value]) {
    return <span>{relationMaps[field.relation][value]}</span>;
  }
  if (typeof value === 'string' && STATUS_KEYS.has(column) && /^[A-Z_]+$/.test(value)) {
    return <Badge value={value} />;
  }
  if (typeof value === 'string' && column.endsWith('Id') && value.length > 12) {
    return <span title={value}>{value.slice(0, 8)}…</span>;
  }
  return <span>{formatValue(value)}</span>;
}

function RelationMapLoader({ resource, onLoad }: {
  resource: string; onLoad: (resource: string, map: Record<string, string>) => void;
}) {
  const { options } = useRelationOptions(resource);
  useEffect(() => {
    if (options.length) {
      const map: Record<string, string> = {};
      for (const o of options) map[String(o.id)] = recordLabel(o);
      onLoad(resource, map);
    }
  }, [options, resource, onLoad]);
  return null;
}

function ResourceForm({ config, initial, onClose, onSaved }: {
  config: ResourceConfig;
  initial: Row | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const v: Record<string, string | boolean> = {};
    for (const f of config.fields) {
      const raw = initial?.[f.name];
      if (f.type === 'checkbox') v[f.name] = raw === true;
      else if (raw === null || raw === undefined) v[f.name] = '';
      else if (f.type === 'date' && typeof raw === 'string') v[f.name] = raw.slice(0, 10);
      else v[f.name] = String(raw);
    }
    return v;
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (name: string, value: string | boolean) =>
    setValues((prev) => ({ ...prev, [name]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const payload: Row = {};
    for (const f of config.fields) {
      const v = values[f.name];
      if (f.type === 'checkbox') { payload[f.name] = v === true; continue; }
      const s = typeof v === 'string' ? v.trim() : '';
      if (f.required && !s) { setError(`${f.label} is required.`); return; }
      if (!s) continue;
      if (f.type === 'number') {
        const n = Number(s);
        if (!Number.isFinite(n)) { setError(`${f.label} must be a number.`); return; }
        payload[f.name] = n;
      } else if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
        setError(`${f.label} must be a valid email address.`); return;
      } else {
        payload[f.name] = s;
      }
    }
    // Payments are idempotent on the API: generate a key when not supplied.
    if (config.resource === 'payments' && !payload.idempotencyKey) {
      payload.idempotencyKey =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    setBusy(true);
    try {
      if (initial?.id) await api.update(config.resource, String(initial.id), payload);
      else await api.create(config.resource, payload);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const renderField = (f: FieldDef) => {
    const v = values[f.name];
    if (f.relation) {
      return (
        <RelationSelect
          resource={f.relation}
          value={typeof v === 'string' ? v : ''}
          onChange={(val) => set(f.name, val)}
          required={f.required}
          placeholder={`Select ${f.label.toLowerCase()}`}
        />
      );
    }
    switch (f.type) {
      case 'textarea':
        return <textarea className={inputCls} rows={3} value={String(v ?? '')} onChange={(e) => set(f.name, e.target.value)} />;
      case 'checkbox':
        return (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v === true} onChange={(e) => set(f.name, e.target.checked)} className="h-4 w-4" />
            {f.label}
          </label>
        );
      case 'select':
        return (
          <select className={inputCls} value={String(v ?? '')} required={f.required} onChange={(e) => set(f.name, e.target.value)}>
            <option value="">— Select —</option>
            {(f.options ?? []).map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
          </select>
        );
      default:
        return (
          <input
            className={inputCls}
            type={f.type === 'number' ? 'number' : f.type}
            step={f.type === 'number' ? 'any' : undefined}
            value={String(v ?? '')}
            required={f.required}
            placeholder={f.placeholder}
            onChange={(e) => set(f.name, e.target.value)}
          />
        );
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      {error && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {config.fields.map((f) => (
          <div key={f.name} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
            {f.type !== 'checkbox' && (
              <label className={labelCls}>{f.label}{f.required && <span className="text-red-500"> *</span>}</label>
            )}
            {renderField(f)}
          </div>
        ))}
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnSecondary} disabled={busy}>Cancel</button>
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? 'Saving…' : initial ? `Save ${config.singular}` : `Create ${config.singular}`}
        </button>
      </div>
    </form>
  );
}

export function ResourceScreen({ config }: { config: ResourceConfig }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [formRow, setFormRow] = useState<Row | null | 'new'>(null);
  const [viewRow, setViewRow] = useState<Row | null>(null);
  const [deleteRow, setDeleteRow] = useState<Row | null>(null);
  const [pendingAction, setPendingAction] = useState<{ action: RowAction; row: Row } | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [relationMaps, setRelationMaps] = useState<Record<string, Record<string, string>>>({});

  const relationResources = useMemo(
    () => Array.from(new Set(
      config.columns
        .map((c) => config.fields.find((f) => f.name === c)?.relation)
        .filter((r): r is string => Boolean(r)),
    )),
    [config],
  );

  const onRelationLoad = useCallback((resource: string, map: Record<string, string>) => {
    setRelationMaps((prev) => (prev[resource] ? prev : { ...prev, [resource]: map }));
  }, []);

  useEffect(() => {
    const id = setTimeout(() => { setDebouncedSearch(search.trim()); setPage(1); }, 400);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.list(config.resource, {
        search: debouncedSearch || undefined, page, pageSize: PAGE_SIZE, sortBy, sortDir,
      });
      setRows(res.data ?? []);
      setTotal(res.total ?? res.data?.length ?? 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load data.');
    } finally {
      setLoading(false);
    }
  }, [config.resource, debouncedSearch, page, sortBy, sortDir]);

  useEffect(() => { void load(); }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function toggleSort(column: string) {
    if (sortBy === column) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(column); setSortDir('asc'); }
    setPage(1);
  }

  async function doDelete() {
    if (!deleteRow) return;
    setBusy(true);
    try {
      await api.remove(config.resource, String(deleteRow.id));
      setNotice(`${config.singular} deleted.`);
      setDeleteRow(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Delete failed.');
      setDeleteRow(null);
    } finally { setBusy(false); }
  }

  async function doAction() {
    if (!pendingAction) return;
    const { action, row } = pendingAction;
    setBusy(true);
    try {
      const body: Row = {};
      if (action.promptField) body[action.promptField] = promptValue;
      // Refund needs an amount: default to the payment amount.
      if (config.resource === 'payments' && action.label === 'Refund') {
        body.amount = typeof row.amount === 'number' ? row.amount : Number(row.amount) || 0;
      }
      await api.post(action.path(String(row.id)), body);
      setNotice(`${action.label} completed for ${recordLabel(row)}.`);
      setPendingAction(null);
      setPromptValue('');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${action.label} failed.`);
      setPendingAction(null);
    } finally { setBusy(false); }
  }

  return (
    <div>
      {relationResources.map((r) => (
        <RelationMapLoader key={r} resource={r} onLoad={onRelationLoad} />
      ))}
      <PageHeader title={config.title} subtitle={`${total} record(s)`}>
        {(config.topLinks ?? []).map((l) => (
          <Link key={l.href + l.label} href={l.href} className={btnSecondary}>{l.label}</Link>
        ))}
        {!config.readOnly && (
          <button onClick={() => setFormRow('new')} className={btnPrimary}>+ New {config.singular}</button>
        )}
      </PageHeader>

      {notice && (
        <div className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-950/50 dark:text-green-300" role="status">
          {notice} <button className="ml-2 underline" onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}
      {error && !loading && rows.length > 0 && (
        <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>
      )}

      <div className={cardCls}>
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <input
            className={`${inputCls} max-w-md`}
            type="search"
            placeholder={config.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={`Search ${config.title}`}
          />
        </div>

        {loading ? (
          <Skeleton rows={8} />
        ) : error && rows.length === 0 ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : rows.length === 0 ? (
          <EmptyState message={debouncedSearch ? `No ${config.title.toLowerCase()} match “${debouncedSearch}”.` : `No ${config.title.toLowerCase()} yet. Create the first one.`} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50">
                  {config.columns.map((c) => (
                    <th key={c} className="whitespace-nowrap px-4 py-3 font-semibold">
                      <button onClick={() => toggleSort(c)} className="hover:text-indigo-600" title="Sort">
                        {humanize(c)}{sortBy === c ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                      </button>
                    </th>
                  ))}
                  <th className="whitespace-nowrap px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={String(row.id)} className="border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40">
                    {config.columns.map((c) => (
                      <td key={c} className="whitespace-nowrap px-4 py-3">
                        <CellValue config={config} column={c} row={row} relationMaps={relationMaps} />
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button className={btnSmall} onClick={() => setViewRow(row)}>View</button>
                        {!config.readOnly && (
                          <>
                            <button className={btnSmall} onClick={() => setFormRow(row)}>Edit</button>
                            <button className={`${btnSmall} text-red-600 dark:text-red-400`} onClick={() => setDeleteRow(row)}>Delete</button>
                          </>
                        )}
                        {(config.actions ?? []).map((a) => (
                          <button
                            key={a.label}
                            className={`${btnSmall} ${a.danger ? 'text-red-600 dark:text-red-400' : 'text-indigo-600 dark:text-indigo-400'}`}
                            onClick={() => { setPendingAction({ action: a, row }); setPromptValue(''); }}
                          >
                            {a.label}
                          </button>
                        ))}
                        {config.printPath && (
                          <Link className={btnSmall} href={config.printPath(String(row.id))} target="_blank" rel="noopener noreferrer">Print</Link>
                        )}
                        {config.resource === 'students' && (
                          <Link className={btnSmall} href={`/print/report-card/${encodeURIComponent(String(row.id))}`} target="_blank" rel="noopener noreferrer">Report Card</Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800">
          <p className="text-slate-500 dark:text-slate-400">Page {page} of {totalPages} · {total} total</p>
          <div className="flex gap-2">
            <button className={btnSecondary} disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>← Previous</button>
            <button className={btnSecondary} disabled={page >= totalPages || loading} onClick={() => setPage((p) => p + 1)}>Next →</button>
          </div>
        </div>
      </div>

      {formRow !== null && (
        <Modal
          title={formRow === 'new' ? `New ${config.singular}` : `Edit ${config.singular}`}
          onClose={() => setFormRow(null)}
          wide
        >
          <ResourceForm
            config={config}
            initial={formRow === 'new' ? null : formRow}
            onClose={() => setFormRow(null)}
            onSaved={() => { setNotice(`${config.singular} saved.`); void load(); }}
          />
        </Modal>
      )}

      {viewRow && (
        <Modal title={`${config.singular}: ${recordLabel(viewRow)}`} onClose={() => setViewRow(null)} wide>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {Object.entries(viewRow)
              .filter(([k]) => k !== 'password' && k !== 'passwordHash')
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{humanize(k)}</dt>
                  <dd className="mt-0.5 break-words text-sm">{formatValue(v)}</dd>
                </div>
              ))}
          </dl>
          <div className="mt-6 flex justify-end">
            <button className={btnSecondary} onClick={() => setViewRow(null)}>Close</button>
          </div>
        </Modal>
      )}

      {deleteRow && (
        <ConfirmDialog
          title={`Delete ${config.singular}`}
          message={`Delete “${recordLabel(deleteRow)}”? This cannot be undone from here.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onConfirm={() => void doDelete()}
          onCancel={() => setDeleteRow(null)}
        />
      )}

      {pendingAction && !pendingAction.action.promptField && (
        <ConfirmDialog
          title={pendingAction.action.label}
          message={pendingAction.action.confirm ?? `${pendingAction.action.label} “${recordLabel(pendingAction.row)}”?`}
          confirmLabel={pendingAction.action.label}
          danger={pendingAction.action.danger}
          busy={busy}
          onConfirm={() => void doAction()}
          onCancel={() => setPendingAction(null)}
        />
      )}

      {pendingAction && pendingAction.action.promptField && (
        <Modal title={pendingAction.action.label} onClose={() => setPendingAction(null)}>
          <label className={labelCls}>{pendingAction.action.promptLabel ?? 'Details'}</label>
          <textarea className={inputCls} rows={3} value={promptValue} onChange={(e) => setPromptValue(e.target.value)} />
          <div className="mt-5 flex justify-end gap-2">
            <button className={btnSecondary} onClick={() => setPendingAction(null)} disabled={busy}>Cancel</button>
            <button
              className={pendingAction.action.danger ? 'inline-flex items-center rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50' : btnPrimary}
              onClick={() => void doAction()}
              disabled={busy}
            >
              {busy ? 'Working…' : pendingAction.action.label}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
