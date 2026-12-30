# Development Guidelines

## 1. Stack & versions

Pin known-stable versions; upgrade deliberately (changelog + full test run),
not opportunistically inside feature PRs.

| Area | Choice |
|---|---|
| Web | Next.js 15.5 App Router, React 19, TypeScript strict, Tailwind CSS 4 |
| API | NestJS 11, Prisma 6, PostgreSQL 16, Redis 7 + BullMQ |
| Mobile | Expo SDK 54, React Native 0.81, TypeScript |
| Language | TypeScript 5.8/5.9 everywhere, `strict: true`, no implicit `any` |
| Runtime | Node.js 22 LTS |

## 2. Conventions

### API (NestJS)

- One feature module per domain area (students, fees, …) with
  controller → service → Prisma. Controllers stay thin: auth/permission
  decorators, DTO in, service call, response out.
- Every route declares required permission(s); default deny. `schoolId` and
  ownership scope come from the principal — never from client input.
- DTOs with `class-validator`, whitelist + transform; reject unknown fields.
- Lists always use the pagination envelope; filters whitelisted per resource.
- Money: `Decimal` end to end; totals computed server-side; payments
  idempotent via `idempotencyKey`.
- Multi-row writes in Prisma transactions; side effects (notifications,
  reports) via BullMQ jobs with retry + dead-letter visibility.
- Errors via Nest exceptions; the global filter emits
  `{statusCode, message, error, timestamp, path}`. Never leak stack traces
  or Prisma internals to clients.
- Audit interceptor records mutations automatically — do not bypass it for
  "internal" writes that change business data.

### Web (Next.js)

- App Router; server components by default, client components for interaction.
- All API calls through one client helper (`credentials:'include'`, base from
  `NEXT_PUBLIC_API_URL`, 401 → refresh once → `/login`).
- Sidebar/actions filtered by the permission list from `/auth/me`; the API
  remains the enforcement point.
- Every screen: loading, empty, and error states; search + pagination on lists.
- English UI only. Print views (`/print/*`) are print-CSS clean: no sidebar,
  A4 margins, school header.
- No secrets in `NEXT_PUBLIC_*`; no tokens in localStorage for web auth.

### Mobile (Expo)

- Student/parent scope only, via `/me/*` endpoints. Tokens in SecureStore.
- Child selector for parents with multiple children; cache last-known data
  for poor connectivity, clearly marked when stale.
- Handle 401 with one refresh attempt, then route to Login.

### Shared package

Roles, permissions, enums, and shared types live in `packages/shared` —
import, never copy-paste. Adding a permission means: shared constant + seed
+ role matrix update (SECURITY.md) + route decorator + tests.

### General

- Naming: kebab-case resources/routes, PascalCase types/components,
  camelCase variables, `UPPER_SNAKE` env vars and enum values.
- No dummy/mock features in delivered code paths; unfinished work behind a
  feature flag or not merged.
- Comments explain *why* (invariant, regulation, workaround), not *what*.
- Synthetic data only in seeds/fixtures/tests — never real student PII.

## 3. Definition of done

A change is done when **all** of these hold:

- [ ] Feature works end to end on the exact path a user takes (fresh seed,
      correct role), not only in unit tests
- [ ] Permissions enforced server-side; negative tests (wrong role / school /
      owner) pass; UI hides what the API forbids
- [ ] Tenant (`schoolId`) scoping verified on every new query
- [ ] Money/Decimal, idempotency, and transaction boundaries correct where relevant
- [ ] Audit log entries produced for mutations
- [ ] Typecheck + lint clean; API tests added/updated and green; CI green
- [ ] Migration committed (if schema changed), backward-compatibility stated
- [ ] Docs updated: API_DOCUMENTATION / SECURITY matrix / ENV vars / CHANGELOG as applicable
- [ ] No secrets, PII, or `console.log` debugging left behind
- [ ] Loading/empty/error states present (web/mobile changes)

## 4. Phase roadmap (1–15) & status

The build was sequenced so identity, tenancy and academics structure land
before anything that depends on them. Status reflects the 1.0.0 delivery;
treat "Delivered" as "implemented in this codebase", not "deployed at your
school" — deployment, provider keys and data migration are per-school work.

| Phase | Scope | Status |
|---|---|---|
| 1 | Foundations: monorepo, Docker Compose, CI, env/config, health checks | Delivered (1.0.0) |
| 2 | Identity & access: auth (bcrypt, JWT rotation), 12 roles, RBAC permissions, audit log, seed school/users | Delivered |
| 3 | Academics structure: years, terms, classes, sections, subjects, class-subjects, enrolments | Delivered |
| 4 | People: students, parents, parent–student links, teachers, employees, departments | Delivered |
| 5 | Admissions: enquiries, applications, approve/reject → student creation, visitors | Delivered |
| 6 | Attendance & leave: bulk registers, staff attendance, leave approval, summaries | Delivered |
| 7 | Timetable: entries, teacher/class/room conflict detection | Delivered |
| 8 | Exams & results: examinations, schedules, bulk marks, compute results, grade scales, report cards | Delivered |
| 9 | Fees & finance: structures/items, invoice generation, idempotent payments, refunds, expenses | Delivered |
| 10 | Homework: homework, assignments, submissions, grading | Delivered |
| 11 | HR & payroll: monthly payroll generation, payslips | Delivered |
| 12 | Library & transport: books/copies/issues; vehicles/drivers/routes/allocations | Delivered |
| 13 | Communication & inventory: announcements → notifications, events; assets, stock, suppliers, purchases | Delivered |
| 14 | Certificates, documents, reports, dashboard: templates, issue/verify, uploads, CSV/JSON reports, KPIs | Delivered |
| 15 | Clients & hardening: web app shell + print views, Expo student/parent app, security pass, docs, backup/restore | Delivered |

### Post-1.0.0 roadmap candidates (not in this release)

- MFA enforcement UX, SSO (Google/Microsoft) for staff
- Payment-gateway collection with webhooks; fee reminders via SMS/WhatsApp
- Push notifications wired to Expo/FCM with production credentials
- SaaS tenant onboarding, per-school domains, subscription billing
- Advanced analytics (cohort progress, fee-default prediction), data warehouse export
- Native store builds (EAS), offline-first mobile attendance for teachers
