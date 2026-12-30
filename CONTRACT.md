# Internal build contract (all builders follow this)

Monorepo root: ~/workspace/school-management-erp
- apps/api  NestJS 11 + Prisma 6 + PostgreSQL. Port 4000. Base path /api/v1. Swagger /api/docs.
- apps/web  Next.js 15.5 App Router + React 19 + TS strict + Tailwind 4. Port 3000.
- apps/mobile Expo (SDK 54) React Native + TS.
- packages/shared TS types/constants (no build step needed; source imported via relative/workspace).

## API conventions
- Auth: POST /api/v1/auth/login {email,password} -> {user:{id,email,firstName,lastName,role,permissions[],schoolId,mustChangePassword}, accessToken} + httpOnly cookies access_token & refresh_token. POST /auth/refresh, POST /auth/logout, GET /auth/me, POST /auth/change-password {currentPassword,newPassword}.
- Bearer token also accepted (mobile).
- Errors: {statusCode, message, error, timestamp, path} standardized.
- Lists: GET /api/v1/<resource>?search=&page=1&pageSize=20&sortBy=createdAt&sortDir=desc&<field>=<value>
  -> {data:[], total, page, pageSize, totalPages}
- CRUD: POST /<resource>, GET /<resource>/:id, PATCH /<resource>/:id, DELETE /<resource>/:id (soft delete where model has deletedAt, else hard).
- Resources (kebab): schools, academic-years, terms, users, roles, permissions, students, parents, parent-students, teachers, employees, departments, classes, sections, subjects, class-subjects, enrollments, attendance, staff-attendance, leave-requests, timetables, timetable-entries, examinations, exam-schedules, marks, results, grade-scales, fee-structures, fee-items, invoices, invoice-items, payments, refunds, expenses, payrolls, payslips, homework, assignments, submissions, announcements, notifications, books, book-copies, book-issues, vehicles, drivers, routes, route-stops, transport-allocations, assets, inventory-items, stock-movements, suppliers, purchase-records, certificates, certificate-templates, admissions, enquiries, visitors, documents, audit-logs, lesson-plans, syllabus, events
- Workflows:
  POST /admissions/:id/approve, /admissions/:id/reject {reason}
  POST /attendance/bulk {date, classId, sectionId, records:[{studentId,status,remarks}]}
  GET /attendance/summary?date=
  POST /leave-requests/:id/approve, /reject
  POST /examinations/:id/marks/bulk {records:[{studentId,subjectId,marksObtained}]}
  POST /examinations/:id/compute-results
  GET /students/:id/report-card?examinationId=
  POST /invoices/generate {studentId, feeStructureId, dueDate}
  POST /payments {invoiceId, amount, method, idempotencyKey, reference?} (idempotent)
  POST /payments/:id/refund {amount, reason}
  POST /timetable-entries/check-conflict {..} and create returns 409 on conflict
  POST /assignments/:id/submit {studentId, content, attachmentUrl?}
  POST /submissions/:id/grade {marks, feedback}
  POST /book-issues/issue {bookCopyId, studentId?/employeeId?, dueDate}
  POST /book-issues/:id/return
  POST /transport-allocations (capacity check)
  POST /announcements/:id/publish -> creates notifications
  POST /certificates/issue {studentId,type,templateId?} unique number
  GET /certificates/verify/:number (public)
  POST /payrolls/generate {month, year}
  GET /dashboard/stats
  GET /reports/:type?format=csv|json (students, attendance, fees, expenses, payroll, transport, staff, examinations, library)
  GET /health, GET /health/ready
  POST /documents/upload (multipart, MIME/size validation)
  Parent/student scoped: GET /me/children, GET /me/attendance, /me/timetable, /me/homework, /me/results, /me/fees, /me/notifications
- Permissions: strings like students.read, students.create, students.update, students.delete, fees.collect, etc. Backend guard enforces. SuperAdmin has *.
- Roles: SUPER_ADMIN, PRINCIPAL, VICE_PRINCIPAL, SCHOOL_ADMIN, ACCOUNTANT, TEACHER, HR_MANAGER, LIBRARIAN, TRANSPORT_MANAGER, RECEPTIONIST, STUDENT, PARENT
- Demo seed password: ChangeMe@123 (mustChangePassword=true). Emails: admin@school.local, principal@, viceprincipal@, schooladmin@, accountant@, teacher@, hr@, librarian@, transport@, receptionist@, student@, parent@ (all @school.local)
- School seed: "Greenwood International School", currency INR, timezone Asia/Kolkata.

## Web conventions
- API base: NEXT_PUBLIC_API_URL default http://localhost:4000/api/v1. Use fetch with credentials:'include' + bearer from localStorage fallback? Prefer cookie + also store accessToken in memory/localStorage for simplicity but note. Use credentials include.
- Login page /login. App shell with sidebar filtered by permissions. Dashboard /. Generic resource screens /<resource> driven by config (fields, columns). Print views: /print/invoice/[id], /print/report-card/[studentId], /print/certificate/[id], /print/timetable/[classId].
- English UI only. Loading/empty/error states. Search + pagination.

## Mobile conventions
- EXPO_PUBLIC_API_URL default http://localhost:4000/api/v1. SecureStore for token (fallback AsyncStorage/memory on web). Screens: Login, Home (role-based), Attendance, Timetable, Homework, Results, Fees, Notifications, Profile, child selector for parent. Uses /me/* endpoints.

## Versions (pin known-stable)
next 15.5.x, react 19.1/19.2, @nestjs/* 11.x, prisma/@prisma/client 6.x, typescript 5.8/5.9, tailwindcss 4.x, expo ~54, react-native 0.81.
Check exact available patch versions via npm view if install fails.
