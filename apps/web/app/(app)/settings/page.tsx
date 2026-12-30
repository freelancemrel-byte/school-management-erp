'use client';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth';
import {
  btnPrimary, cardCls, ErrorState, inputCls, labelCls, PageHeader, Skeleton,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';

const FIELDS: { name: string; label: string; type?: string; wide?: boolean; required?: boolean }[] = [
  { name: 'name', label: 'School name', required: true },
  { name: 'code', label: 'School code' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel' },
  { name: 'website', label: 'Website' },
  { name: 'logoUrl', label: 'Logo URL' },
  { name: 'address', label: 'Address', wide: true },
  { name: 'city', label: 'City' },
  { name: 'state', label: 'State' },
  { name: 'country', label: 'Country' },
  { name: 'postalCode', label: 'Postal code' },
  { name: 'currency', label: 'Currency (e.g. INR)' },
  { name: 'timezone', label: 'Timezone (e.g. Asia/Kolkata)' },
  { name: 'principalName', label: 'Principal name' },
  { name: 'registrationNumber', label: 'Registration number' },
];

export default function SettingsPage() {
  const { user } = useAuth();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      let school: Record<string, unknown> | null = null;
      if (user?.schoolId) {
        try { school = await api.getOne('schools', user.schoolId); } catch { school = null; }
      }
      if (!school) {
        const list = await api.list('schools', { pageSize: 1 });
        school = list.data?.[0] ?? null;
      }
      if (school) {
        setSchoolId(String(school.id));
        setValues(Object.fromEntries(FIELDS.map((f) => [f.name, String(school?.[f.name] ?? '')])));
      } else {
        setSchoolId(null);
        setValues(Object.fromEntries(FIELDS.map((f) => [f.name, ''])));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load school settings.');
    } finally {
      setLoading(false);
    }
  }, [user?.schoolId]);

  useEffect(() => { void load(); }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!values.name?.trim()) { setError('School name is required.'); return; }
    const payload: Record<string, unknown> = {};
    for (const f of FIELDS) {
      const v = values[f.name]?.trim();
      if (v) payload[f.name] = v;
    }
    setSaving(true);
    try {
      if (schoolId) await api.update('schools', schoolId, payload);
      else {
        const created = await api.create('schools', payload);
        setSchoolId(String(created.id));
      }
      setNotice('School profile saved. It is used on invoices, report cards, certificates and timetables.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save school settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="School Settings"
        subtitle="Organization profile used across the ERP and on all printables."
      />
      <div className={`${cardCls} max-w-3xl p-5 sm:p-6`}>
        {loading ? (
          <Skeleton rows={8} />
        ) : error && !values.name ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : (
          <form onSubmit={submit}>
            {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>}
            {notice && <div className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-950/50 dark:text-green-300" role="status">{notice}</div>}
            {!schoolId && (
              <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                No school profile found yet — fill this in to create it.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {FIELDS.map((f) => (
                <div key={f.name} className={f.wide ? 'sm:col-span-2' : ''}>
                  <label className={labelCls}>{f.label}{f.required && <span className="text-red-500"> *</span>}</label>
                  <input
                    className={inputCls}
                    type={f.type ?? 'text'}
                    required={f.required}
                    value={values[f.name] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
            <div className="mt-6 flex justify-end">
              <button type="submit" className={btnPrimary} disabled={saving}>
                {saving ? 'Saving…' : schoolId ? 'Save School Profile' : 'Create School Profile'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
