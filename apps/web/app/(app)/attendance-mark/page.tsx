'use client';
import { useCallback, useEffect, useState } from 'react';
import { RelationSelect } from '@/components/RelationSelect';
import {
  btnPrimary, btnSecondary, cardCls, EmptyState, ErrorState, inputCls, labelCls, PageHeader, Skeleton,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { recordLabel } from '@/lib/resources';

type Row = Record<string, unknown>;
const STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'HALF_DAY'];

export default function AttendanceMarkPage() {
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [students, setStudents] = useState<Row[]>([]);
  const [marks, setMarks] = useState<Record<string, { status: string; remarks: string }>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [summary, setSummary] = useState('');

  const loadStudents = useCallback(async () => {
    if (!classId) { setStudents([]); return; }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      // Prefer enrollments for the class; fall back to students filtered by class.
      let list: Row[] = [];
      try {
        const enr = await api.list('enrollments', {
          classId, sectionId: sectionId || undefined, pageSize: 100,
        });
        list = (enr.data ?? [])
          .map((e) => {
            const student = e.student as Row | undefined;
            return student && typeof student === 'object'
              ? student
              : { id: e.studentId, firstName: 'Student', lastName: String(e.studentId ?? '').slice(0, 8) };
          })
          .filter((s) => s.id);
      } catch { /* fall through to students query */ }
      if (list.length === 0) {
        const res = await api.list('students', {
          classId, sectionId: sectionId || undefined, pageSize: 100, sortBy: 'firstName', sortDir: 'asc',
        });
        list = res.data ?? [];
      }
      setStudents(list);
      setMarks(Object.fromEntries(list.map((s) => [String(s.id), { status: 'PRESENT', remarks: '' }])));
      try {
        const sum = await api.get<Record<string, unknown>>(`/attendance/summary?date=${date}`);
        setSummary(
          `Summary for ${date}: present ${String(sum.present ?? sum.presentCount ?? '—')}, absent ${String(sum.absent ?? sum.absentCount ?? '—')}, late ${String(sum.late ?? sum.lateCount ?? '—')}`,
        );
      } catch { setSummary(''); }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [classId, sectionId, date]);

  useEffect(() => { void loadStudents(); }, [loadStudents]);

  async function save() {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.post('/attendance/bulk', {
        date,
        classId,
        sectionId: sectionId || undefined,
        records: students.map((s) => ({
          studentId: String(s.id),
          status: marks[String(s.id)]?.status ?? 'PRESENT',
          remarks: marks[String(s.id)]?.remarks || undefined,
        })),
      });
      setNotice(`Attendance saved for ${students.length} student(s) on ${date}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save attendance.');
    } finally {
      setSaving(false);
    }
  }

  const counts = STATUSES.map((st) => ({
    st, n: Object.values(marks).filter((m) => m.status === st).length,
  })).filter((c) => c.n > 0);

  return (
    <div>
      <PageHeader title="Mark Attendance" subtitle="Select a class and date, mark each student, then save in bulk." />
      <div className={`${cardCls} mb-5 grid gap-4 p-5 sm:grid-cols-3`}>
        <div>
          <label className={labelCls}>Class *</label>
          <RelationSelect resource="classes" value={classId} onChange={setClassId} required placeholder="Select class" />
        </div>
        <div>
          <label className={labelCls}>Section</label>
          <RelationSelect resource="sections" value={sectionId} onChange={setSectionId} placeholder="All sections" />
        </div>
        <div>
          <label className={labelCls}>Date *</label>
          <input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {summary && <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">{summary}</p>}
      {notice && <div className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-950/50 dark:text-green-300" role="status">{notice}</div>}
      {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>}

      <div className={cardCls}>
        {!classId ? (
          <EmptyState message="Select a class above to load its students." />
        ) : loading ? (
          <Skeleton rows={8} />
        ) : students.length === 0 ? (
          <EmptyState message="No students found for this class/section. Add enrollments or students first." />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-4 dark:border-slate-800">
              <span className="mr-2 text-sm font-medium">{students.length} student(s)</span>
              {STATUSES.map((st) => (
                <button
                  key={st}
                  className={btnSecondary}
                  onClick={() => setMarks(Object.fromEntries(students.map((s) => [String(s.id), { status: st, remarks: marks[String(s.id)]?.remarks ?? '' }])))}
                >
                  Mark all {st.replace('_', ' ').toLowerCase()}
                </button>
              ))}
              <span className="ml-auto text-sm text-slate-500">
                {counts.map((c) => `${c.st.replace('_', ' ')}: ${c.n}`).join(' · ')}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50">
                    <th className="px-4 py-3 font-semibold">Student</th>
                    <th className="px-4 py-3 font-semibold">Admission No.</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => {
                    const id = String(s.id);
                    return (
                      <tr key={id} className="border-b border-slate-100 dark:border-slate-800">
                        <td className="px-4 py-2.5 font-medium">{recordLabel(s)}</td>
                        <td className="px-4 py-2.5">{String(s.admissionNumber ?? s.rollNumber ?? '—')}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {STATUSES.map((st) => (
                              <button
                                key={st}
                                onClick={() => setMarks((m) => ({ ...m, [id]: { status: st, remarks: m[id]?.remarks ?? '' } }))}
                                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                                  marks[id]?.status === st
                                    ? st === 'ABSENT' ? 'bg-red-600 text-white' : st === 'PRESENT' ? 'bg-green-600 text-white' : 'bg-amber-500 text-white'
                                    : 'border border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {st.replace('_', ' ')}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <input
                            className={`${inputCls} max-w-[200px] py-1.5`}
                            placeholder="Remarks"
                            value={marks[id]?.remarks ?? ''}
                            onChange={(e) => setMarks((m) => ({ ...m, [id]: { status: m[id]?.status ?? 'PRESENT', remarks: e.target.value } }))}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end border-t border-slate-200 p-4 dark:border-slate-800">
              <button className={btnPrimary} onClick={() => void save()} disabled={saving}>
                {saving ? 'Saving…' : 'Save Attendance'}
              </button>
            </div>
          </>
        )}
      </div>
      {error && students.length === 0 && classId && !loading && (
        <div className="mt-4"><ErrorState message={error} onRetry={() => void loadStudents()} /></div>
      )}
    </div>
  );
}
