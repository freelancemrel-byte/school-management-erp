# School Management ERP — API

NestJS 11 + TypeScript (strict) + Prisma 6 + PostgreSQL. Port **4000**, base path **`/api/v1`**, Swagger **`/api/docs`**.

## Run locally

```bash
cd apps/api
cp .env.example .env          # set DATABASE_URL + JWT secrets
npm install
npx prisma migrate dev --name init   # or: npx prisma db push (quick dev)
npm run prisma:seed
npm run start:dev             # ts-node; or npm run build && npm start
```

Docker: `docker build -t school-erp-api .` then run with `DATABASE_URL` etc.
(the image runs `prisma migrate deploy` on start; generate migrations first and commit them).

## Verify

```bash
npx prisma validate
npx prisma generate
npm run build
npm test        # unit tests, mocked Prisma — no live DB needed
npm run lint    # tsc --noEmit
```

## Demo logins (seed)

School: **Greenwood International School** (INR, Asia/Kolkata).
Password for all: **`ChangeMe@123`** (`mustChangePassword=true` — change on first login).

| Email | Role |
|---|---|
| admin@school.local | SUPER_ADMIN |
| principal@school.local | PRINCIPAL |
| viceprincipal@school.local | VICE_PRINCIPAL |
| schooladmin@school.local | SCHOOL_ADMIN |
| accountant@school.local | ACCOUNTANT |
| teacher@school.local | TEACHER |
| hr@school.local | HR_MANAGER |
| librarian@school.local | LIBRARIAN |
| transport@school.local | TRANSPORT_MANAGER |
| receptionist@school.local | RECEPTIONIST |
| student@school.local | STUDENT |
| parent@school.local | PARENT (linked to demo student + sibling) |

Seed is idempotent-ish (upserts): 1 school, all 12 roles + permission matrix,
academic year/terms, departments, Classes 1–10 × sections A/B, subjects,
teachers/employees, 30 students with parents/links/enrollments, fee structures,
sample invoice, books/copies, vehicle/route/stops, Class 5-A timetable,
Term 1 exam + marks, homework/assignment, announcements + notifications.

## API shape

- Auth: `POST /auth/login|refresh|logout`, `GET /auth/me`, `POST /auth/change-password`.
  Returns `{user, accessToken}` and sets httpOnly `access_token` + `refresh_token`
  cookies. Bearer token also accepted (mobile). Refresh tokens are stored
  SHA-256-hashed in DB, rotated on every refresh; reuse revokes all sessions.
  Login is rate-limited and locks after 5 failed attempts for 15 minutes.
- Lists: `GET /<resource>?search=&page=&pageSize=&sortBy=&sortDir=&<field>=<value>`
  → `{data, total, page, pageSize, totalPages}`. Generic CRUD for all contract
  resources with field whitelists, school (tenant) scoping, soft delete where
  the model has `deletedAt`, and `<resource>.read|create|update|delete`
  permission checks (SUPER_ADMIN has `*`).
- Workflows: admissions approve (creates student + enrollment + parent) / reject,
  attendance bulk + summary, leave approve/reject, marks bulk, compute-results
  (grade + rank), report-card, invoice generate, idempotent payments
  (`idempotencyKey` replay-safe, invoice status updated in a transaction),
  refunds, timetable conflict check (create → 409), assignment submit/grade,
  book issue/return (fine = overdue days × `LIBRARY_FINE_PER_DAY`, default ₹5),
  transport allocation capacity check, announcement publish → in-app
  notifications, certificate issue (unique number) + public verify,
  payroll generate (payslips, 10% deduction placeholder), dashboard stats,
  reports (`/reports/:type?format=csv|json`), health/ready, document upload
  (MIME + size validation, local `uploads/` dir; S3 adapter seam noted in code).
- Parent/student scoped: `GET /me/children|profile|attendance|timetable|homework|
  assignments|announcements|results|fees|notifications|leave-requests`,
  `POST /me/leave-requests {studentId, fromDate, toDate, reason}`,
  `POST /me/push-token {token, platform}` (stored in `PushToken`),
  `PATCH /notifications/:id/read` (owner-only).
  All `/me/*` lists return `{data:[...]}` and accept `?studentId=` for parents —
  validated against linked children (IDOR → 403).
- Errors: `{statusCode, message, error, timestamp, path}`.
- Mutating requests write an `AuditLog` row (best-effort) + structured JSON log line.

## Honest limits / adapters

- **Password hashing: bcryptjs** (pure JS, cost 12), not argon2 — argon2's
  native module often fails to build in slim/Alpine/sandbox environments.
  Swap point: `src/common/utils/password.ts`.
- **Payments:** Manual/Cash adapter is real (offline-settled). Razorpay/Stripe
  adapters are stubs that throw a clear “keys not configured” error until
  `RAZORPAY_KEY_ID/SECRET` / `STRIPE_SECRET_KEY` are set and their SDK
  integration is completed. No card data is ever accepted or stored.
- **Notifications:** in-app is real (DB). Email/SMS/push are console/noop
  adapters (clearly logged) pending SMTP / SMS / FCM credentials; push tokens
  are stored ready for FCM/APNs wiring.
- **Documents:** local disk storage under `UPLOAD_DIR`, served at `/uploads/*`.
  For production, swap the storage seam in `workflows.controller.ts` for S3.
- Teacher class scoping is enforced for attendance marking (assigned class via
  ClassSubject or class-teacher) and parent/student IDOR everywhere in `/me/*`,
  payments and report cards; generic list endpoints rely on role permissions +
  school scoping.
