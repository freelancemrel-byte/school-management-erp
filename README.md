# School Management ERP

Enterprise-grade, multi-tenant School Management ERP for a single school or a
group of schools (SaaS-ready). One system for admissions, students, academics,
attendance, examinations and results, fees and finance, timetable, homework,
HR and payroll, library, transport, communication, inventory, reports and
certificates — with role-based access for 12 roles, a full audit trail, a web
app for staff and a mobile app for students and parents.

> **Seed school:** "Greenwood International School" (currency `INR`, timezone
> `Asia/Kolkata`). All demo accounts use password `ChangeMe@123` and are
> forced to change it on first login (`mustChangePassword=true`).

## Architecture at a glance

```mermaid
flowchart LR
    subgraph Clients
        WEB["Web app<br/>Next.js 15 · React 19 · Tailwind 4<br/>:3000"]
        MOB["Mobile app<br/>Expo SDK 54 · React Native<br/>student / parent"]
    end
    NGINX["nginx reverse proxy<br/>:80 → web, /api → api"]
    API["API<br/>NestJS 11 · Prisma 6<br/>:4000 · /api/v1 · Swagger /api/docs"]
    WORKER["Background jobs<br/>BullMQ workers (in API process<br/>or scaled separately)"]
    DB[("PostgreSQL 16")]
    REDIS[("Redis 7<br/>cache · queues · rate limits")]
    S3[("S3-compatible storage<br/>MinIO locally / AWS S3 in prod<br/>documents, photos, certificates")]

    WEB --> NGINX --> API
    MOB -->|Bearer token| API
    API --> DB
    API --> REDIS
    API --> S3
    API --> WORKER
    WORKER --> REDIS
    WORKER --> DB
```

| Layer | Technology |
|---|---|
| Web | Next.js 15.5 (App Router), React 19, TypeScript strict, Tailwind CSS 4 |
| API | NestJS 11, Prisma 6, REST under `/api/v1`, Swagger/OpenAPI at `/api/docs` |
| Database | PostgreSQL 16 (money as `Decimal`, soft deletes, `schoolId` tenancy) |
| Cache / queues | Redis 7 + BullMQ (notifications, report generation, reminders) |
| File storage | S3-compatible object storage (MinIO in Docker, AWS S3 / R2 in production) |
| Mobile | Expo SDK 54, React Native 0.81, TypeScript (student/parent) |
| Auth | bcrypt password hashing (cost 12; Argon2id swap point in code), JWT access + rotating refresh tokens, httpOnly cookies (web) / Bearer (mobile), MFA-ready, RBAC permission guard |
| Infra | Docker Compose locally, nginx reverse proxy, GitHub Actions CI |

## Modules

| # | Module | Highlights |
|---|---|---|
| A | Dashboard | Role-aware KPIs: students, attendance today, fee collection, pending admissions, upcoming exams/events |
| B | Admissions | Enquiries → application → approve/reject → enrolment; visitor log |
| C | Students | Student & parent records, parent–student links, documents, enrolments |
| D | Academics | Academic years, terms, classes, sections, subjects, class-subjects, lesson plans, syllabus |
| E | Attendance | Bulk class attendance, staff attendance, leave requests with approval, daily summary |
| F | Exams & results | Examinations, schedules, bulk marks entry, result computation, grade scales, report cards |
| G | Fees & finance | Fee structures/items, invoice generation, idempotent payments, refunds, expenses |
| H | Timetable | Entries with teacher/room/class conflict detection (HTTP 409 on clash) |
| I | Homework | Homework, assignments, student submissions, grading with feedback |
| J | HR & payroll | Employees, departments, teachers, monthly payroll generation, payslips |
| K | Library | Books, copies (barcode-ready), issue/return with due dates |
| L | Transport | Vehicles, drivers, routes, stops, capacity-checked allocations |
| M | Communication | Announcements (publish → notifications), in-app notifications, events |
| N | Inventory | Assets, inventory items, stock movements, suppliers, purchase records |
| O | Reports | CSV/JSON exports: students, attendance, fees, expenses, payroll, transport, staff, examinations, library |
| P | Certificates | Templates, issue with unique verifiable number, public verification endpoint |

Cross-cutting: users/roles/permissions administration, audit logs, document
upload with MIME/size validation, health/readiness endpoints.

## Repository structure

```
school-management-erp/
├── apps/
│   ├── api/                  # NestJS 11 API (port 4000, /api/v1, Swagger /api/docs)
│   │   ├── prisma/           # schema.prisma, migrations, seed (demo school + users)
│   │   ├── src/              # feature modules, auth, RBAC guard, audit, uploads
│   │   ├── test/             # unit + e2e tests
│   │   └── Dockerfile
│   ├── web/                  # Next.js 15 web app (port 3000)
│   │   ├── src/app/          # App Router pages: /login, dashboard, resource screens, /print/*
│   │   └── Dockerfile
│   └── mobile/               # Expo app for students & parents (uses /me/* endpoints)
├── packages/
│   └── shared/               # Shared TS types/constants (roles, permissions, enums)
├── docs/                     # Architecture, database, API, security, deployment, …
├── nginx/
│   └── nginx.conf            # Reverse proxy: / → web:3000, /api → api:4000
├── scripts/
│   ├── backup.sh             # pg_dump backup (Docker Compose or DATABASE_URL)
│   └── restore.sh            # pg_restore / psql restore
├── .github/workflows/ci.yml  # Install → typecheck → lint → test → build → docker build
├── docker-compose.yml        # postgres, redis, minio, api, web, nginx
├── .env.example              # Every environment variable, with local-dev example values (rotate for production)
├── package.json              # npm workspaces root + convenience scripts
└── README.md                 # This file
```

## Quick start (Docker — recommended)

Prerequisites: Docker with the Compose plugin. Nothing else.

```bash
cp .env.example .env        # REQUIRED: compose refuses to start without secrets in .env
# For local dev the example values work; before ANY network/production use,
# replace every secret (openssl rand -hex 32) — a guard blocks production
# startup while example/dev secrets are still present.
docker compose up --build   # builds api + web, starts postgres, redis, minio, nginx
```

Then, in a second terminal, run migrations + seed inside the API container
(exact script names are defined by `apps/api/package.json`; typical):

```bash
docker compose exec api npx prisma migrate deploy
docker compose exec api npm run db:seed     # demo school, roles, permissions, demo users
```

| Service | URL |
|---|---|
| Web app (direct) | http://localhost:3000 |
| Web app via nginx | http://localhost |
| API base | http://localhost:4000/api/v1 |
| Swagger / OpenAPI | http://localhost:4000/api/docs |
| Health / readiness | http://localhost:4000/api/v1/health · `/api/v1/health/ready` |
| MinIO console | http://localhost:9001 (S3 API on :9000) |

All service ports bind to `127.0.0.1` only (nginx is the sole public entry);
Redis requires `REDIS_PASSWORD`. Demo quick-fill logins are hidden in
production web builds, and every seeded account must change its password on
first login before any other API works.

Stop with `docker compose down` (add `-v` to also delete database/storage volumes).

## Local development (without Docker for the apps)

Prerequisites: Node.js 22 LTS, npm 10+. PostgreSQL and Redis still come from Compose:

```bash
cp .env.example .env
docker compose up -d postgres redis minio   # infrastructure only
npm install                                  # installs all workspaces

# API (terminal 1) — http://localhost:4000
cd apps/api
cp .env.example .env   # set DATABASE_URL to your Postgres (compose default: postgresql://school_erp:school_erp_dev_password@localhost:5432/school_erp?schema=public)
npx prisma migrate dev
npm run db:seed
npm run start:dev

# Web (terminal 2) — http://localhost:3000
cd apps/web
npm run dev

# Mobile (terminal 3) — Expo
cd apps/mobile
npx expo start        # scan QR with Expo Go, or press a/i for emulator/simulator
```

Root convenience scripts mirror these: `npm run dev:api`, `npm run dev:web`,
`npm run dev:mobile`, `npm run build`, `npm test`, `npm run lint`,
`npm run typecheck` (see root `package.json`).

> **Mobile on a real device:** `localhost` is the phone, not your computer.
> Set `EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:4000/api/v1` in
> `apps/mobile/.env` and make sure the API listens on `0.0.0.0`.

## Demo logins

All accounts: password **`ChangeMe@123`**, forced change on first login.

| Role | Email |
|---|---|
| Super Admin | `admin@school.local` |
| Principal | `principal@school.local` |
| Vice Principal | `viceprincipal@school.local` |
| School Admin | `schooladmin@school.local` |
| Accountant | `accountant@school.local` |
| Teacher | `teacher@school.local` |
| HR Manager | `hr@school.local` |
| Librarian | `librarian@school.local` |
| Transport Manager | `transport@school.local` |
| Receptionist | `receptionist@school.local` |
| Student | `student@school.local` |
| Parent | `parent@school.local` |

**Never use these accounts or the default secrets in production.** Change the
passwords, rotate every secret in `.env`, and disable/remove demo users.

## Testing

```bash
npm test                    # API tests (root delegates to apps/api)
cd apps/api && npm test     # unit tests
cd apps/api && npm run test:e2e   # e2e (needs test database)
npm run typecheck && npm run lint
```

See [docs/TESTING.md](docs/TESTING.md) for strategy and coverage expectations.

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture, module dependency map, multi-tenancy, scaling/SaaS path, SLOs |
| [docs/DATABASE.md](docs/DATABASE.md) | ERD, entity catalogue, indexing, soft delete, money handling, migrations |
| [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | API conventions, auth, all resources & workflows, errors, pagination, idempotency |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model (STRIDE), OWASP mapping, 12-role permission matrix, audit |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Docker, nginx/TLS, CI/CD, scaling, health checks |
| [docs/BACKUP_AND_RECOVERY.md](docs/BACKUP_AND_RECOVERY.md) | Backup/restore scripts, PITR, RTO/RPO |
| [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md) | Every environment variable |
| [docs/DEVELOPMENT_GUIDELINES.md](docs/DEVELOPMENT_GUIDELINES.md) | Conventions, definition of done, phase roadmap 1–15 |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | Branches, PRs, reviews, releases |
| [docs/TESTING.md](docs/TESTING.md) | Test strategy and how to run |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Release history (1.0.0) |

## Why is the zip / repo small?

`node_modules/`, build output (`.next/`, `dist/`), Expo caches and local
volumes are **not** included — they are regenerated by `npm install` /
`docker compose up --build`. A fresh checkout is source + docs only; expect
the first install/build to download several hundred MB of dependencies.

## Honest limits

- **External providers need your keys.** Email (SMTP), SMS, push notifications
  (Expo/FCM/APNs), payment gateways and production S3 are adapter points:
  the code paths and env vars exist, but nothing sends/charges until you
  supply real credentials. In-app notifications work without any provider.
- **MFA** is designed-in (TOTP secret fields, issuer env var); enrolment UX
  and enforcement policy should be enabled deliberately per deployment.
- **Mobile** needs Expo Go or an Android/iOS emulator; it is not a store
  build. EAS Build + store submission are deployment steps, not included.
- **Payments** recorded in the ERP are ledger entries with idempotency keys;
  collecting money online requires integrating a gateway (Razorpay/Stripe/…)
  with webhooks — do not treat a recorded payment as a settled one.
- Default secrets in `.env.example` / `docker-compose.yml` exist **only** so
  the first local run works. They are public knowledge — rotate all of them
  before exposing the system to any network.
- Single-school seed data is demo data. Multi-school (SaaS) operation uses
  the same `schoolId` isolation, but billing, tenant onboarding and per-tenant
  domains are roadmap items (see ARCHITECTURE.md).

## License

Proprietary — internal use. Add your license terms here before distribution.
