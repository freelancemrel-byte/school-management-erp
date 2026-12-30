# API Documentation

Base URL: `http://localhost:4000/api/v1` (production: `https://<domain>/api/v1`).
Interactive OpenAPI/Swagger UI: **`/api/docs`** — generated from the code, so
it is always current; this document covers the conventions behind it.

## 1. Conventions

- REST, JSON in/out, UTF-8. Resource names are kebab-case plurals.
- IDs are UUIDs. Dates are ISO-8601 (`2026-12-30`, datetimes with timezone).
  Money is a decimal string/number with 2dp — never float arithmetic client-side.
- Unknown fields in request bodies are rejected/stripped by DTO validation
  (whitelist); `schoolId` is taken from the token, never the body.
- Every response carries standard security headers; list endpoints are the
  only ones returning the pagination envelope.

### Pagination, search, sorting, filtering

```
GET /api/v1/students?search=aarav&page=1&pageSize=20&sortBy=createdAt&sortDir=desc&status=ACTIVE
```

```json
{ "data": [ /* … */ ], "total": 137, "page": 1, "pageSize": 20, "totalPages": 7 }
```

- `search` matches the resource's searchable text fields (name, code, email…).
- Exact-match filters: any whitelisted field as a query parameter.
- `pageSize` is capped server-side (max 100) to protect the database.

### Errors

```json
{
  "statusCode": 409,
  "message": "Timetable conflict: teacher already booked",
  "error": "Conflict",
  "timestamp": "2026-12-30T06:00:00.000Z",
  "path": "/api/v1/timetable-entries"
}
```

| Status | Meaning |
|---|---|
| 400 | Validation failed (message lists the field errors) |
| 401 | Missing/expired/invalid token — refresh or log in again |
| 403 | Authenticated but permission/ownership check failed |
| 404 | Not found **or not in your school** (tenancy hides existence) |
| 409 | Conflict: timetable clash, duplicate unique value, capacity full, already-approved admission, … |
| 422 | Semantically invalid workflow transition |
| 429 | Rate limited (auth endpoints especially) |
| 500 | Unexpected — logged with request ID, no internals leaked |

### Idempotency

Money-moving creation is idempotent: `POST /payments` requires an
`idempotencyKey` (client-generated UUID per intended payment). Retrying with
the same key returns the original payment; it never creates a second one.
Use the same pattern for any future gateway/webhook ingestion.

## 2. Authentication

```http
POST /api/v1/auth/login        { "email": "admin@school.local", "password": "ChangeMe@123" }
→ 200 { "user": { "id", "email", "firstName", "lastName", "role",
                  "permissions": ["students.read", …], "schoolId",
                  "mustChangePassword": true },
        "accessToken": "…" }
  + Set-Cookie: access_token (httpOnly), refresh_token (httpOnly)
```

| Endpoint | Purpose |
|---|---|
| `POST /auth/login` | Email + password (bcrypt verify). Rate-limited. |
| `POST /auth/refresh` | Rotates refresh token, issues new access token. Reuse of an old refresh token revokes the session family. |
| `POST /auth/logout` | Revokes refresh token, clears cookies. |
| `GET /auth/me` | Current principal + permissions (web shell uses this). |
| `POST /auth/change-password` | `{currentPassword, newPassword}`. Required when `mustChangePassword=true` before other actions. |

- **Web:** httpOnly cookies (`SameSite=Lax`, `Secure` behind HTTPS) — tokens
  are never readable by page JS.
- **Mobile:** send `Authorization: Bearer <accessToken>`; store tokens in
  SecureStore; call `/auth/refresh` on 401 once, then force re-login.
- Access tokens are short-lived (`JWT_ACCESS_TTL`, default 15m); refresh
  tokens rotate on every use (`JWT_REFRESH_TTL`, default 7d).
- Permissions are strings like `students.read`, `fees.collect`;
  `SUPER_ADMIN` holds `*`. The web sidebar and buttons hide what the API
  would 403 anyway — the API guard is the enforcement point.

## 3. Resources (generic CRUD)

Each resource supports, subject to permissions:

```
POST   /api/v1/<resource>          create
GET    /api/v1/<resource>          list (search/page/sort/filter)
GET    /api/v1/<resource>/:id      detail
PATCH  /api/v1/<resource>/:id      partial update
DELETE /api/v1/<resource>/:id      soft delete where the model has deletedAt, else hard
```

| Group | Resources |
|---|---|
| Tenancy & identity | `schools`, `users`, `roles`, `permissions`, `audit-logs`, `documents` |
| Academics | `academic-years`, `terms`, `classes`, `sections`, `subjects`, `class-subjects`, `lesson-plans`, `syllabus`, `events` |
| People | `students`, `parents`, `parent-students`, `teachers`, `employees`, `departments`, `enrollments` |
| Admissions | `admissions`, `enquiries`, `visitors` |
| Attendance | `attendance`, `staff-attendance`, `leave-requests` |
| Exams | `examinations`, `exam-schedules`, `marks`, `results`, `grade-scales` |
| Fees & finance | `fee-structures`, `fee-items`, `invoices`, `invoice-items`, `payments`, `refunds`, `expenses` |
| HR & payroll | `payrolls`, `payslips` |
| Timetable | `timetables`, `timetable-entries` |
| Homework | `homework`, `assignments`, `submissions` |
| Library | `books`, `book-copies`, `book-issues` |
| Transport | `vehicles`, `drivers`, `routes`, `route-stops`, `transport-allocations` |
| Communication | `announcements`, `notifications` |
| Inventory | `assets`, `inventory-items`, `stock-movements`, `suppliers`, `purchase-records` |
| Certificates | `certificates`, `certificate-templates` |

## 4. Workflow endpoints

| Endpoint | Behaviour |
|---|---|
| `POST /admissions/:id/approve` | Creates student (+ parent link/enrolment) transactionally; 409 if already decided |
| `POST /admissions/:id/reject` `{reason}` | Rejects with reason recorded |
| `POST /attendance/bulk` `{date, classId, sectionId, records:[{studentId,status,remarks}]}` | Upserts a whole class register atomically |
| `GET /attendance/summary?date=` | Present/absent/late counts for the day |
| `POST /leave-requests/:id/approve` · `/reject` | Staff leave decision |
| `POST /examinations/:id/marks/bulk` `{records:[{studentId,subjectId,marksObtained}]}` | Bulk marks entry with max-marks validation |
| `POST /examinations/:id/compute-results` | Totals, percentage, grade (grade scale), rank → `results` |
| `GET /students/:id/report-card?examinationId=` | Report-card payload (web print view renders it) |
| `POST /invoices/generate` `{studentId, feeStructureId, dueDate}` | Invoice + items from a fee structure |
| `POST /payments` `{invoiceId, amount, method, idempotencyKey, reference?}` | Idempotent collection; updates invoice status/balance |
| `POST /payments/:id/refund` `{amount, reason}` | Partial/full refund, capped at paid amount |
| `POST /timetable-entries/check-conflict` | Pre-flight clash check (teacher/class/room); create also returns **409** on conflict |
| `POST /assignments/:id/submit` `{studentId, content, attachmentUrl?}` | Student submission (ownership-checked) |
| `POST /submissions/:id/grade` `{marks, feedback}` | Teacher grading |
| `POST /book-issues/issue` `{bookCopyId, studentId?/employeeId?, dueDate}` | Issue an available copy; 409 if already on loan |
| `POST /book-issues/:id/return` | Return; fine/overdue computed if configured |
| `POST /transport-allocations` | Capacity-checked seat allocation; 409 when vehicle/route full |
| `POST /announcements/:id/publish` | Publishes and fans out `notifications` (via queue) |
| `POST /certificates/issue` `{studentId, type, templateId?}` | Issues with a unique certificate number |
| `GET /certificates/verify/:number` | **Public** verification (number + minimal validity data only) |
| `POST /payrolls/generate` `{month, year}` | Monthly payroll + payslips for active employees; idempotent per month |
| `GET /dashboard/stats` | Role-aware KPI bundle for the dashboard |
| `GET /reports/:type?format=csv\|json` | `students, attendance, fees, expenses, payroll, transport, staff, examinations, library` |
| `POST /documents/upload` (multipart) | MIME + size validation, stored in S3, returns document record |
| `GET /health` · `GET /health/ready` | Liveness · readiness (DB + Redis) |

### Student/parent self-service (`/me/*`)

Scoped to the caller — a parent sees only linked children, a student only
themselves. These power the mobile app:

```
GET /me/children        (parent) linked students
GET /me/attendance      GET /me/timetable     GET /me/homework
GET /me/results         GET /me/fees          GET /me/notifications
```

Accept `?studentId=` where a parent has multiple children; the API verifies
the link on every call (IDOR-safe).

## 5. Versioning & deprecation

The API is versioned in the path (`/api/v1`). Breaking changes ship as
`/api/v2` alongside v1; additive fields/endpoints land in v1. Deprecated
endpoints are announced in `docs/CHANGELOG.md` at least one minor release
before removal.
