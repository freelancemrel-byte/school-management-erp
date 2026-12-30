'use client';
import { useParams } from 'next/navigation';
import { personName, PrintShell, Row, usePrintData } from '@/components/PrintShell';
import { formatValue, money } from '@/components/ui';
import { api } from '@/lib/api';

export default function PrintInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { data, school, loading, error, retry } = usePrintData(async () => {
    const invoice = await api.getOne('invoices', id);
    let items: Row[] = [];
    if (Array.isArray(invoice.items)) items = invoice.items as Row[];
    else if (Array.isArray(invoice.invoiceItems)) items = invoice.invoiceItems as Row[];
    else {
      try {
        const res = await api.list('invoice-items', { invoiceId: id, pageSize: 100 });
        items = res.data ?? [];
      } catch { items = []; }
    }
    let student: Row | null = (invoice.student as Row) ?? null;
    if (!student && invoice.studentId) {
      try { student = await api.getOne('students', String(invoice.studentId)); } catch { student = null; }
    }
    return { invoice, items, student };
  }, [id]);

  const invoice = data?.invoice;
  const total = Number(invoice?.totalAmount ?? invoice?.total ?? 0);
  const paid = Number(invoice?.paidAmount ?? invoice?.amountPaid ?? 0);

  return (
    <PrintShell title="Fee Invoice" school={school} loading={loading} error={error} onRetry={retry}>
      {invoice && (
        <>
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-slate-500">Billed to</p>
              <p className="text-base font-semibold">{personName(data?.student)}</p>
              {data?.student?.admissionNumber ? (
                <p>Admission No.: {String(data.student.admissionNumber)}</p>
              ) : null}
            </div>
            <div className="sm:text-right">
              <p><span className="text-slate-500">Invoice No.:</span> <strong>{formatValue(invoice.invoiceNumber ?? invoice.id)}</strong></p>
              <p><span className="text-slate-500">Issue date:</span> {formatValue(invoice.issueDate ?? invoice.createdAt)}</p>
              <p><span className="text-slate-500">Due date:</span> {formatValue(invoice.dueDate)}</p>
              <p><span className="text-slate-500">Status:</span> {formatValue(invoice.status)}</p>
            </div>
          </div>

          <table className="mt-6 w-full text-left text-sm">
            <thead>
              <tr className="border-b-2 border-slate-300">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Description</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Unit Price</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).length === 0 ? (
                <tr><td colSpan={5} className="py-4 text-center text-slate-500">No line items on this invoice.</td></tr>
              ) : (
                data!.items.map((item, i) => (
                  <tr key={i} className="border-b border-slate-200">
                    <td className="py-2 pr-2">{i + 1}</td>
                    <td className="py-2 pr-2">{formatValue(item.description ?? item.name)}</td>
                    <td className="py-2 pr-2 text-right">{formatValue(item.quantity ?? 1)}</td>
                    <td className="py-2 pr-2 text-right">{money(item.unitPrice ?? item.amount)}</td>
                    <td className="py-2 text-right">{money(item.amount ?? item.total)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="mt-5 ml-auto w-64 space-y-1 text-sm">
            <p className="flex justify-between"><span>Total</span><strong>{money(total)}</strong></p>
            <p className="flex justify-between"><span>Paid</span><span>{money(paid)}</span></p>
            <p className="flex justify-between border-t border-slate-300 pt-1 text-base">
              <span>Balance due</span><strong>{money(Math.max(total - paid, 0))}</strong>
            </p>
          </div>

          <div className="mt-12 flex justify-between text-sm">
            <p>Parent / Guardian signature</p>
            <p>Authorized signature</p>
          </div>
        </>
      )}
    </PrintShell>
  );
}
