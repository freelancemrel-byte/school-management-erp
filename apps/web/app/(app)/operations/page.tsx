'use client';
import { FormEvent, ReactNode, useState } from 'react';
import { RelationSelect } from '@/components/RelationSelect';
import { btnPrimary, cardCls, inputCls, labelCls, PageHeader } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

function WorkflowCard({ title, description, children, onSubmit, submitLabel }: {
  title: string; description: string; children: ReactNode;
  onSubmit: () => Promise<string>; submitLabel: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setNotice(await onSubmit());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Operation failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${cardCls} p-5`}>
      <h2 className="font-semibold">{title}</h2>
      <p className="mb-4 mt-0.5 text-sm text-slate-500 dark:text-slate-400">{description}</p>
      {error && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>}
      {notice && <div className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950/50 dark:text-green-300" role="status">{notice}</div>}
      <form onSubmit={submit} className="space-y-3">
        {children}
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? 'Working…' : submitLabel}
        </button>
      </form>
    </section>
  );
}

export default function OperationsPage() {
  // Invoice generation
  const [invStudent, setInvStudent] = useState('');
  const [invStructure, setInvStructure] = useState('');
  const [invDue, setInvDue] = useState('');
  // Payment
  const [payInvoice, setPayInvoice] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');
  const [payReference, setPayReference] = useState('');
  // Book issue
  const [bookCopy, setBookCopy] = useState('');
  const [bookStudent, setBookStudent] = useState('');
  const [bookEmployee, setBookEmployee] = useState('');
  const [bookDue, setBookDue] = useState('');
  // Certificate
  const [certStudent, setCertStudent] = useState('');
  const [certType, setCertType] = useState('BONAFIDE');
  const [certTemplate, setCertTemplate] = useState('');
  // Payroll
  const [payrollMonth, setPayrollMonth] = useState(String(new Date().getMonth() + 1));
  const [payrollYear, setPayrollYear] = useState(String(new Date().getFullYear()));
  // Announcement publish is also on the Announcements screen; quick publish here too.
  const [announcement, setAnnouncement] = useState('');

  return (
    <div>
      <PageHeader title="Operations" subtitle="Common workflows: invoices, payments, library, certificates and payroll." />
      <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <WorkflowCard
          title="Generate Invoice"
          description="Create an invoice for a student from a fee structure."
          submitLabel="Generate Invoice"
          onSubmit={async () => {
            if (!invStudent || !invStructure) throw new ApiError('Select a student and a fee structure.', 0);
            const res = await api.post<Record<string, unknown>>('/invoices/generate', {
              studentId: invStudent, feeStructureId: invStructure, dueDate: invDue || undefined,
            });
            return `Invoice generated${res.invoiceNumber ? `: ${String(res.invoiceNumber)}` : ''}. See Fees → Invoices to print it.`;
          }}
        >
          <div><label className={labelCls}>Student *</label>
            <RelationSelect resource="students" value={invStudent} onChange={setInvStudent} required placeholder="Select student" /></div>
          <div><label className={labelCls}>Fee structure *</label>
            <RelationSelect resource="fee-structures" value={invStructure} onChange={setInvStructure} required placeholder="Select fee structure" /></div>
          <div><label className={labelCls}>Due date</label>
            <input className={inputCls} type="date" value={invDue} onChange={(e) => setInvDue(e.target.value)} /></div>
        </WorkflowCard>

        <WorkflowCard
          title="Record Payment"
          description="Collect a fee payment against an invoice (idempotent)."
          submitLabel="Record Payment"
          onSubmit={async () => {
            if (!payInvoice || !payAmount) throw new ApiError('Select an invoice and enter the amount.', 0);
            await api.post('/payments', {
              invoiceId: payInvoice,
              amount: Number(payAmount),
              method: payMethod,
              reference: payReference || undefined,
              idempotencyKey:
                typeof crypto !== 'undefined' && 'randomUUID' in crypto
                  ? crypto.randomUUID()
                  : `pay-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            });
            return 'Payment recorded. See Fees → Payments.';
          }}
        >
          <div><label className={labelCls}>Invoice *</label>
            <RelationSelect resource="invoices" value={payInvoice} onChange={setPayInvoice} required placeholder="Select invoice" /></div>
          <div><label className={labelCls}>Amount *</label>
            <input className={inputCls} type="number" min="0" step="any" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></div>
          <div><label className={labelCls}>Method</label>
            <select className={inputCls} value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              {['CASH', 'CARD', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'ONLINE'].map((m) => (
                <option key={m} value={m}>{m.replace('_', ' ')}</option>
              ))}
            </select></div>
          <div><label className={labelCls}>Reference</label>
            <input className={inputCls} value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="Transaction / cheque no." /></div>
        </WorkflowCard>

        <WorkflowCard
          title="Issue a Book"
          description="Issue a book copy to a student or an employee."
          submitLabel="Issue Book"
          onSubmit={async () => {
            if (!bookCopy) throw new ApiError('Select a book copy.', 0);
            if (!bookStudent && !bookEmployee) throw new ApiError('Select a student or an employee.', 0);
            await api.post('/book-issues/issue', {
              bookCopyId: bookCopy,
              studentId: bookStudent || undefined,
              employeeId: bookEmployee || undefined,
              dueDate: bookDue || undefined,
            });
            return 'Book issued. Return it from Library → Book Issues.';
          }}
        >
          <div><label className={labelCls}>Book copy *</label>
            <RelationSelect resource="book-copies" value={bookCopy} onChange={setBookCopy} required placeholder="Select book copy" /></div>
          <div><label className={labelCls}>Student</label>
            <RelationSelect resource="students" value={bookStudent} onChange={setBookStudent} placeholder="Select student" /></div>
          <div><label className={labelCls}>Employee (instead of student)</label>
            <RelationSelect resource="employees" value={bookEmployee} onChange={setBookEmployee} placeholder="Select employee" /></div>
          <div><label className={labelCls}>Due date</label>
            <input className={inputCls} type="date" value={bookDue} onChange={(e) => setBookDue(e.target.value)} /></div>
        </WorkflowCard>

        <WorkflowCard
          title="Issue Certificate"
          description="Issue a certificate with a unique certificate number."
          submitLabel="Issue Certificate"
          onSubmit={async () => {
            if (!certStudent) throw new ApiError('Select a student.', 0);
            const res = await api.post<Record<string, unknown>>('/certificates/issue', {
              studentId: certStudent, type: certType, templateId: certTemplate || undefined,
            });
            return `Certificate issued${res.certificateNumber ? `: ${String(res.certificateNumber)}` : ''}. Print it from Certificates.`;
          }}
        >
          <div><label className={labelCls}>Student *</label>
            <RelationSelect resource="students" value={certStudent} onChange={setCertStudent} required placeholder="Select student" /></div>
          <div><label className={labelCls}>Type</label>
            <select className={inputCls} value={certType} onChange={(e) => setCertType(e.target.value)}>
              {['BONAFIDE', 'TRANSFER', 'CHARACTER', 'ACHIEVEMENT', 'COMPLETION', 'OTHER'].map((tp) => (
                <option key={tp} value={tp}>{tp}</option>
              ))}
            </select></div>
          <div><label className={labelCls}>Template</label>
            <RelationSelect resource="certificate-templates" value={certTemplate} onChange={setCertTemplate} placeholder="Default template" /></div>
        </WorkflowCard>

        <WorkflowCard
          title="Generate Payroll"
          description="Generate payroll and payslips for a month."
          submitLabel="Generate Payroll"
          onSubmit={async () => {
            await api.post('/payrolls/generate', {
              month: Number(payrollMonth), year: Number(payrollYear),
            });
            return `Payroll generated for ${payrollMonth}/${payrollYear}. See Staff & HR → Payrolls / Payslips.`;
          }}
        >
          <div><label className={labelCls}>Month (1–12) *</label>
            <input className={inputCls} type="number" min="1" max="12" required value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} /></div>
          <div><label className={labelCls}>Year *</label>
            <input className={inputCls} type="number" min="2000" max="2100" required value={payrollYear} onChange={(e) => setPayrollYear(e.target.value)} /></div>
        </WorkflowCard>

        <WorkflowCard
          title="Publish Announcement"
          description="Publish a draft announcement and notify its audience."
          submitLabel="Publish Announcement"
          onSubmit={async () => {
            if (!announcement) throw new ApiError('Select an announcement.', 0);
            await api.post(`/announcements/${announcement}/publish`, {});
            return 'Announcement published and notifications created.';
          }}
        >
          <div><label className={labelCls}>Announcement *</label>
            <RelationSelect resource="announcements" value={announcement} onChange={setAnnouncement} required placeholder="Select announcement" /></div>
        </WorkflowCard>
      </div>
    </div>
  );
}
