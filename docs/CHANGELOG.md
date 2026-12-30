# Changelog

All notable changes to the School Management ERP are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning follows [Semantic Versioning](https://semver.org/) (see
[CONTRIBUTING.md](CONTRIBUTING.md)).

## [Unreleased]

### Added
- _Nothing yet._

## [1.0.0] - 2026-12-30

Initial enterprise release: complete school ERP monorepo — Next.js web,
NestJS API, Expo mobile, PostgreSQL + Prisma, Redis + BullMQ, S3-compatible
storage, Docker Compose, GitHub Actions CI.

### Added

- **Platform & infrastructure**
  - Monorepo: `apps/api` (NestJS 11, port 4000, `/api/v1`, Swagger `/api/docs`),
    `apps/web` (Next.js 15.5 / React 19 / Tailwind 4, port 3000),
    `apps/mobile` (Expo SDK 54 student/parent app), `packages/shared`.
  - `docker-compose.yml`: PostgreSQL 16, Redis 7, MinIO (S3), API, web,
    nginx reverse proxy (`/` → web, `/api/` → api), healthchecks, volumes.
  - GitHub Actions CI: install, Prisma validate/generate, typecheck, lint,
    API tests, web + API builds, Docker image builds, Compose validation.
  - `scripts/backup.sh` / `scripts/restore.sh` (pg_dump/pg_restore via
    Compose or `DATABASE_URL`); full docs set under `docs/`.

- **Identity, tenancy & security**
  - bcrypt password hashing (cost 12); JWT access + rotating refresh tokens with
    reuse detection; httpOnly cookies (web) and Bearer tokens (mobile);
    forced password change for seeded accounts; MFA-ready (TOTP).
  - RBAC with permission strings across 12 roles (SUPER_ADMIN, PRINCIPAL,
    VICE_PRINCIPAL, SCHOOL_ADMIN, ACCOUNTANT, TEACHER, HR_MANAGER,
    LIBRARIAN, TRANSPORT_MANAGER, RECEPTIONIST, STUDENT, PARENT);
    `schoolId` tenant isolation and student/parent ownership scoping (IDOR
    defence); append-only audit log; login rate limiting; upload
    MIME/size validation; standardised error envelope.

- **Modules A–P**
  - A Dashboard KPIs (`GET /dashboard/stats`).
  - B Admissions: enquiries, applications, approve/reject workflows, visitors.
  - C Students & parents: records, parent–student links, enrolments, documents.
  - D Academics: academic years, terms, classes, sections, subjects,
    class-subjects, lesson plans, syllabus, events.
  - E Attendance: bulk class registers, staff attendance, leave approval,
    daily summary.
  - F Exams & results: examinations, schedules, bulk marks, result
    computation with grade scales, report cards.
  - G Fees & finance: fee structures/items, invoice generation, idempotent
    payments, refunds, expenses.
  - H Timetable with teacher/class/room conflict detection (409 on clash).
  - I Homework: assignments, submissions, grading with feedback.
  - J HR & payroll: employees, departments, teachers, monthly payroll
    generation, payslips.
  - K Library: books, copies, issue/return.
  - L Transport: vehicles, drivers, routes, stops, capacity-checked allocations.
  - M Communication: announcements publishing to notifications.
  - N Inventory: assets, items, stock movements, suppliers, purchase records.
  - O Reports: CSV/JSON exports (students, attendance, fees, expenses,
    payroll, transport, staff, examinations, library).
  - P Certificates: templates, issue with unique number, public verification.

- **API conventions**: generic CRUD for 60+ resources, search/pagination/
  sorting/filtering envelope, workflow endpoints, student/parent `/me/*`
  self-service, health/readiness endpoints, OpenAPI documentation.

- **Seed data**: "Greenwood International School" (INR, Asia/Kolkata) with
  one demo user per role (`*@school.local` / `ChangeMe@123`,
  `mustChangePassword=true`).

### Notes / known limits

- Email/SMS/push/payment-gateway features require provider credentials
  (see ENVIRONMENT_VARIABLES.md); in-app notifications work without them.
- Mobile app runs via Expo Go/emulator; store builds are a deployment step.
- Default secrets in `.env.example`/`docker-compose.yml` are for local
  first-run only and must be rotated before any network exposure.
