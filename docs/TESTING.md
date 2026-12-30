# Testing

## 1. Strategy

Test the behaviour a school depends on, at the cheapest level that proves it:

| Level | Tooling (typical) | What it covers | Where |
|---|---|---|---|
| Unit | Jest | Services' business rules: fee totals, grade computation, conflict detection, capacity checks, permission logic | `apps/api/src/**/*.spec.ts` |
| API e2e | Jest + Supertest against a test DB | Full request path: auth, RBAC (incl. negative cases), tenancy/IDOR, workflows (admission approve, bulk attendance, payment idempotency, payroll generation), error envelope, pagination | `apps/api/test/` |
| Web | Typecheck + lint in CI; component/e2e (Playwright) as the UI grows | Login, permission-filtered navigation, critical forms, print views | `apps/web/` |
| Mobile | Typecheck + lint; manual Expo Go pass per release | Login, child selector, `/me/*` screens, token refresh | `apps/mobile/` |
| Contract | Swagger generation + `prisma validate` in CI | API/schema drift | CI |
| Smoke | `curl /health/ready`, demo login | Every deployment | DEPLOYMENT.md checklist |

Priorities, in order: (1) money and results correctness, (2) access control
and tenancy isolation, (3) workflow state transitions, (4) CRUD happy paths,
(5) UI polish. A green suite that never tests a wrong-role request is not
evidence of security.

## 2. Running tests

```bash
# From repo root
npm test                 # API unit tests
npm run test:e2e         # API e2e (needs test database, see below)
npm run typecheck        # api + web + mobile
npm run lint

# Directly
cd apps/api && npm test
cd apps/api && npm run test:e2e
cd apps/api && npx prisma validate
```

E2E setup: point `DATABASE_URL` at a **disposable** test database (never dev
or production data), run migrations, then the suite seeds its own fixtures:

```bash
docker compose up -d postgres redis
DATABASE_URL=postgresql://school_erp:school_erp_dev_password@localhost:5432/school_erp_test?schema=public \
  npx prisma migrate deploy   # from apps/api
```

CI (`.github/workflows/ci.yml`) provides ephemeral PostgreSQL 16 + Redis 7
services and runs typecheck, lint, API tests, builds, `prisma validate`, and
Docker builds on every push/PR to `main`/`develop`.

## 3. What must be tested (checklist for new features)

- [ ] Happy path for each new endpoint/workflow, asserting persisted state
- [ ] Permission denied for a role without the permission (403)
- [ ] Cross-tenant access returns 404; parent cannot read another child (IDOR)
- [ ] Validation failures return 400 with field messages; unknown fields rejected
- [ ] Workflow guards: double-approve, refund > paid, issue of on-loan book,
      timetable clash, over-capacity transport → 409/422 as documented
- [ ] Money: Decimal precision, partial payments, refund caps, invoice status transitions
- [ ] Idempotency: replayed payment key returns the original, no double charge
- [ ] Pagination envelope: totals, page bounds, `pageSize` cap
- [ ] Audit log row written for mutations

## 4. Test data rules

- Synthetic fixtures only — invented names, `@school.local` emails, fake
  phone numbers. Never copy production rows into tests or seeds.
- Each e2e suite creates its own school/users (or resets the test DB) so
  tests are order-independent and parallel-safe.
- Demo seed (`ChangeMe@123`) is for manual exploration, not a test dependency;
  tests create the principals they need.

## 5. Coverage & quality gates

- CI is the gate: typecheck, lint, tests, builds, Docker build must pass.
- Track API coverage for services/workflows; investigate drops in money,
  auth, and tenancy code first. Coverage percentage alone is not a target —
  the negative-case checklist above is.
- Flaky tests are bugs: fix or quarantine with an issue reference within one
  sprint; never retry-loop in CI to hide them.

## 6. Manual release pass

Before a school-facing release, walk the demo logins (README) through:
admission → enrol → attendance → marks → report card; invoice → payment →
refund; timetable conflict; book issue/return; announcement → notification;
certificate issue + public verify; parent mobile login → child fees/results.
Record the build/version tested in the release notes.
