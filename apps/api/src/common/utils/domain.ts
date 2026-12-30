export function gradeForPercentage(pct: number): string {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 40) return 'D';
  if (pct >= 33) return 'E';
  return 'F';
}

export interface MarkInput { studentId: string; marksObtained: number; maxMarks: number }
export interface ComputedResult {
  studentId: string; totalMarks: number; maxTotalMarks: number;
  percentage: number; grade: string; rank: number; status: 'PASS' | 'FAIL';
}

/** Group marks by student, compute percentage/grade, dense-rank by percentage desc. */
export function computeResults(marks: MarkInput[], passPercentage = 33): ComputedResult[] {
  const byStudent = new Map<string, { total: number; max: number }>();
  for (const m of marks) {
    const cur = byStudent.get(m.studentId) ?? { total: 0, max: 0 };
    const max = Number.isFinite(Number(m.maxMarks)) && Number(m.maxMarks) > 0 ? Number(m.maxMarks) : 0;
    const got = Number.isFinite(Number(m.marksObtained)) ? Math.min(Math.max(0, Number(m.marksObtained)), max) : 0;
    cur.total += got;
    cur.max += max;
    byStudent.set(m.studentId, cur);
  }
  const rows = [...byStudent.entries()].map(([studentId, v]) => {
    const percentage = v.max > 0 ? Math.round((v.total / v.max) * 10000) / 100 : 0;
    return {
      studentId, totalMarks: round2(v.total), maxTotalMarks: round2(v.max),
      percentage, grade: gradeForPercentage(percentage), rank: 0,
      status: (percentage >= passPercentage ? 'PASS' : 'FAIL') as 'PASS' | 'FAIL',
    };
  });
  rows.sort((a, b) => b.percentage - a.percentage || b.totalMarks - a.totalMarks);
  let rank = 0; let prev: number | null = null;
  rows.forEach((r, i) => {
    if (prev === null || r.percentage !== prev) { rank = i + 1; prev = r.percentage; }
    r.rank = rank;
  });
  return rows;
}

export function round2(n: number): number { return Math.round((n + Number.EPSILON) * 100) / 100; }

export function invoiceTotals(items: { quantity?: number; unitAmount?: number; amount?: number }[], discount = 0, tax = 0) {
  // Server-side totals only: negative/NaN line items, discount or tax are
  // clamped to 0 and discount can never exceed the subtotal (no >100%
  // scholarship / negative-total invoices from crafted input).
  const nonNeg = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const subtotal = round2(items.reduce((s, i) => s + (i.amount !== undefined
    ? nonNeg(i.amount)
    : nonNeg(i.quantity ?? 1) * nonNeg(i.unitAmount ?? 0)), 0));
  const safeDiscount = round2(Math.min(nonNeg(discount), subtotal));
  const safeTax = round2(Math.min(nonNeg(tax), subtotal)); // tax > subtotal is abuse/error
  const total = round2(Math.max(0, subtotal - safeDiscount + safeTax));
  return { subtotal, discount: safeDiscount, tax: safeTax, total };
}

export function invoiceStatus(total: number, amountPaid: number, dueDate?: Date | null, now = new Date()): string {
  if (total <= 0) return 'PAID'; // zero-total (full scholarship) needs no payment
  if (amountPaid >= total) return 'PAID';
  if (amountPaid > 0) return 'PARTIALLY_PAID';
  if (dueDate && dueDate < now) return 'OVERDUE';
  return 'UNPAID';
}

/** Library fine: whole overdue days * rate. Return on/before due date = 0. */
export function libraryFine(dueDate: Date, returnedAt: Date, finePerDay = 5): number {
  const ms = returnedAt.getTime() - dueDate.getTime();
  if (ms <= 0) return 0;
  const days = Math.ceil(ms / 86400000);
  const rate = Number.isFinite(finePerDay) && finePerDay > 0 ? finePerDay : 0; // never a negative fine
  return round2(Math.max(0, days * rate));
}

export interface TimetableSlot {
  id?: string; teacherId?: string | null; classId?: string | null; sectionId?: string | null;
  roomNumber?: string | null; dayOfWeek: number; period: number; startTime?: string; endTime?: string;
}

/** Conflict if same day+period and (same teacher OR same class/section OR same room). */
export function findTimetableConflict(candidate: TimetableSlot, existing: TimetableSlot[]): TimetableSlot | null {
  for (const e of existing) {
    if (candidate.id && e.id === candidate.id) continue;
    if (e.dayOfWeek !== candidate.dayOfWeek || e.period !== candidate.period) continue;
    if (candidate.teacherId && e.teacherId === candidate.teacherId) return e;
    if (candidate.classId && e.classId === candidate.classId && (e.sectionId ?? null) === (candidate.sectionId ?? null)) return e;
    if (candidate.roomNumber && e.roomNumber === candidate.roomNumber) return e;
  }
  return null;
}

export function hasCapacity(capacity: number, currentActive: number): boolean {
  return currentActive < capacity;
}

export function csvEscape(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  // CSV/formula injection: spreadsheet apps execute cells starting with
  // = + - @ (or tab/CR then one of those). Prefix with a single quote so the
  // cell is treated as text. Genuine negative numbers stay numeric.
  if (typeof v !== 'number' && /^[\t\r ]*[=+@-]/.test(s) && !/^-\d+(\.\d+)?$/.test(s.trim())) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  return [headers.map((h) => csvEscape(h)).join(','), ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(','))].join('\n');
}

export function parsePagination(q: Record<string, unknown>) {
  const page = Math.min(100000, Math.max(1, parseInt(String(q.page ?? '1'), 10) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(String(q.pageSize ?? '20'), 10) || 20));
  const sortBy = typeof q.sortBy === 'string' && /^[a-zA-Z]+$/.test(q.sortBy) ? q.sortBy : 'createdAt';
  const sortDir = q.sortDir === 'asc' ? 'asc' : 'desc';
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize, sortBy, sortDir } as const;
}

export function paged<T>(data: T[], total: number, page: number, pageSize: number) {
  return { data, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}
