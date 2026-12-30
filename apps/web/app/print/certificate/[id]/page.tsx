'use client';
import { useParams } from 'next/navigation';
import { personName, PrintShell, Row, usePrintData } from '@/components/PrintShell';
import { formatValue } from '@/components/ui';
import { api } from '@/lib/api';

export default function PrintCertificatePage() {
  const { id } = useParams<{ id: string }>();
  const { data, school, loading, error, retry } = usePrintData(async () => {
    const certificate = await api.getOne('certificates', id);
    let student: Row | null = (certificate.student as Row) ?? null;
    if (!student && certificate.studentId) {
      try { student = await api.getOne('students', String(certificate.studentId)); } catch { student = null; }
    }
    return { certificate, student };
  }, [id]);

  const cert = data?.certificate;
  const typeLabel = String(cert?.type ?? 'Certificate').replace(/_/g, ' ');

  return (
    <PrintShell title={`${typeLabel} Certificate`} school={school} loading={loading} error={error} onRetry={retry}>
      {cert && (
        <div className="rounded-lg border-4 border-double border-indigo-300 px-6 py-10 text-center">
          <p className="text-sm uppercase tracking-widest text-slate-500">This is to certify that</p>
          <p className="mt-4 text-3xl font-bold underline decoration-indigo-300 underline-offset-8">
            {personName(data?.student)}
          </p>
          <p className="mx-auto mt-6 max-w-lg text-sm leading-relaxed text-slate-700">
            {typeof cert.content === 'string' && cert.content
              ? cert.content
              : `is a bona fide student of this institution${data?.student?.admissionNumber ? ` (Admission No. ${String(data.student.admissionNumber)})` : ''}. This ${typeLabel.toLowerCase()} certificate is issued on request for official purposes.`}
          </p>
          <div className="mt-10 flex flex-wrap justify-between gap-4 text-left text-sm">
            <div>
              <p><span className="text-slate-500">Certificate No.:</span> <strong>{formatValue(cert.certificateNumber ?? cert.id)}</strong></p>
              <p><span className="text-slate-500">Issued on:</span> {formatValue(cert.issuedAt ?? cert.createdAt)}</p>
            </div>
            <div className="text-right">
              <p className="mt-8 border-t border-slate-400 pt-1">Principal&apos;s signature &amp; seal</p>
            </div>
          </div>
        </div>
      )}
    </PrintShell>
  );
}
