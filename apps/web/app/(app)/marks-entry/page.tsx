'use client';
import { useCallback, useEffect, useState } from 'react';
import { RelationSelect } from '@/components/RelationSelect';
import {
  btnPrimary, btnSecondary, cardCls, EmptyState, inputCls, labelCls, PageHeader, Skeleton,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { recordLabel } from '@/lib/resources';

type Row = Record<string, unknown>;

export default function MarksEntryPage() {
  const [examinationId, setExaminationId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [classId, setClassId] = useState('');
  const [students, setStudents] = useState<Row[]>([]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStudents = useCallback(async () => {
    if (!classId) { setStudents([]); return; }
    setLoading(true);
    setError('');
    try {
      let list: Row[] = [];
      try {
        const enr = await api.list('enrollments', { classId, pageSize: 100 });
        list = (enr.data ?? [])
          .map((e) => (e.student && typeof e.student === 'object'
            ? (e.student as Row)
            : { id: e.studentId, firstName: 'Student', lastName: String(e.studentId ?? '').slice(0, 8) }))
          .filter((s) => s.id);
      } catch { /* fall back below */ }
      if (list.length === 0) {
        const res = await api.list('students', { classId, pageSize: 100, sortBy: 'firstName', sortDir: 'asc' });
        list = res.data ?? [];
      }
      setStudents(list);
      setMarks({});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => { void loadStudents(); }, [loadStudents]);

  async function saveMarks() {
    if (!examinationId || !subjectId) { setError('Select an examination and a subject first.'); return; }
    const records = students
      .filter((s) => marks[String(s.id)] !== undefined && marks[String(s.id)] !== '')
      .map((s) => ({
        studentId: String(s.id),
        subjectId,
        marksObtained: Number(marks[String(s.id)]),
      }));
    if (records.length === 0) { setError('Enter marks for at least one student.'); return; }
    if (records.some((r) => !Number.isFinite(r.marksObtained) || r.marksObtained < 0)) {
      setError('Marks must be non-negative numbers.'); return;
    }
    setBusy('save');
    setError('');
    setNotice('');
    try {
      await api.post(`/examinations/${examinationId}/marks/bulk`, { records });
      setNotice(`Marks saved for ${records.length} student(s).`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save marks.');
    } finally { setBusy(''); }
  }

  async function computeResults() {
    if (!examinationId) { setError('Select an examination first.'); return; }
    setBusy('compute');
    setError('');
    setNotice('');
    try {
      await api.post(`/examinations/${examinationId}/compute-results`, {});
      setNotice('Results computed. View them under Examinations → Results, or print a report card from Students.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to compute results.');
    } finally { setBusy(''); }
  }

  return (
    <div>
      <PageHeader title="Marks Entry" subtitle="Enter marks in bulk for an examination and subject, then compute results." />
      <div className={`${cardCls} mb-5 grid gap-4 p-5 sm:grid-cols-3`}>
        <div>
          <label className={labelCls}>Examination *</label>
          <RelationSelect resource="examinations" value={examinationId} onChange={setExaminationId} required placeholder="Select examination" />
        </div>
        <div>
          <label className={labelCls}>Subject *</label>
          <RelationSelect resource="subjects" value={subjectId} onChange={setSubjectId} required placeholder="Select subject" />
        </div>
        <div>
          <label className={labelCls}>Class *</label>
          <RelationSelect resource="classes" value={classId} onChange={setClassId} required placeholder="Select class" />
        </div>
      </div>

      {notice && <div className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800 dark:bg-green-950/50 dark:text-green-300" role="status">{notice}</div>}
      {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>}

      <div className={cardCls}>
        {!classId ? (
          <EmptyState message="Select a class above to load its students." />
        ) : loading ? (
          <Skeleton rows={8} />
        ) : students.length === 0 ? (
          <EmptyState message="No students found for this class." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50">
                    <th className="px-4 py-3 font-semibold">Student</th>
                    <th className="px-4 py-3 font-semibold">Admission No.</th>
                    <th className="px-4 py-3 font-semibold">Marks Obtained</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={String(s.id)} className="border-b border-slate-100 dark:border-slate-800">
                      <td className="px-4 py-2.5 font-medium">{recordLabel(s)}</td>
                      <td className="px-4 py-2.5">{String(s.admissionNumber ?? s.rollNumber ?? '—')}</td>
                      <td className="px-4 py-2.5">
                        <input
                          className={`${inputCls} max-w-[160px] py-1.5`}
                          type="number" min="0" step="any" placeholder="e.g. 85"
                          value={marks[String(s.id)] ?? ''}
                          onChange={(e) => setMarks((m) => ({ ...m, [String(s.id)]: e.target.value }))}
                          aria-label={`Marks for ${recordLabel(s)}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 p-4 dark:border-slate-800">
              <button className={btnSecondary} onClick={() => void computeResults()} disabled={busy !== ''}>
                {busy === 'compute' ? 'Computing…' : 'Compute Results'}
              </button>
              <button className={btnPrimary} onClick={() => void saveMarks()} disabled={busy !== ''}>
                {busy === 'save' ? 'Saving…' : 'Save Marks'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
