# Architecture

## 1. System overview

The ERP is a modular monolith API with two clients and shared infrastructure.
A modular monolith (not microservices) is deliberate: one school's data is
deeply relational (student → enrolment → class → attendance → marks → invoice),
transactions span modules (admission approval creates student + enrolment +
invoice), and a single deployable keeps operations within a school IT team's
reach. Module boundaries inside the API are enforced so a module can be
extracted later if scale ever demands it.

```mermaid
flowchart TB
    subgraph Clients
        WEB["apps/web<br/>Next.js 15 · React 19 · Tailwind 4<br/>staff-facing, cookie auth"]
        MOB["apps/mobile<br/>Expo SDK 54 · React Native<br/>student/parent, Bearer auth"]
    end

    NGINX["nginx<br/>TLS termination · reverse proxy<br/>/ → web · /api → api"]

    subgraph API["apps/api — NestJS 11 (port 4000, /api/v1)"]
        AUTH["Auth + RBAC guard<br/>bcrypt · JWT rotation · MFA-ready"]
        MODS["Feature modules A–P<br/>admissions … certificates"]
        AUDIT["Audit interceptor<br/>who / what / when / before-after"]
        QUEUE["BullMQ producers + workers<br/>notifications · reports · reminders"]
    end

    SHARED["packages/shared<br/>roles · permissions · types · enums"]
    DB[("PostgreSQL 16<br/>Prisma 6 · schoolId tenancy")]
    REDIS[("Redis 7<br/>BullMQ · cache · rate-limit counters")]
    S3[("S3-compatible storage<br/>MinIO / AWS S3 / R2<br/>documents · photos · certificates")]
    EXT["External adapters (optional)<br/>SMTP · SMS · Expo push · payment gateway"]

    WEB --> NGINX --> API
    MOB -->|HTTPS + Bearer| NGINX
    WEB -.imports.-> SHARED
    MOB -.imports.-> SHARED
    API -.imports.-> SHARED
    AUTH --> DB
    MODS --> DB
    MODS --> S3
    MODS --> QUEUE
    QUEUE --> REDIS
    QUEUE --> EXT
    AUDIT --> DB
```

### Component responsibilities

| Component | Responsibility | Notes |
|---|---|---|
| `apps/web` | Staff UI: login, permission-filtered sidebar, dashboard, generic resource screens (search/pagination/forms), print views (invoice, report card, certificate, timetable) | Server components where useful; API via `fetch` with `credentials:'include'` |
| `apps/mobile` | Student/parent self-service: attendance, timetable, homework, results, fees, notifications, profile, child selector | Token in SecureStore; consumes scoped `/me/*` endpoints only |
| `apps/api` | All business logic, validation, RBAC, audit, workflows, reports, uploads | Stateless; horizontally scalable |
| `packages/shared` | Role/permission constants, shared DTO types, enums | Single source of truth so web/mobile/API never drift |
| PostgreSQL | System of record | Money `Decimal`, soft deletes, audit tables |
| Redis | BullMQ queues, caching, rate limiting | Not a system of record; safe to flush (jobs re-derivable) |
| S3 storage | Uploaded documents, photos, generated certificates | Private bucket; access via API-issued signed URLs |

## 2. Module dependency map

Arrows read "depends on". Foundation modules (identity, academics structure)
sit at the bottom; nothing in a lower layer imports from a higher one.

```mermaid
flowchart TD
    DASH["A Dashboard"] --> ADM & STU & ATT & FEE & EXAM
    REP["O Reports"] --> STU & ATT & FEE & HR & LIB & TRANS & EXAM
    CERT["P Certificates"] --> STU & ACAD
    COMM["M Communication"] --> IDENT
    ADM["B Admissions"] --> STU & ACAD & FEE
    ATT["E Attendance"] --> STU & ACAD & HR
    EXAM["F Exams & Results"] --> STU & ACAD
    FEE["G Fees & Finance"] --> STU & ACAD
    TT["H Timetable"] --> ACAD & HR
    HW["I Homework"] --> STU & ACAD
    LIB["K Library"] --> STU & HR
    TRANS["L Transport"] --> STU & HR
    INV["N Inventory"] --> FEE
    HR["J HR & Payroll"] --> IDENT
    STU["C Students & Parents"] --> ACAD & IDENT
    ACAD["D Academics<br/>years · terms · classes · sections · subjects"] --> IDENT
    IDENT["Identity & tenancy<br/>schools · users · roles · permissions · audit"]
```

Rules that keep this map true:

1. Modules communicate through services/repositories of the owning module,
   never by reaching into another module's tables ad hoc.
2. Cross-module writes that must be atomic (admission approval, payroll
   generation, invoice + payment) run in one Prisma transaction.
3. Side effects that can lag (notifications, report files, reminder emails)
   go through BullMQ, never inline in the request.

## 3. Request data flow

```mermaid
sequenceDiagram
    participant C as Web / Mobile client
    participant N as nginx
    participant A as NestJS API
    participant G as Auth + RBAC guard
    participant S as Module service
    participant DB as PostgreSQL
    participant Q as Redis / BullMQ

    C->>N: HTTPS request (cookie or Bearer)
    N->>A: proxy /api/v1/...
    A->>G: verify JWT, load permissions, check schoolId scope
    G-->>A: 401/403 or principal {userId, role, permissions, schoolId}
    A->>S: validated DTO (class-validator, whitelist)
    S->>DB: Prisma query — always filtered by schoolId (+ ownership for student/parent)
    S->>Q: enqueue notification/report job (if any)
    S-->>C: {data,total,page,...} or resource · errors {statusCode,message,error,timestamp,path}
```

## 4. Multi-tenancy (schoolId isolation)

- Every tenant-owned row carries `schoolId`. `SUPER_ADMIN` is the only role
  that may cross tenants; every other principal is bound to one school.
- The API derives `schoolId` **from the authenticated principal**, never from
  a client-supplied parameter. Client-supplied `schoolId` in a body/query is
  ignored or rejected — this is the primary IDOR defence (see SECURITY.md).
- Unique constraints are tenant-scoped where the domain requires it
  (e.g. admission number, certificate number, roll number per class).
- Student/parent principals get a second, narrower scope: their own record
  (student) or their linked children (parent), enforced in `/me/*` services.
- One database, shared schema, row-level tenancy. This is the right trade-off
  until a tenant needs physical isolation (regulatory) or noisy-neighbour
  limits — then the same `schoolId` key supports schema-per-tenant or
  database-per-tenant migration without API changes.

## 5. Scaling path

| Stage | Shape | Trigger |
|---|---|---|
| 1. Single school | One host, Docker Compose (this repo's default) | Launch |
| 2. Busy school / small group | Managed PostgreSQL + Redis, 2+ API replicas behind nginx/ALB, S3 for files, web on CDN/standalone | CPU/connection pressure, uptime needs |
| 3. SaaS multi-school | Same codebase, many `schoolId` tenants; per-tenant domains, tenant onboarding/billing, read replicas for reports, separate BullMQ worker deployment | Selling to other schools |
| 4. Large SaaS | Extract hot modules (notifications, reports) as services; partition audit/attendance tables; regional deployments | Measured bottlenecks only |

API statelessness (JWT, Redis-backed queues/rate limits, S3 files) is what
makes stages 2–3 a deployment change, not a rewrite. PostgreSQL connection
pooling (PgBouncer) is the first knob when API replicas multiply.

## 6. Availability, SLOs, observability

Target SLOs for a production single-school deployment (tune per contract):

| Indicator | Target |
|---|---|
| API availability (monthly) | 99.5% |
| API p95 latency (CRUD lists/details) | < 300 ms |
| API p95 latency (reports, bulk ops) | < 2 s (or async via queue) |
| Backup success | Daily, verified restore quarterly |
| RPO / RTO | 24 h / 4 h with nightly dumps; ≤ 5 min / 1 h with PITR (see BACKUP_AND_RECOVERY.md) |

Observability hooks: `GET /api/v1/health` (liveness), `GET /api/v1/health/ready`
(database + Redis readiness), structured logs with request IDs, audit log
table for business events. Ship logs/metrics to your platform of choice
(CloudWatch, Grafana/Loki, Datadog) — no vendor is baked in.

## 7. Key design decisions

| Decision | Why | Alternative rejected |
|---|---|---|
| Modular monolith API | Relational integrity, simple ops, fast iteration | Microservices (distributed transactions for fees/results) |
| REST + OpenAPI (Swagger) | Predictable CRUD, easy mobile/web clients, generated docs | GraphQL (over-fetching is not the bottleneck; caching/permissioning simpler in REST) |
| Prisma + PostgreSQL | Type-safe queries, migrations, `Decimal` money | Raw SQL everywhere / MongoDB (relational domain) |
| Cookie auth (web) + Bearer (mobile) | httpOnly cookies resist XSS token theft; mobile needs header tokens | localStorage-only tokens on web |
| Soft deletes | School records are legal/financial history | Hard deletes |
| BullMQ on Redis | Notifications/reports must not block requests | Inline sending, cron-only |
| S3-compatible storage | MinIO locally, AWS/R2 in prod, same code | Local disk (breaks with >1 API replica) |
