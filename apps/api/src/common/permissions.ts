export const RESOURCES = [
  'schools','academic-years','terms','users','roles','permissions','students','parents','parent-students','teachers','employees','departments','classes','sections','subjects','class-subjects','enrollments','attendance','staff-attendance','leave-requests','timetables','timetable-entries','examinations','exam-schedules','marks','results','grade-scales','fee-structures','fee-items','invoices','invoice-items','payments','refunds','expenses','payrolls','payslips','homework','assignments','submissions','announcements','notifications','books','book-copies','book-issues','vehicles','drivers','routes','route-stops','transport-allocations','assets','inventory-items','stock-movements','suppliers','purchase-records','certificates','certificate-templates','admissions','enquiries','visitors','documents','audit-logs','lesson-plans','syllabus','events',
] as const;

export const SPECIAL_PERMISSIONS = [
  'dashboard.read','reports.read','fees.collect','fees.refund','attendance.mark','marks.enter','results.compute',
  'admissions.approve','leave.approve','library.issue','library.return','transport.allocate','announcements.publish',
  'certificates.issue','payroll.generate','documents.upload','me.read',
];

export const ALL_PERMISSIONS: string[] = [
  ...RESOURCES.flatMap((r) => [`${r}.read`, `${r}.create`, `${r}.update`, `${r}.delete`]),
  ...SPECIAL_PERMISSIONS,
];

export const ROLES = [
  'SUPER_ADMIN','PRINCIPAL','VICE_PRINCIPAL','SCHOOL_ADMIN','ACCOUNTANT','TEACHER','HR_MANAGER','LIBRARIAN','TRANSPORT_MANAGER','RECEPTIONIST','STUDENT','PARENT',
] as const;

const crud = (rs: string[]) => rs.flatMap((r) => [`${r}.read`, `${r}.create`, `${r}.update`, `${r}.delete`]);
const read = (rs: string[]) => rs.map((r) => `${r}.read`);
const academic = ['students','parents','teachers','classes','sections','subjects','class-subjects','enrollments','attendance','timetables','timetable-entries','examinations','exam-schedules','marks','results','grade-scales','homework','assignments','submissions','announcements','lesson-plans','syllabus','events','departments','academic-years','terms'];
const finance = ['fee-structures','fee-items','invoices','invoice-items','payments','refunds','expenses','payrolls','payslips'];

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  SUPER_ADMIN: ['*'],
  PRINCIPAL: [...crud(academic), ...read(finance), ...read(['employees','books','vehicles','routes','admissions','enquiries','certificates','audit-logs','reports'.slice(0,0)+'students']), 'dashboard.read','reports.read','admissions.approve','leave.approve','results.compute','announcements.publish','certificates.issue','documents.upload','me.read', ...crud(['leave-requests','staff-attendance','announcements','certificates','certificate-templates','documents','notifications'])],
  VICE_PRINCIPAL: [...crud(academic), ...read(finance), 'dashboard.read','reports.read','admissions.approve','leave.approve','results.compute','announcements.publish','documents.upload','me.read', ...crud(['leave-requests','announcements','documents','notifications']), ...read(['employees','admissions','enquiries','certificates'])],
  // roles/permissions are read-only below SUPER_ADMIN: renaming or editing a
  // role is privilege escalation (enforced again in ResourcesService).
  SCHOOL_ADMIN: [...crud([...academic,'users','parents','parent-students','employees','admissions','enquiries','visitors','documents','notifications','events','assets','inventory-items','stock-movements','suppliers','purchase-records','certificates','certificate-templates','leave-requests','staff-attendance']), ...read(['roles','permissions']), ...read(finance), 'dashboard.read','reports.read','admissions.approve','leave.approve','announcements.publish','certificates.issue','documents.upload','me.read'],
  ACCOUNTANT: [...crud(finance), ...read(['students','classes','sections','employees','teachers','departments','suppliers','purchase-records','assets']), 'dashboard.read','reports.read','fees.collect','fees.refund','payroll.generate','documents.upload','me.read', ...crud(['notifications'])],
  TEACHER: [...read(['students','classes','sections','subjects','class-subjects','enrollments','timetables','timetable-entries','examinations','exam-schedules','grade-scales','announcements','events','departments','books']), ...crud(['attendance','homework','assignments','submissions','marks','lesson-plans','syllabus','leave-requests']), ...read(['results']), 'dashboard.read','attendance.mark','marks.enter','results.compute','documents.upload','me.read', ...crud(['notifications'])],
  HR_MANAGER: [...crud(['employees','teachers','departments','staff-attendance','leave-requests','payrolls','payslips','documents','notifications']), ...read(['users','announcements','events']), 'dashboard.read','reports.read','leave.approve','payroll.generate','documents.upload','me.read'],
  LIBRARIAN: [...crud(['books','book-copies','book-issues','notifications']), ...read(['students','employees','teachers','announcements']), 'dashboard.read','reports.read','library.issue','library.return','me.read'],
  TRANSPORT_MANAGER: [...crud(['vehicles','drivers','routes','route-stops','transport-allocations','notifications']), ...read(['students','classes','sections','announcements']), 'dashboard.read','reports.read','transport.allocate','me.read'],
  RECEPTIONIST: [...crud(['enquiries','visitors','admissions','notifications','documents']), ...read(['students','parents','classes','sections','announcements','events']), 'dashboard.read','documents.upload','me.read'],
  STUDENT: ['me.read','dashboard.read', ...read(['announcements','homework','assignments','timetables','timetable-entries','results','notifications','events','books']), 'submissions.create','leave-requests.create','leave-requests.read'],
  PARENT: ['me.read','dashboard.read','payments.create','fees.collect', ...read(['announcements','homework','assignments','results','invoices','payments','notifications','events']), 'leave-requests.create','leave-requests.read'],
};
