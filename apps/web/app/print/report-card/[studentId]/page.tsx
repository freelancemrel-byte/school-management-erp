'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { personName, PrintShell, Row, usePrintData } from '@/components/PrintShell';
import { formatValue } from '@/components/ui';
import { api } from '@/lib/api';

function subjectRows(payload: Row): Row[] {
  for (const key of ['subjects', 'marks', 'subjectMarks', 'results', 'data']) {
    if (Array.isArray(payload[key])) return payload[key] as Row[];
  }
  return [];
}

function ReportCardInner() {
  const { studentId } = useParams<{ studentId: string }>();
  const search = useSearchParams();
  const examinationId = search.get('examinationId') ?? '';

  const { data, school, loading, error, retry } = usePrintData(async () => {
    const query = examinationId ? `?examinationId=${encodeURIComponent(examinationId)}` : '';
    const card = await api.get<Row>(`/students/${encodeURIComponent(studentId)}/report-card${query}`);
    let student: Row | null = (card.student as Row) ?? null;
    if (!student) {
      try { student = await api.getOne('students', studentId); } catch { student = null; }
    }
    return { card, student };
  }, [studentId, examinationId]);

  const card = data?.card ?? {};
  const rows = subjectRows(card);
  const result = (card.result as Row) ?? card;

  return (
    <PrintShell title="Report Card" school={school} loading={loading} error={error} onRetry={retry}>
      {data && (
        <>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p><span className="text-slate-500">Student:</span> <strong>{personName(data.student)}</strong></p>
            <p><span className="text-slate-500">Admission No.:</span> {formatValue(data.student?.admissionNumber)}</p>
            <p><span className="text-slate-500">Examination:</span>{' '}
              {formatValue((card.examination as Row)?.name ?? card.examinationName ?? examinationId ?? 'Latest')}</p>
            <p><span className="text-slate-500">Class:</span>{' '}
              {formatValue((data.student?.class as Row)?.name ?? data.student?.classId)}</p>
          </div>

          <table className="mt-6 w-full text-left text-sm">
            <thead>
              <tr className="border-b-2 border-slate-300">
                <th className="py-2 pr-2">Subject</th>
                <th className="py-2 pr-2 text-right">Marks Obtained</th>
                <th className="py-2 pr-2 text-right">Max Marks</th>
                <th className="py-2 text-right">Grade</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={4} className="py-4 text-center text-slate-500">
                  No subject marks available. Enter marks and compute results first, or pass ?examinationId= in the URL.
                </td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={i} className="border-b border-slate-200">
                    <td className="py-2 pr-2">{formatValue((r.subject as Row)?.name ?? r.subjectName ?? r.subjectId)}</td>
                    <td className="py-2 pr-2 text-right">{formatValue(r.marksObtained ?? r.marks)}</td>
                    <td className="py-2 pr-2 text-right">{formatValue(r.maxMarks ?? r.totalMarks)}</td>
                    <td className="py-2 text-right">{formatValue(r.grade)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="mt-5 grid gap-2 text-sm sm:grid-cols-4">
            <p><span className="text-slate-500">Total:</span> <strong>{formatValue(result.totalMarks ?? card.total)}</strong></p>
            <p><span className="text-slate-500">Percentage:</span> <strong>{formatValue(result.percentage)}{result.percentage !== undefined ? '%' : ''}</strong></p>
            <p><span className="text-slate-500">Grade:</span> <strong>{formatValue(result.grade)}</strong></p>
            <p><span className="text-slate-500">Rank:</span> <strong>{formatValue(result.rank)}</strong></p>
          </div>

          <div className="mt-12 flex justify-between text-sm">
            <p>Class Teacher</p>
            <p>Principal</p>
            <p>Parent / Guardian</p>
          </div>
        </>
      )}
    </PrintShell>
  );
}

export default function PrintReportCardPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading report card…</div>}>
      <ReportCardInner />
    </Suspense>
  );
}
