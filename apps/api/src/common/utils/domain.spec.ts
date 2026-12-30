import {
  computeResults, gradeForPercentage, invoiceStatus, invoiceTotals,
  libraryFine, findTimetableConflict, hasCapacity, toCsv, parsePagination, paged,
} from './domain';

describe('grading', () => {
  it.each([
    [95, 'A+'], [90, 'A+'], [85, 'A'], [75, 'B+'], [65, 'B'],
    [55, 'C'], [45, 'D'], [33, 'E'], [20, 'F'], [0, 'F'],
  ])('gradeForPercentage(%i) = %s', (pct, grade) => {
    expect(gradeForPercentage(pct)).toBe(grade);
  });
});

describe('computeResults', () => {
  it('computes totals, percentage, grade and rank', () => {
    const results = computeResults([
      { studentId: 's1', marksObtained: 90, maxMarks: 100 },
      { studentId: 's1', marksObtained: 80, maxMarks: 100 },
      { studentId: 's2', marksObtained: 50, maxMarks: 100 },
      { studentId: 's2', marksObtained: 40, maxMarks: 100 },
    ]);
    expect(results[0]).toMatchObject({ studentId: 's1', totalMarks: 170, percentage: 85, grade: 'A', rank: 1, status: 'PASS' });
    expect(results[1]).toMatchObject({ studentId: 's2', percentage: 45, grade: 'D', rank: 2 });
  });
  it('gives tied students the same rank and skips next rank', () => {
    const results = computeResults([
      { studentId: 'a', marksObtained: 80, maxMarks: 100 },
      { studentId: 'b', marksObtained: 80, maxMarks: 100 },
      { studentId: 'c', marksObtained: 60, maxMarks: 100 },
    ]);
    expect(results.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
  it('marks below pass percentage as FAIL', () => {
    const [r] = computeResults([{ studentId: 'x', marksObtained: 20, maxMarks: 100 }]);
    expect(r.status).toBe('FAIL');
    expect(r.grade).toBe('F');
  });
  it('handles empty marks', () => {
    expect(computeResults([])).toEqual([]);
  });
});

describe('invoice totals & status', () => {
  it('sums items with discount and tax', () => {
    expect(invoiceTotals([{ amount: 5000 }, { quantity: 2, unitAmount: 1200 }], 400, 0))
      .toEqual({ subtotal: 7400, discount: 400, tax: 0, total: 7000 });
  });
  it('never goes negative', () => {
    expect(invoiceTotals([{ amount: 100 }], 500).total).toBe(0);
  });
  it('status transitions', () => {
    expect(invoiceStatus(1000, 1000)).toBe('PAID');
    expect(invoiceStatus(1000, 400)).toBe('PARTIALLY_PAID');
    expect(invoiceStatus(1000, 0, new Date('2020-01-01'))).toBe('OVERDUE');
    expect(invoiceStatus(1000, 0, new Date('2999-01-01'))).toBe('UNPAID');
  });
});

describe('library fine', () => {
  it('is zero when returned on time', () => {
    expect(libraryFine(new Date('2026-01-10'), new Date('2026-01-10'))).toBe(0);
    expect(libraryFine(new Date('2026-01-10'), new Date('2026-01-09'))).toBe(0);
  });
  it('charges per overdue day', () => {
    expect(libraryFine(new Date('2026-01-10T00:00:00Z'), new Date('2026-01-13T00:00:00Z'), 5)).toBe(15);
  });
  it('rounds partial days up', () => {
    expect(libraryFine(new Date('2026-01-10T00:00:00Z'), new Date('2026-01-10T12:00:00Z'), 5)).toBe(5);
  });
});

describe('timetable conflict', () => {
  const existing = [
    { id: 'e1', teacherId: 't1', classId: 'c1', sectionId: 'sA', roomNumber: '101', dayOfWeek: 1, period: 1 },
    { id: 'e2', teacherId: 't2', classId: 'c2', sectionId: 'sA', roomNumber: '102', dayOfWeek: 1, period: 2 },
  ];
  it('detects same teacher same slot', () => {
    expect(findTimetableConflict({ teacherId: 't1', classId: 'c9', sectionId: 'sB', dayOfWeek: 1, period: 1 }, existing)?.id).toBe('e1');
  });
  it('detects same class/section same slot', () => {
    expect(findTimetableConflict({ teacherId: 't9', classId: 'c1', sectionId: 'sA', dayOfWeek: 1, period: 1 }, existing)?.id).toBe('e1');
  });
  it('detects same room same slot', () => {
    expect(findTimetableConflict({ teacherId: 't9', classId: 'c9', sectionId: 'sB', roomNumber: '101', dayOfWeek: 1, period: 1 }, existing)?.id).toBe('e1');
  });
  it('allows different period / different section', () => {
    expect(findTimetableConflict({ teacherId: 't1', classId: 'c1', sectionId: 'sA', dayOfWeek: 1, period: 3 }, existing)).toBeNull();
    expect(findTimetableConflict({ teacherId: 't9', classId: 'c1', sectionId: 'sB', roomNumber: '999', dayOfWeek: 1, period: 1 }, existing)).toBeNull();
  });
  it('ignores itself on update', () => {
    expect(findTimetableConflict({ id: 'e1', teacherId: 't1', classId: 'c1', sectionId: 'sA', dayOfWeek: 1, period: 1 }, existing)).toBeNull();
  });
});

describe('misc utils', () => {
  it('capacity check', () => {
    expect(hasCapacity(40, 39)).toBe(true);
    expect(hasCapacity(40, 40)).toBe(false);
  });
  it('csv escapes commas and quotes', () => {
    expect(toCsv([{ name: 'A, B', note: 'say "hi"' }])).toBe('name,note\n"A, B","say ""hi"""');
    expect(toCsv([])).toBe('');
  });
  it('pagination clamps pageSize', () => {
    expect(parsePagination({ page: '2', pageSize: '500' })).toMatchObject({ page: 2, pageSize: 100, skip: 100 });
    expect(parsePagination({})).toMatchObject({ page: 1, pageSize: 20, sortBy: 'createdAt', sortDir: 'desc' });
  });
  it('paged shape matches contract', () => {
    expect(paged([1, 2], 45, 1, 20)).toEqual({ data: [1, 2], total: 45, page: 1, pageSize: 20, totalPages: 3 });
  });
});
