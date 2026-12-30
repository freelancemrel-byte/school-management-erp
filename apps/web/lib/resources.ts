export type FieldType =
  | 'text' | 'number' | 'date' | 'select' | 'textarea' | 'checkbox' | 'email' | 'tel';

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  /** Resource to load select options from (relation lookup). */
  relation?: string;
  placeholder?: string;
}

export interface RowAction {
  label: string;
  path: (id: string) => string;
  method?: 'POST' | 'PATCH';
  confirm?: string;
  /** Ask the user for a text value sent as { [promptField]: value }. */
  promptField?: string;
  promptLabel?: string;
  danger?: boolean;
}

export interface ResourceConfig {
  resource: string;
  title: string;
  singular: string;
  group: string;
  /** Permission prefix, e.g. "students" for students.read */
  permission: string;
  columns: string[];
  fields: FieldDef[];
  searchPlaceholder: string;
  readOnly?: boolean;
  actions?: RowAction[];
  topLinks?: { label: string; href: string }[];
  printPath?: (id: string) => string;
}

const t = (name: string, label: string, required = false): FieldDef => ({ name, label, type: 'text', required });
const em = (name: string, label: string, required = false): FieldDef => ({ name, label, type: 'email', required });
const tel = (name: string, label: string): FieldDef => ({ name, label, type: 'tel' });
const num = (name: string, label: string, required = false): FieldDef => ({ name, label, type: 'number', required });
const dt = (name: string, label: string, required = false): FieldDef => ({ name, label, type: 'date', required });
const area = (name: string, label: string): FieldDef => ({ name, label, type: 'textarea' });
const chk = (name: string, label: string): FieldDef => ({ name, label, type: 'checkbox' });
const sel = (name: string, label: string, options: string[], required = false): FieldDef =>
  ({ name, label, type: 'select', options, required });
const rel = (name: string, label: string, relation: string, required = false): FieldDef =>
  ({ name, label, type: 'select', relation, required });

const GENDER = ['MALE', 'FEMALE', 'OTHER'];
const ACTIVE = ['ACTIVE', 'INACTIVE'];
const person = [
  t('firstName', 'First name', true), t('lastName', 'Last name', true),
  em('email', 'Email'), tel('phone', 'Phone'), dt('dateOfBirth', 'Date of birth'),
  sel('gender', 'Gender', GENDER), area('address', 'Address'),
];

function cfg(c: ResourceConfig): ResourceConfig { return c; }

export const RESOURCES: Record<string, ResourceConfig> = {
  schools: cfg({
    resource: 'schools', title: 'Schools', singular: 'School', group: 'Administration', permission: 'schools',
    columns: ['name', 'email', 'phone', 'city', 'currency', 'timezone'],
    fields: [t('name', 'School name', true), t('code', 'Code'), em('email', 'Email'), tel('phone', 'Phone'),
      t('website', 'Website'), t('logoUrl', 'Logo URL'), area('address', 'Address'), t('city', 'City'),
      t('state', 'State'), t('country', 'Country'), t('postalCode', 'Postal code'),
      t('currency', 'Currency (e.g. INR)'), t('timezone', 'Timezone (e.g. Asia/Kolkata)'),
      t('principalName', 'Principal name'), t('registrationNumber', 'Registration number')],
    searchPlaceholder: 'Search schools by name or city…',
  }),
  'academic-years': cfg({
    resource: 'academic-years', title: 'Academic Years', singular: 'Academic Year', group: 'Academics', permission: 'academic-years',
    columns: ['name', 'startDate', 'endDate', 'isCurrent'],
    fields: [t('name', 'Name (e.g. 2026-27)', true), dt('startDate', 'Start date', true), dt('endDate', 'End date', true), chk('isCurrent', 'Current year')],
    searchPlaceholder: 'Search academic years…',
  }),
  terms: cfg({
    resource: 'terms', title: 'Terms', singular: 'Term', group: 'Academics', permission: 'terms',
    columns: ['name', 'academicYearId', 'startDate', 'endDate'],
    fields: [t('name', 'Name', true), rel('academicYearId', 'Academic year', 'academic-years', true),
      dt('startDate', 'Start date', true), dt('endDate', 'End date', true)],
    searchPlaceholder: 'Search terms…',
  }),
  users: cfg({
    resource: 'users', title: 'Users', singular: 'User', group: 'Administration', permission: 'users',
    columns: ['firstName', 'lastName', 'email', 'role', 'isActive'],
    fields: [t('firstName', 'First name', true), t('lastName', 'Last name', true), em('email', 'Email', true),
      t('password', 'Password (leave blank to keep)'),
      sel('role', 'Role', ['SUPER_ADMIN', 'PRINCIPAL', 'VICE_PRINCIPAL', 'SCHOOL_ADMIN', 'ACCOUNTANT', 'TEACHER', 'HR_MANAGER', 'LIBRARIAN', 'TRANSPORT_MANAGER', 'RECEPTIONIST', 'STUDENT', 'PARENT'], true),
      tel('phone', 'Phone'), chk('isActive', 'Active'), chk('mustChangePassword', 'Must change password')],
    searchPlaceholder: 'Search users by name or email…',
  }),
  roles: cfg({
    resource: 'roles', title: 'Roles', singular: 'Role', group: 'Administration', permission: 'roles',
    columns: ['name', 'description'],
    fields: [t('name', 'Name', true), area('description', 'Description')],
    searchPlaceholder: 'Search roles…',
  }),
  permissions: cfg({
    resource: 'permissions', title: 'Permissions', singular: 'Permission', group: 'Administration', permission: 'permissions',
    columns: ['name', 'description'],
    fields: [t('name', 'Name (e.g. students.read)', true), area('description', 'Description')],
    searchPlaceholder: 'Search permissions…',
  }),
  students: cfg({
    resource: 'students', title: 'Students', singular: 'Student', group: 'Students & Parents', permission: 'students',
    columns: ['firstName', 'lastName', 'admissionNumber', 'classId', 'sectionId', 'status'],
    fields: [...person, t('admissionNumber', 'Admission number'), t('rollNumber', 'Roll number'),
      rel('classId', 'Class', 'classes'), rel('sectionId', 'Section', 'sections'),
      dt('admissionDate', 'Admission date'), sel('status', 'Status', ['ACTIVE', 'INACTIVE', 'GRADUATED', 'TRANSFERRED', 'SUSPENDED']),
      t('bloodGroup', 'Blood group'), area('medicalNotes', 'Medical notes')],
    searchPlaceholder: 'Search students by name or admission number…',
    topLinks: [{ label: 'Mark Attendance', href: '/attendance-mark' }],
  }),
  parents: cfg({
    resource: 'parents', title: 'Parents', singular: 'Parent', group: 'Students & Parents', permission: 'parents',
    columns: ['firstName', 'lastName', 'email', 'phone', 'occupation'],
    fields: [...person, t('occupation', 'Occupation'), t('relation', 'Relation (Father/Mother/Guardian)')],
    searchPlaceholder: 'Search parents by name, email or phone…',
  }),
  'parent-students': cfg({
    resource: 'parent-students', title: 'Parent–Student Links', singular: 'Parent–Student Link', group: 'Students & Parents', permission: 'parents',
    columns: ['parentId', 'studentId', 'relation', 'isPrimary'],
    fields: [rel('parentId', 'Parent', 'parents', true), rel('studentId', 'Student', 'students', true),
      t('relation', 'Relation'), chk('isPrimary', 'Primary contact'), chk('isEmergencyContact', 'Emergency contact')],
    searchPlaceholder: 'Search parent–student links…',
  }),
  teachers: cfg({
    resource: 'teachers', title: 'Teachers', singular: 'Teacher', group: 'Staff & HR', permission: 'teachers',
    columns: ['firstName', 'lastName', 'email', 'employeeCode', 'departmentId', 'status'],
    fields: [...person, t('employeeCode', 'Employee code'), rel('departmentId', 'Department', 'departments'),
      t('qualification', 'Qualification'), num('experienceYears', 'Experience (years)'),
      dt('joiningDate', 'Joining date'), sel('status', 'Status', ACTIVE)],
    searchPlaceholder: 'Search teachers by name or code…',
  }),
  employees: cfg({
    resource: 'employees', title: 'Employees', singular: 'Employee', group: 'Staff & HR', permission: 'employees',
    columns: ['firstName', 'lastName', 'email', 'employeeCode', 'departmentId', 'designation', 'status'],
    fields: [...person, t('employeeCode', 'Employee code'), rel('departmentId', 'Department', 'departments'),
      t('designation', 'Designation'), dt('joiningDate', 'Joining date'), num('salary', 'Salary'),
      sel('status', 'Status', ACTIVE)],
    searchPlaceholder: 'Search employees by name or code…',
  }),
  departments: cfg({
    resource: 'departments', title: 'Departments', singular: 'Department', group: 'Staff & HR', permission: 'departments',
    columns: ['name', 'code', 'description'],
    fields: [t('name', 'Name', true), t('code', 'Code'), area('description', 'Description')],
    searchPlaceholder: 'Search departments…',
  }),
  classes: cfg({
    resource: 'classes', title: 'Classes', singular: 'Class', group: 'Academics', permission: 'classes',
    columns: ['name', 'code', 'academicYearId', 'capacity'],
    fields: [t('name', 'Name (e.g. Grade 5)', true), t('code', 'Code'),
      rel('academicYearId', 'Academic year', 'academic-years'), num('capacity', 'Capacity'),
      rel('classTeacherId', 'Class teacher', 'teachers')],
    searchPlaceholder: 'Search classes…',
    printPath: (id) => `/print/timetable/${encodeURIComponent(id)}`,
  }),
  sections: cfg({
    resource: 'sections', title: 'Sections', singular: 'Section', group: 'Academics', permission: 'sections',
    columns: ['name', 'classId', 'capacity'],
    fields: [t('name', 'Name (e.g. A)', true), rel('classId', 'Class', 'classes', true),
      num('capacity', 'Capacity'), rel('classTeacherId', 'Class teacher', 'teachers'), t('roomNumber', 'Room number')],
    searchPlaceholder: 'Search sections…',
  }),
  subjects: cfg({
    resource: 'subjects', title: 'Subjects', singular: 'Subject', group: 'Academics', permission: 'subjects',
    columns: ['name', 'code', 'type'],
    fields: [t('name', 'Name', true), t('code', 'Code'), sel('type', 'Type', ['CORE', 'ELECTIVE', 'LANGUAGE', 'PRACTICAL']),
      area('description', 'Description')],
    searchPlaceholder: 'Search subjects…',
  }),
  'class-subjects': cfg({
    resource: 'class-subjects', title: 'Class Subjects', singular: 'Class Subject', group: 'Academics', permission: 'subjects',
    columns: ['classId', 'subjectId', 'teacherId'],
    fields: [rel('classId', 'Class', 'classes', true), rel('subjectId', 'Subject', 'subjects', true),
      rel('teacherId', 'Teacher', 'teachers')],
    searchPlaceholder: 'Search class subjects…',
  }),
  enrollments: cfg({
    resource: 'enrollments', title: 'Enrollments', singular: 'Enrollment', group: 'Academics', permission: 'enrollments',
    columns: ['studentId', 'classId', 'sectionId', 'academicYearId', 'status'],
    fields: [rel('studentId', 'Student', 'students', true), rel('classId', 'Class', 'classes', true),
      rel('sectionId', 'Section', 'sections'), rel('academicYearId', 'Academic year', 'academic-years'),
      dt('enrolledAt', 'Enrolled on'), sel('status', 'Status', ['ACTIVE', 'COMPLETED', 'WITHDRAWN'])],
    searchPlaceholder: 'Search enrollments…',
  }),
  attendance: cfg({
    resource: 'attendance', title: 'Student Attendance', singular: 'Attendance Record', group: 'Attendance', permission: 'attendance',
    columns: ['studentId', 'classId', 'date', 'status'],
    fields: [rel('studentId', 'Student', 'students', true), rel('classId', 'Class', 'classes'),
      rel('sectionId', 'Section', 'sections'), dt('date', 'Date', true),
      sel('status', 'Status', ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'HALF_DAY'], true), t('remarks', 'Remarks')],
    searchPlaceholder: 'Search attendance…',
    topLinks: [{ label: 'Mark Attendance (bulk)', href: '/attendance-mark' }],
  }),
  'staff-attendance': cfg({
    resource: 'staff-attendance', title: 'Staff Attendance', singular: 'Staff Attendance Record', group: 'Attendance', permission: 'attendance',
    columns: ['employeeId', 'date', 'status', 'checkIn', 'checkOut'],
    fields: [rel('employeeId', 'Employee', 'employees', true), dt('date', 'Date', true),
      sel('status', 'Status', ['PRESENT', 'ABSENT', 'LATE', 'ON_LEAVE', 'HALF_DAY'], true),
      t('checkIn', 'Check-in (HH:mm)'), t('checkOut', 'Check-out (HH:mm)'), t('remarks', 'Remarks')],
    searchPlaceholder: 'Search staff attendance…',
  }),
  'leave-requests': cfg({
    resource: 'leave-requests', title: 'Leave Requests', singular: 'Leave Request', group: 'Staff & HR', permission: 'leave',
    columns: ['employeeId', 'type', 'startDate', 'endDate', 'status'],
    fields: [rel('employeeId', 'Employee', 'employees'), rel('studentId', 'Student', 'students'),
      sel('type', 'Type', ['SICK', 'CASUAL', 'ANNUAL', 'MATERNITY', 'OTHER'], true),
      dt('startDate', 'Start date', true), dt('endDate', 'End date', true), area('reason', 'Reason'),
      sel('status', 'Status', ['PENDING', 'APPROVED', 'REJECTED'])],
    searchPlaceholder: 'Search leave requests…',
    actions: [
      { label: 'Approve', path: (id) => `/leave-requests/${encodeURIComponent(id)}/approve`, confirm: 'Approve this leave request?' },
      { label: 'Reject', path: (id) => `/leave-requests/${encodeURIComponent(id)}/reject`, confirm: 'Reject this leave request?', danger: true },
    ],
  }),
  timetables: cfg({
    resource: 'timetables', title: 'Timetables', singular: 'Timetable', group: 'Timetable', permission: 'timetable',
    columns: ['name', 'classId', 'sectionId', 'academicYearId'],
    fields: [t('name', 'Name', true), rel('classId', 'Class', 'classes', true),
      rel('sectionId', 'Section', 'sections'), rel('academicYearId', 'Academic year', 'academic-years'),
      dt('effectiveFrom', 'Effective from')],
    searchPlaceholder: 'Search timetables…',
  }),
  'timetable-entries': cfg({
    resource: 'timetable-entries', title: 'Timetable Entries', singular: 'Timetable Entry', group: 'Timetable', permission: 'timetable',
    columns: ['timetableId', 'dayOfWeek', 'startTime', 'endTime', 'subjectId', 'teacherId'],
    fields: [rel('timetableId', 'Timetable', 'timetables', true),
      sel('dayOfWeek', 'Day', ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'], true),
      t('startTime', 'Start time (HH:mm)', true), t('endTime', 'End time (HH:mm)', true),
      rel('subjectId', 'Subject', 'subjects', true), rel('teacherId', 'Teacher', 'teachers'),
      t('roomNumber', 'Room number')],
    searchPlaceholder: 'Search timetable entries…',
  }),
  examinations: cfg({
    resource: 'examinations', title: 'Examinations', singular: 'Examination', group: 'Examinations', permission: 'examinations',
    columns: ['name', 'academicYearId', 'termId', 'startDate', 'endDate', 'status'],
    fields: [t('name', 'Name', true), rel('academicYearId', 'Academic year', 'academic-years'),
      rel('termId', 'Term', 'terms'), dt('startDate', 'Start date'), dt('endDate', 'End date'),
      sel('status', 'Status', ['SCHEDULED', 'ONGOING', 'COMPLETED', 'RESULTS_PUBLISHED'])],
    searchPlaceholder: 'Search examinations…',
    topLinks: [{ label: 'Marks Entry', href: '/marks-entry' }],
    actions: [
      { label: 'Compute Results', path: (id) => `/examinations/${encodeURIComponent(id)}/compute-results`, confirm: 'Compute results for this examination from entered marks?' },
    ],
  }),
  'exam-schedules': cfg({
    resource: 'exam-schedules', title: 'Exam Schedules', singular: 'Exam Schedule', group: 'Examinations', permission: 'examinations',
    columns: ['examinationId', 'classId', 'subjectId', 'date', 'startTime', 'maxMarks'],
    fields: [rel('examinationId', 'Examination', 'examinations', true), rel('classId', 'Class', 'classes', true),
      rel('subjectId', 'Subject', 'subjects', true), dt('date', 'Date', true),
      t('startTime', 'Start time (HH:mm)'), t('endTime', 'End time (HH:mm)'),
      num('maxMarks', 'Maximum marks'), num('passingMarks', 'Passing marks'), t('roomNumber', 'Room number')],
    searchPlaceholder: 'Search exam schedules…',
  }),
  marks: cfg({
    resource: 'marks', title: 'Marks', singular: 'Mark', group: 'Examinations', permission: 'marks',
    columns: ['studentId', 'examinationId', 'subjectId', 'marksObtained', 'maxMarks', 'grade'],
    fields: [rel('studentId', 'Student', 'students', true), rel('examinationId', 'Examination', 'examinations', true),
      rel('subjectId', 'Subject', 'subjects', true), num('marksObtained', 'Marks obtained', true),
      num('maxMarks', 'Maximum marks'), t('grade', 'Grade'), t('remarks', 'Remarks')],
    searchPlaceholder: 'Search marks…',
    topLinks: [{ label: 'Bulk Marks Entry', href: '/marks-entry' }],
  }),
  results: cfg({
    resource: 'results', title: 'Results', singular: 'Result', group: 'Examinations', permission: 'results',
    columns: ['studentId', 'examinationId', 'totalMarks', 'percentage', 'grade', 'rank'],
    fields: [rel('studentId', 'Student', 'students', true), rel('examinationId', 'Examination', 'examinations', true),
      num('totalMarks', 'Total marks'), num('percentage', 'Percentage'), t('grade', 'Grade'),
      num('rank', 'Rank'), sel('status', 'Status', ['PASS', 'FAIL'])],
    searchPlaceholder: 'Search results…',
  }),
  'grade-scales': cfg({
    resource: 'grade-scales', title: 'Grade Scales', singular: 'Grade Scale', group: 'Examinations', permission: 'examinations',
    columns: ['grade', 'minPercentage', 'maxPercentage', 'description'],
    fields: [t('grade', 'Grade (e.g. A+)', true), num('minPercentage', 'Min %', true),
      num('maxPercentage', 'Max %', true), area('description', 'Description')],
    searchPlaceholder: 'Search grade scales…',
  }),
  'fee-structures': cfg({
    resource: 'fee-structures', title: 'Fee Structures', singular: 'Fee Structure', group: 'Fees & Finance', permission: 'fees',
    columns: ['name', 'classId', 'academicYearId', 'totalAmount'],
    fields: [t('name', 'Name', true), rel('classId', 'Class', 'classes'),
      rel('academicYearId', 'Academic year', 'academic-years'), num('totalAmount', 'Total amount'),
      area('description', 'Description')],
    searchPlaceholder: 'Search fee structures…',
  }),
  'fee-items': cfg({
    resource: 'fee-items', title: 'Fee Items', singular: 'Fee Item', group: 'Fees & Finance', permission: 'fees',
    columns: ['feeStructureId', 'name', 'amount', 'frequency'],
    fields: [rel('feeStructureId', 'Fee structure', 'fee-structures', true), t('name', 'Name', true),
      num('amount', 'Amount', true), sel('frequency', 'Frequency', ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'ANNUAL'])],
    searchPlaceholder: 'Search fee items…',
  }),
  invoices: cfg({
    resource: 'invoices', title: 'Invoices', singular: 'Invoice', group: 'Fees & Finance', permission: 'fees',
    columns: ['invoiceNumber', 'studentId', 'totalAmount', 'paidAmount', 'dueDate', 'status'],
    fields: [rel('studentId', 'Student', 'students', true), t('invoiceNumber', 'Invoice number'),
      num('totalAmount', 'Total amount'), num('paidAmount', 'Paid amount'), dt('issueDate', 'Issue date'),
      dt('dueDate', 'Due date'), sel('status', 'Status', ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'])],
    searchPlaceholder: 'Search invoices by number…',
    topLinks: [{ label: 'Generate Invoice / Record Payment', href: '/operations' }],
    printPath: (id) => `/print/invoice/${encodeURIComponent(id)}`,
  }),
  'invoice-items': cfg({
    resource: 'invoice-items', title: 'Invoice Items', singular: 'Invoice Item', group: 'Fees & Finance', permission: 'fees',
    columns: ['invoiceId', 'description', 'quantity', 'unitPrice', 'amount'],
    fields: [rel('invoiceId', 'Invoice', 'invoices', true), t('description', 'Description', true),
      num('quantity', 'Quantity'), num('unitPrice', 'Unit price'), num('amount', 'Amount')],
    searchPlaceholder: 'Search invoice items…',
  }),
  payments: cfg({
    resource: 'payments', title: 'Payments', singular: 'Payment', group: 'Fees & Finance', permission: 'fees',
    columns: ['invoiceId', 'amount', 'method', 'reference', 'status', 'paidAt'],
    fields: [rel('invoiceId', 'Invoice', 'invoices', true), num('amount', 'Amount', true),
      sel('method', 'Method', ['CASH', 'CARD', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'ONLINE'], true),
      t('reference', 'Reference'), t('idempotencyKey', 'Idempotency key (auto if blank)')],
    searchPlaceholder: 'Search payments…',
    actions: [
      { label: 'Refund', path: (id) => `/payments/${encodeURIComponent(id)}/refund`, promptField: 'reason', promptLabel: 'Refund reason', danger: true },
    ],
  }),
  refunds: cfg({
    resource: 'refunds', title: 'Refunds', singular: 'Refund', group: 'Fees & Finance', permission: 'fees',
    columns: ['paymentId', 'amount', 'reason', 'status'],
    fields: [rel('paymentId', 'Payment', 'payments', true), num('amount', 'Amount', true),
      area('reason', 'Reason'), sel('status', 'Status', ['PENDING', 'PROCESSED', 'REJECTED'])],
    searchPlaceholder: 'Search refunds…',
  }),
  expenses: cfg({
    resource: 'expenses', title: 'Expenses', singular: 'Expense', group: 'Fees & Finance', permission: 'expenses',
    columns: ['title', 'category', 'amount', 'date', 'paidTo'],
    fields: [t('title', 'Title', true), t('category', 'Category'), num('amount', 'Amount', true),
      dt('date', 'Date', true), t('paidTo', 'Paid to'), sel('method', 'Method', ['CASH', 'CARD', 'BANK_TRANSFER', 'UPI', 'CHEQUE']),
      area('description', 'Description')],
    searchPlaceholder: 'Search expenses…',
  }),
  payrolls: cfg({
    resource: 'payrolls', title: 'Payrolls', singular: 'Payroll', group: 'Staff & HR', permission: 'payroll',
    columns: ['month', 'year', 'totalAmount', 'status'],
    fields: [num('month', 'Month (1-12)', true), num('year', 'Year', true),
      num('totalAmount', 'Total amount'), sel('status', 'Status', ['DRAFT', 'PROCESSED', 'PAID'])],
    searchPlaceholder: 'Search payrolls…',
    topLinks: [{ label: 'Generate Payroll', href: '/operations' }],
  }),
  payslips: cfg({
    resource: 'payslips', title: 'Payslips', singular: 'Payslip', group: 'Staff & HR', permission: 'payroll',
    columns: ['payrollId', 'employeeId', 'basicSalary', 'allowances', 'deductions', 'netSalary'],
    fields: [rel('payrollId', 'Payroll', 'payrolls', true), rel('employeeId', 'Employee', 'employees', true),
      num('basicSalary', 'Basic salary'), num('allowances', 'Allowances'), num('deductions', 'Deductions'),
      num('netSalary', 'Net salary')],
    searchPlaceholder: 'Search payslips…',
  }),
  homework: cfg({
    resource: 'homework', title: 'Homework', singular: 'Homework', group: 'Homework & Assignments', permission: 'homework',
    columns: ['title', 'classId', 'subjectId', 'dueDate'],
    fields: [t('title', 'Title', true), area('description', 'Description'),
      rel('classId', 'Class', 'classes', true), rel('sectionId', 'Section', 'sections'),
      rel('subjectId', 'Subject', 'subjects'), rel('teacherId', 'Teacher', 'teachers'),
      dt('assignedDate', 'Assigned date'), dt('dueDate', 'Due date')],
    searchPlaceholder: 'Search homework…',
  }),
  assignments: cfg({
    resource: 'assignments', title: 'Assignments', singular: 'Assignment', group: 'Homework & Assignments', permission: 'assignments',
    columns: ['title', 'classId', 'subjectId', 'dueDate', 'maxMarks'],
    fields: [t('title', 'Title', true), area('description', 'Description'),
      rel('classId', 'Class', 'classes', true), rel('subjectId', 'Subject', 'subjects'),
      rel('teacherId', 'Teacher', 'teachers'), dt('dueDate', 'Due date'), num('maxMarks', 'Maximum marks')],
    searchPlaceholder: 'Search assignments…',
  }),
  submissions: cfg({
    resource: 'submissions', title: 'Submissions', singular: 'Submission', group: 'Homework & Assignments', permission: 'assignments',
    columns: ['assignmentId', 'studentId', 'submittedAt', 'marks', 'status'],
    fields: [rel('assignmentId', 'Assignment', 'assignments', true), rel('studentId', 'Student', 'students', true),
      area('content', 'Content'), t('attachmentUrl', 'Attachment URL'), num('marks', 'Marks'),
      area('feedback', 'Feedback'), sel('status', 'Status', ['SUBMITTED', 'GRADED', 'LATE'])],
    searchPlaceholder: 'Search submissions…',
    actions: [
      { label: 'Grade', path: (id) => `/submissions/${encodeURIComponent(id)}/grade`, promptField: 'feedback', promptLabel: 'Feedback (marks can be set via Edit)' },
    ],
  }),
  announcements: cfg({
    resource: 'announcements', title: 'Announcements', singular: 'Announcement', group: 'Communication', permission: 'announcements',
    columns: ['title', 'audience', 'status', 'publishedAt'],
    fields: [t('title', 'Title', true), area('content', 'Content'),
      sel('audience', 'Audience', ['ALL', 'STUDENTS', 'PARENTS', 'TEACHERS', 'STAFF']),
      sel('status', 'Status', ['DRAFT', 'PUBLISHED'])],
    searchPlaceholder: 'Search announcements…',
    actions: [
      { label: 'Publish', path: (id) => `/announcements/${encodeURIComponent(id)}/publish`, confirm: 'Publish this announcement and notify the audience?' },
    ],
  }),
  notifications: cfg({
    resource: 'notifications', title: 'Notifications', singular: 'Notification', group: 'Communication', permission: 'notifications',
    columns: ['title', 'userId', 'type', 'isRead', 'createdAt'],
    fields: [t('title', 'Title', true), area('message', 'Message'), rel('userId', 'User', 'users'),
      t('type', 'Type'), chk('isRead', 'Read')],
    searchPlaceholder: 'Search notifications…',
  }),
  books: cfg({
    resource: 'books', title: 'Books', singular: 'Book', group: 'Library', permission: 'library',
    columns: ['title', 'author', 'isbn', 'category', 'totalCopies'],
    fields: [t('title', 'Title', true), t('author', 'Author'), t('isbn', 'ISBN'), t('publisher', 'Publisher'),
      t('category', 'Category'), num('totalCopies', 'Total copies'), t('shelfLocation', 'Shelf location')],
    searchPlaceholder: 'Search books by title, author or ISBN…',
  }),
  'book-copies': cfg({
    resource: 'book-copies', title: 'Book Copies', singular: 'Book Copy', group: 'Library', permission: 'library',
    columns: ['bookId', 'barcode', 'status', 'condition'],
    fields: [rel('bookId', 'Book', 'books', true), t('barcode', 'Barcode', true),
      sel('status', 'Status', ['AVAILABLE', 'ISSUED', 'LOST', 'DAMAGED']), t('condition', 'Condition')],
    searchPlaceholder: 'Search book copies by barcode…',
  }),
  'book-issues': cfg({
    resource: 'book-issues', title: 'Book Issues', singular: 'Book Issue', group: 'Library', permission: 'library',
    columns: ['bookCopyId', 'studentId', 'employeeId', 'issuedAt', 'dueDate', 'returnedAt', 'status'],
    fields: [rel('bookCopyId', 'Book copy', 'book-copies', true), rel('studentId', 'Student', 'students'),
      rel('employeeId', 'Employee', 'employees'), dt('dueDate', 'Due date')],
    searchPlaceholder: 'Search book issues…',
    topLinks: [{ label: 'Issue a Book', href: '/operations' }],
    actions: [
      { label: 'Return', path: (id) => `/book-issues/${encodeURIComponent(id)}/return`, confirm: 'Mark this book as returned?' },
    ],
  }),
  vehicles: cfg({
    resource: 'vehicles', title: 'Vehicles', singular: 'Vehicle', group: 'Transport', permission: 'transport',
    columns: ['registrationNumber', 'type', 'capacity', 'status'],
    fields: [t('registrationNumber', 'Registration number', true),
      sel('type', 'Type', ['BUS', 'VAN', 'CAR']), num('capacity', 'Capacity'),
      t('model', 'Model'), sel('status', 'Status', ['ACTIVE', 'MAINTENANCE', 'INACTIVE'])],
    searchPlaceholder: 'Search vehicles…',
  }),
  drivers: cfg({
    resource: 'drivers', title: 'Drivers', singular: 'Driver', group: 'Transport', permission: 'transport',
    columns: ['firstName', 'lastName', 'phone', 'licenseNumber', 'status'],
    fields: [t('firstName', 'First name', true), t('lastName', 'Last name', true), tel('phone', 'Phone'),
      t('licenseNumber', 'License number'), dt('licenseExpiry', 'License expiry'), sel('status', 'Status', ACTIVE)],
    searchPlaceholder: 'Search drivers…',
  }),
  routes: cfg({
    resource: 'routes', title: 'Routes', singular: 'Route', group: 'Transport', permission: 'transport',
    columns: ['name', 'code', 'vehicleId', 'driverId'],
    fields: [t('name', 'Name', true), t('code', 'Code'), rel('vehicleId', 'Vehicle', 'vehicles'),
      rel('driverId', 'Driver', 'drivers'), area('description', 'Description')],
    searchPlaceholder: 'Search routes…',
  }),
  'route-stops': cfg({
    resource: 'route-stops', title: 'Route Stops', singular: 'Route Stop', group: 'Transport', permission: 'transport',
    columns: ['routeId', 'name', 'sequence', 'pickupTime', 'dropTime'],
    fields: [rel('routeId', 'Route', 'routes', true), t('name', 'Stop name', true),
      num('sequence', 'Sequence'), t('pickupTime', 'Pickup time (HH:mm)'), t('dropTime', 'Drop time (HH:mm)'),
      area('address', 'Address')],
    searchPlaceholder: 'Search route stops…',
  }),
  'transport-allocations': cfg({
    resource: 'transport-allocations', title: 'Transport Allocations', singular: 'Transport Allocation', group: 'Transport', permission: 'transport',
    columns: ['studentId', 'routeId', 'routeStopId', 'status'],
    fields: [rel('studentId', 'Student', 'students', true), rel('routeId', 'Route', 'routes', true),
      rel('routeStopId', 'Route stop', 'route-stops'), dt('startDate', 'Start date'),
      sel('status', 'Status', ACTIVE)],
    searchPlaceholder: 'Search transport allocations…',
  }),
  assets: cfg({
    resource: 'assets', title: 'Assets', singular: 'Asset', group: 'Inventory & Assets', permission: 'inventory',
    columns: ['name', 'code', 'category', 'location', 'status'],
    fields: [t('name', 'Name', true), t('code', 'Code'), t('category', 'Category'), t('location', 'Location'),
      num('purchaseCost', 'Purchase cost'), dt('purchaseDate', 'Purchase date'),
      sel('status', 'Status', ['ACTIVE', 'MAINTENANCE', 'DISPOSED'])],
    searchPlaceholder: 'Search assets…',
  }),
  'inventory-items': cfg({
    resource: 'inventory-items', title: 'Inventory Items', singular: 'Inventory Item', group: 'Inventory & Assets', permission: 'inventory',
    columns: ['name', 'sku', 'category', 'quantity', 'unit', 'reorderLevel'],
    fields: [t('name', 'Name', true), t('sku', 'SKU'), t('category', 'Category'),
      num('quantity', 'Quantity'), t('unit', 'Unit'), num('reorderLevel', 'Reorder level'),
      num('unitCost', 'Unit cost')],
    searchPlaceholder: 'Search inventory items…',
  }),
  'stock-movements': cfg({
    resource: 'stock-movements', title: 'Stock Movements', singular: 'Stock Movement', group: 'Inventory & Assets', permission: 'inventory',
    columns: ['inventoryItemId', 'type', 'quantity', 'date', 'reference'],
    fields: [rel('inventoryItemId', 'Inventory item', 'inventory-items', true),
      sel('type', 'Type', ['IN', 'OUT', 'ADJUSTMENT'], true), num('quantity', 'Quantity', true),
      dt('date', 'Date'), t('reference', 'Reference'), area('notes', 'Notes')],
    searchPlaceholder: 'Search stock movements…',
  }),
  suppliers: cfg({
    resource: 'suppliers', title: 'Suppliers', singular: 'Supplier', group: 'Inventory & Assets', permission: 'inventory',
    columns: ['name', 'contactPerson', 'email', 'phone'],
    fields: [t('name', 'Name', true), t('contactPerson', 'Contact person'), em('email', 'Email'),
      tel('phone', 'Phone'), area('address', 'Address')],
    searchPlaceholder: 'Search suppliers…',
  }),
  'purchase-records': cfg({
    resource: 'purchase-records', title: 'Purchase Records', singular: 'Purchase Record', group: 'Inventory & Assets', permission: 'inventory',
    columns: ['supplierId', 'inventoryItemId', 'quantity', 'unitCost', 'totalCost', 'date'],
    fields: [rel('supplierId', 'Supplier', 'suppliers', true),
      rel('inventoryItemId', 'Inventory item', 'inventory-items'), num('quantity', 'Quantity'),
      num('unitCost', 'Unit cost'), num('totalCost', 'Total cost'), dt('date', 'Date'),
      t('invoiceNumber', 'Invoice number')],
    searchPlaceholder: 'Search purchase records…',
  }),
  certificates: cfg({
    resource: 'certificates', title: 'Certificates', singular: 'Certificate', group: 'Certificates', permission: 'certificates',
    columns: ['certificateNumber', 'studentId', 'type', 'issuedAt'],
    fields: [rel('studentId', 'Student', 'students', true),
      sel('type', 'Type', ['BONAFIDE', 'TRANSFER', 'CHARACTER', 'ACHIEVEMENT', 'COMPLETION', 'OTHER'], true),
      rel('templateId', 'Template', 'certificate-templates'), t('certificateNumber', 'Certificate number')],
    searchPlaceholder: 'Search certificates…',
    topLinks: [{ label: 'Issue Certificate', href: '/operations' }],
    printPath: (id) => `/print/certificate/${encodeURIComponent(id)}`,
  }),
  'certificate-templates': cfg({
    resource: 'certificate-templates', title: 'Certificate Templates', singular: 'Certificate Template', group: 'Certificates', permission: 'certificates',
    columns: ['name', 'type'],
    fields: [t('name', 'Name', true), t('type', 'Type'), area('content', 'Content / body text')],
    searchPlaceholder: 'Search certificate templates…',
  }),
  admissions: cfg({
    resource: 'admissions', title: 'Admissions', singular: 'Admission', group: 'Admissions', permission: 'admissions',
    columns: ['firstName', 'lastName', 'classId', 'status', 'appliedAt'],
    fields: [t('firstName', 'First name', true), t('lastName', 'Last name', true),
      dt('dateOfBirth', 'Date of birth'), sel('gender', 'Gender', GENDER),
      rel('classId', 'Class applied for', 'classes'), t('parentName', 'Parent name'),
      em('parentEmail', 'Parent email'), tel('parentPhone', 'Parent phone'),
      t('previousSchool', 'Previous school'), sel('status', 'Status', ['PENDING', 'APPROVED', 'REJECTED', 'WAITLISTED']),
      area('notes', 'Notes')],
    searchPlaceholder: 'Search admissions by applicant name…',
    actions: [
      { label: 'Approve', path: (id) => `/admissions/${encodeURIComponent(id)}/approve`, confirm: 'Approve this admission?' },
      { label: 'Reject', path: (id) => `/admissions/${encodeURIComponent(id)}/reject`, promptField: 'reason', promptLabel: 'Reason for rejection', danger: true },
    ],
  }),
  enquiries: cfg({
    resource: 'enquiries', title: 'Enquiries', singular: 'Enquiry', group: 'Admissions', permission: 'admissions',
    columns: ['name', 'email', 'phone', 'subject', 'status'],
    fields: [t('name', 'Name', true), em('email', 'Email'), tel('phone', 'Phone'),
      t('subject', 'Subject'), area('message', 'Message'),
      sel('status', 'Status', ['NEW', 'CONTACTED', 'CLOSED'])],
    searchPlaceholder: 'Search enquiries…',
  }),
  visitors: cfg({
    resource: 'visitors', title: 'Visitors', singular: 'Visitor', group: 'Admissions', permission: 'visitors',
    columns: ['name', 'phone', 'purpose', 'checkInAt', 'checkOutAt'],
    fields: [t('name', 'Name', true), tel('phone', 'Phone'), t('purpose', 'Purpose'),
      t('visitingPerson', 'Visiting (person/department)'), t('idProofType', 'ID proof type')],
    searchPlaceholder: 'Search visitors…',
  }),
  documents: cfg({
    resource: 'documents', title: 'Documents', singular: 'Document', group: 'Communication', permission: 'documents',
    columns: ['name', 'type', 'studentId', 'createdAt'],
    fields: [t('name', 'Name', true), t('type', 'Type'), t('url', 'URL'),
      rel('studentId', 'Student', 'students'), rel('employeeId', 'Employee', 'employees')],
    searchPlaceholder: 'Search documents…',
  }),
  'audit-logs': cfg({
    resource: 'audit-logs', title: 'Audit Logs', singular: 'Audit Log', group: 'Administration', permission: 'audit',
    columns: ['userId', 'action', 'entity', 'entityId', 'createdAt'],
    fields: [t('action', 'Action'), t('entity', 'Entity')],
    searchPlaceholder: 'Search audit logs…',
    readOnly: true,
  }),
  'lesson-plans': cfg({
    resource: 'lesson-plans', title: 'Lesson Plans', singular: 'Lesson Plan', group: 'Academics', permission: 'academics',
    columns: ['title', 'classId', 'subjectId', 'teacherId', 'date'],
    fields: [t('title', 'Title', true), rel('classId', 'Class', 'classes', true),
      rel('subjectId', 'Subject', 'subjects'), rel('teacherId', 'Teacher', 'teachers'),
      dt('date', 'Date'), area('objectives', 'Objectives'), area('content', 'Content')],
    searchPlaceholder: 'Search lesson plans…',
  }),
  syllabus: cfg({
    resource: 'syllabus', title: 'Syllabus', singular: 'Syllabus Entry', group: 'Academics', permission: 'academics',
    columns: ['title', 'classId', 'subjectId', 'termId'],
    fields: [t('title', 'Title', true), rel('classId', 'Class', 'classes', true),
      rel('subjectId', 'Subject', 'subjects'), rel('termId', 'Term', 'terms'), area('content', 'Content')],
    searchPlaceholder: 'Search syllabus…',
  }),
  events: cfg({
    resource: 'events', title: 'Events', singular: 'Event', group: 'Communication', permission: 'events',
    columns: ['title', 'type', 'startDate', 'endDate', 'location'],
    fields: [t('title', 'Title', true), area('description', 'Description'),
      sel('type', 'Type', ['HOLIDAY', 'EXAM', 'SPORTS', 'CULTURAL', 'MEETING', 'OTHER']),
      dt('startDate', 'Start date', true), dt('endDate', 'End date'), t('location', 'Location')],
    searchPlaceholder: 'Search events…',
  }),
};

export const RESOURCE_LIST = Object.values(RESOURCES);

export const NAV_GROUP_ORDER = [
  'Admissions', 'Students & Parents', 'Academics', 'Attendance', 'Timetable',
  'Examinations', 'Fees & Finance', 'Homework & Assignments', 'Staff & HR',
  'Library', 'Transport', 'Communication', 'Inventory & Assets', 'Certificates',
  'Administration',
];

/** Human label for a record, used in relation selects and cells. */
export function recordLabel(row: Record<string, unknown>): string {
  const s = (k: string) => (typeof row[k] === 'string' && row[k] ? (row[k] as string) : '');
  const full = [s('firstName'), s('lastName')].filter(Boolean).join(' ');
  return (
    s('name') || s('title') || full || s('invoiceNumber') || s('certificateNumber') ||
    s('admissionNumber') || s('registrationNumber') || s('barcode') || s('email') ||
    s('code') || String(row.id ?? '').slice(0, 8) || '—'
  );
}

export function humanize(key: string): string {
  return key
    .replace(/Id$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
