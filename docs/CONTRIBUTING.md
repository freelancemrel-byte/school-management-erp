# Contributing

## Getting set up

Follow the README quick start (Docker) or local-dev path. Before your first
PR, run the full local gate:

```bash
npm install
npm run typecheck
npm run lint
npm test
docker compose up --build   # smoke: login as admin@school.local
```

## Branching

Trunk-based with short-lived branches off `main` (`develop` may be used as an
integration branch for larger programmes — CI watches both):

| Prefix | Use |
|---|---|
| `feat/<module>-<slug>` | New feature (e.g. `feat/fees-partial-refund`) |
| `fix/<slug>` | Bug fix |
| `chore/<slug>` | Tooling, deps, docs-only infra |
| `hotfix/<slug>` | Urgent production fix off the release tag |

Keep branches small and mergeable within days, not weeks. Rebase on `main`
before requesting review; resolve conflicts in the branch, not in review.

## Commits

Conventional Commits, imperative mood, scope = module/app:

```
feat(fees): add partial refund with idempotency key
fix(attendance): prevent duplicate bulk register for same date
docs(security): document refresh-token reuse detection
chore(deps): bump prisma to 6.x
```

One logical change per commit. Never commit `.env`, secrets, `node_modules`,
build output, or real student data — fixtures must be synthetic.

## Pull requests

- Title = the squash-merge commit subject (Conventional Commits format).
- Description: what + why, screenshots for UI changes, migration notes,
  test evidence (commands run), and rollout/rollback notes for risky changes.
- Size: aim < ~400 changed lines excluding generated files/lockfiles.
  Split schema, API, and UI into stacked PRs when a feature is large.
- CI must be green: install, `prisma validate`, typecheck, lint, API tests,
  web+api build, Docker build (`.github/workflows/ci.yml`).
- Database migrations: include the generated migration SQL, state whether it
  is backward compatible, and never edit a migration that has merged.

## Code review

- At least **one approving review**; **two** for auth/RBAC, fees/payments,
  payroll, migrations, and anything touching `schoolId` scoping.
- Reviewers check: permission declared on new routes, tenant + ownership
  scoping, money as `Decimal`, idempotency on money movement, audit logging,
  negative tests (wrong role/school/owner → 403/404), no secrets/PII in logs.
- Authors respond to every comment (fix or reasoned pushback); reviewers
  re-check promptly. Prefer small follow-up PRs over scope creep.

## Code ownership

Suggested `CODEOWNERS` (adapt handles to your org):

```
apps/api/src/auth/        @org/security @org/backend
apps/api/prisma/          @org/backend
apps/api/src/fees/        @org/backend @org/finance-domain
apps/web/                 @org/frontend
apps/mobile/              @org/mobile
packages/shared/          @org/backend @org/frontend
docs/                     @org/tech-writing
docker-compose.yml nginx/ .github/ scripts/   @org/devops
```

Ownership means review responsibility and being paged for breakage in that
area — not gatekeeping. Cross-cutting changes notify all affected owners.

## Releases & versioning

Semantic Versioning (`MAJOR.MINOR.PATCH`) for the product as a whole:

- **MAJOR** — breaking API (`/api/v2`), breaking migration, removed features
- **MINOR** — new modules/features, additive API, new permissions/roles
- **PATCH** — bug fixes, security patches, docs

Release flow: bump version (root `package.json`) → update
`docs/CHANGELOG.md` (Keep a Changelog format: Added/Changed/Fixed/Security)
→ tag `vX.Y.Z` → CI builds images tagged with version + git SHA → deploy per
DEPLOYMENT.md checklist → announce with migration/upgrade notes.

Security fixes: patch on `main` and backport to the current release line;
disclose in the changelog under **Security** once deployed.

## Reporting bugs & requesting features

Include: role used, module/screen, steps, expected vs actual, API error
envelope (statusCode/message/path/timestamp), and whether it reproduces with
seed data. **Never paste real student/parent PII, passwords, or tokens** into
issues — redact and use demo accounts.
