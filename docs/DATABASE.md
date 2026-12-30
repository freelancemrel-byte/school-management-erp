# Database

PostgreSQL 16 via Prisma 6 (`apps/api/prisma/schema.prisma`). The schema in
code is authoritative; this document explains the model, the invariants, and
how to evolve it safely.

## 1. Entity-relationship diagram (core)

```mermaid
erDiagram
    SCHOOL ||--o{ USER : "has"
    SCHOOL ||--o{ ACADEMIC_YEAR : "has"
    ACADEMIC_YEAR ||--o{ TERM : "has"
    SCHOOL ||--o{ CLASS : "has"
    CLASS ||--o{ SECTION : "has"
    SCHOOL ||--o{ SUBJECT : "has"
    CLASS ||--o{ CLASS_SUBJECT : "offers"
    SUBJECT ||--o{ CLASS_SUBJECT : "in"
    USER ||--o| STUDENT : "login for"
    USER ||--o| PARENT : "login for"
    USER ||--o| EMPLOYEE : "login for"
    PARENT ||--o{ PARENT_STUDENT : "links"
    STUDENT ||--o{ PARENT_STUDENT : "linked by"
    STUDENT ||--o{ ENROLLMENT : "enrolled via"
    CLASS ||--o{ ENROLLMENT : "contains"
    SECTION ||--o{ ENROLLMENT : "contains"
    ACADEMIC_YEAR ||--o{ ENROLLMENT : "in"
    STUDENT ||--o{ ATTENDANCE : "marked in"
    EMPLOYEE ||--o{ STAFF_ATTENDANCE : "marked in"
    EMPLOYEE ||--o{ LEAVE_REQUEST : "requests"
    EXAMINATION ||--o{ EXAM_SCHEDULE : "scheduled as"
    EXAMINATION ||--o{ MARK : "has"
    STUDENT ||--o{ MARK : "scored"
    SUBJECT ||--o{ MARK : "for"
    EXAMINATION ||--o{ RESULT : "produces"
    STUDENT ||--o{ RESULT : "receives"
    FEE_STRUCTURE ||--o{ FEE_ITEM : "contains"
    STUDENT ||--o{ INVOICE : "billed"
    FEE_STRUCTURE ||--o{ INVOICE : "generated from"
    INVOICE ||--o{ INVOICE_ITEM : "contains"
    INVOICE ||--o{ PAYMENT : "paid by"
    PAYMENT ||--o{ REFUND : "refunded via"
    EMPLOYEE ||--o{ PAYSLIP : "paid via"
    PAYROLL ||--o{ PAYSLIP : "contains"
    CLASS ||--o{ TIMETABLE_ENTRY : "scheduled"
    EMPLOYEE ||--o{ TIMETABLE_ENTRY : "teaches"
    SUBJECT ||--o{ TIMETABLE_ENTRY : "for"
    STUDENT ||--o{ SUBMISSION : "submits"
    ASSIGNMENT ||--o{ SUBMISSION : "receives"
    BOOK ||--o{ BOOK_COPY : "copied as"
    BOOK_COPY ||--o{ BOOK_ISSUE : "issued via"
    STUDENT ||--o{ BOOK_ISSUE : "borrows"
    VEHICLE ||--o{ ROUTE : "runs"
    ROUTE ||--o{ ROUTE_STOP : "stops at"
    ROUTE ||--o{ TRANSPORT_ALLOCATION : "carries"
    STUDENT ||--o{ TRANSPORT_ALLOCATION : "allocated"
    STUDENT ||--o{ CERTIFICATE : "awarded"
    CERTIFICATE_TEMPLATE ||--o{ CERTIFICATE : "rendered from"
    ANNOUNCEMENT ||--o{ NOTIFICATION : "fans out to"
    USER ||--o{ NOTIFICATION : "receives"
    ADMISSION }o--|| SCHOOL : "applied to"
    USER ||--o{ AUDIT_LOG : "acts in"
```

Every tenant-owned entity also has `schoolId → SCHOOL` (omitted above for
readability except where it is the only link).

## 2. Entity catalogue

| Group | Entities (API resource in brackets) |
|---|---|
| Tenancy & identity | School [`schools`], User [`users`], Role [`roles`], Permission [`permissions`], AuditLog [`audit-logs`], Document [`documents`] |
| Academics structure | AcademicYear [`academic-years`], Term [`terms`], Class [`classes`], Section [`sections`], Subject [`subjects`], ClassSubject [`class-subjects`], LessonPlan [`lesson-plans`], Syllabus [`syllabus`], Event [`events`] |
| People | Student [`students`], Parent [`parents`], ParentStudent [`parent-students`], Teacher [`teachers`], Employee [`employees`], Department [`departments`], Enrollment [`enrollments`] |
| Admissions | Admission [`admissions`], Enquiry [`enquiries`], Visitor [`visitors`] |
| Attendance & leave | Attendance [`attendance`], StaffAttendance [`staff-attendance`], LeaveRequest [`leave-requests`] |
| Exams | Examination [`examinations`], ExamSchedule [`exam-schedules`], Mark [`marks`], Result [`results`], GradeScale [`grade-scales`] |
| Fees & finance | FeeStructure [`fee-structures`], FeeItem [`fee-items`], Invoice [`invoices`], InvoiceItem [`invoice-items`], Payment [`payments`], Refund [`refunds`], Expense [`expenses`] |
| Timetable | Timetable [`timetables`], TimetableEntry [`timetable-entries`] |
| Homework | Homework [`homework`], Assignment [`assignments`], Submission [`submissions`] |
| HR & payroll | Payroll [`payrolls`], Payslip [`payslips`] (plus Employee/Department above) |
| Library | Book [`books`], BookCopy [`book-copies`], BookIssue [`book-issues`] |
| Transport | Vehicle [`vehicles`], Driver [`drivers`], Route [`routes`], RouteStop [`route-stops`], TransportAllocation [`transport-allocations`] |
| Communication | Announcement [`announcements`], Notification [`notifications`] |
| Inventory | Asset [`assets`], InventoryItem [`inventory-items`], StockMovement [`stock-movements`], Supplier [`suppliers`], PurchaseRecord [`purchase-records`] |
| Certificates | Certificate [`certificates`], CertificateTemplate [`certificate-templates`] |

## 3. Conventions & invariants

- **Primary keys:** UUID (or cuid) strings — safe to expose, no sequence
  leakage across tenants.
- **Tenancy:** `schoolId` on every tenant-owned table, indexed, and part of
  tenant-scoped unique constraints (admission no., certificate no., employee
  code, book-copy barcode, …).
- **Timestamps:** `createdAt` / `updatedAt` on every table (UTC in storage;
  school timezone — seed `Asia/Kolkata` — applied at presentation).
- **Soft delete:** `deletedAt` (nullable) on records that are history
  (students, employees, invoices, …). `DELETE` sets `deletedAt`; default
  queries exclude soft-deleted rows. Pure join/config rows may hard-delete.
  Financial rows (payments, refunds, payslips) are never deleted — correct
  them with reversing entries (refund/adjustment), not deletion.
- **Money:** Prisma `Decimal` (PostgreSQL `numeric`), never `Float`.
  Currency lives on the school (seed `INR`); amounts are stored in major
  units with 2dp. Invoice totals are computed server-side from items;
  `amountPaid`/`balance` derive from payments minus refunds.
- **Idempotency:** `Payment.idempotencyKey` is unique (per school). Replaying
  the same key returns the original payment instead of double-charging.
- **Status fields:** string enums (`PRESENT/ABSENT/LATE/LEAVE`,
  `PENDING/APPROVED/REJECTED`, invoice `UNPAID/PARTIAL/PAID/OVERDUE`, …)
  validated in DTOs and mirrored in `packages/shared`.
- **Referential actions:** restrict deletes of referenced master data
  (class with enrolments, subject with marks); cascade only within an
  aggregate (invoice → invoice items, announcement → notifications).

## 4. Indexing strategy

Baseline indexes (verify in `schema.prisma`; add as query patterns emerge):

| Pattern | Index |
|---|---|
| Every tenant query | `(schoolId)` and composites below starting with `schoolId` |
| Student lists/search | `(schoolId, classId/section via enrolment)`, `(schoolId, admissionNumber)` unique, name trigram if search slows |
| Attendance | `(schoolId, date, classId, sectionId)`, unique `(studentId, date)` |
| Marks/results | `(examinationId, studentId)`, `(examinationId, subjectId)` |
| Invoices/payments | `(schoolId, studentId, status)`, `(schoolId, dueDate, status)`, unique `(schoolId, idempotencyKey)` on payments |
| Timetable conflicts | `(schoolId, dayOfWeek, startTime)` + teacher/class/room lookups |
| Notifications | `(userId, isRead, createdAt)` |
| Audit log | `(schoolId, createdAt)`, `(entity, entityId)`, `(userId, createdAt)` |
| Library | unique barcode on book copies; `(bookCopyId, returnedAt)` for open issues |
| Soft-delete filter | Partial indexes `WHERE deletedAt IS NULL` on hot tables if needed |

Use `EXPLAIN ANALYZE` on real data before adding more; every index taxes writes.

## 5. Migrations

```bash
cd apps/api
npx prisma migrate dev --name <change>   # local: create + apply migration
npx prisma migrate deploy                # CI/production: apply pending only
npx prisma validate                      # schema sanity (runs in CI)
npm run db:seed                          # demo school, roles, permissions, users
```

Rules:

1. Migrations are committed and immutable once merged — fix forward with a
   new migration, never edit an applied one.
2. Expand → migrate → contract for breaking changes (add nullable column,
   backfill, then enforce) so old and new API versions can run side by side
   during rolling deploys.
3. Destructive changes (drop column/table) need a backup taken first and a
   note in `docs/CHANGELOG.md`.
4. Seed is idempotent (upserts by natural key: school name, role name, user
   email) so re-running it never duplicates demo data.
5. Never run `prisma migrate dev` or `db push` against production.

## 6. Data protection notes

- Passwords: bcrypt hashes only (cost 12); refresh tokens stored hashed with rotation
  + reuse detection; MFA secrets encrypted at rest.
- Personal data (student/parent contacts, documents) is tenant-scoped and
  access-logged via the audit trail. Exports (reports) require explicit
  permissions — see SECURITY.md.
- Backups: see BACKUP_AND_RECOVERY.md. Test restores; an untested backup is
  a hope, not a backup.
