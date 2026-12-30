# Security

The ERP holds children's personal data, family contact details, fee ledgers
and payroll. Treat every control below as load-bearing, not decoration.

## 1. Threat model (STRIDE)

| Threat | Example in this system | Primary controls |
|---|---|---|
| **S**poofing | Credential stuffing against staff logins; stolen refresh token | bcrypt hashing (cost 12), login rate limiting + lockout, short-lived access tokens, refresh rotation with reuse detection, MFA-ready design for privileged roles (TOTP enrollment not yet enabled), forced password change for seeded accounts |
| **T**ampering | Editing another student's marks/fees via crafted IDs; modifying amounts in transit | RBAC permission guard on every route, `schoolId` + ownership scoping (IDOR defence), server-side total computation, TLS everywhere, DTO whitelisting (no mass assignment) |
| **R**epudiation | "I never approved that refund / changed those marks" | Append-only audit log (actor, action, entity, before/after, IP, timestamp) on all mutations and sensitive reads/exports |
| **I**nformation disclosure | Parent enumerating other children; public certificate verify leaking personal data; verbose errors | `/me/*` ownership checks, 404 (not 403) for cross-tenant IDs, verify endpoint returns minimal validity data, sanitised error envelope, private S3 bucket + signed URLs |
| **D**enial of service | Login flooding, huge uploads, unbounded list/report queries | Rate limiting (auth stricter), upload size/MIME caps, `pageSize` cap, report generation via queue, nginx body-size limit |
| **E**levation of privilege | Teacher calling payroll APIs; user editing own role/permissions | Permission strings checked server-side per route (UI hiding is cosmetic), role/permission administration restricted to `SUPER_ADMIN`/`SCHOOL_ADMIN`, `schoolId`/`role` never accepted from client input |

Assets in priority order: student/parent PII, credentials & tokens, fee and
payroll ledgers, examination results, audit trail integrity, availability
during school hours.

## 2. OWASP Top 10 mapping

| OWASP 2021 | How this system addresses it |
|---|---|
| A01 Broken Access Control | Default-deny RBAC guard; permission per route; tenant + ownership scoping on every query; IDOR tests in e2e suite |
| A02 Cryptographic Failures | bcrypt-hashed passwords (cost 12), hashed refresh tokens, TLS (nginx), secrets only via env, no secrets in repo/logs |
| A03 Injection | Prisma parameterised queries (no string-built SQL), DTO validation, output encoding in React, CSV formula-injection escaping in report exports |
| A04 Insecure Design | Threat model (this doc), workflow state checks (409/422 on illegal transitions), idempotent payments, capacity/conflict checks server-side |
| A05 Security Misconfiguration | Secure headers (API + nginx), CORS allowlist (`CORS_ORIGINS`), Swagger disabled or auth-gated in production if policy requires, default secrets flagged and must be rotated |
| A06 Vulnerable Components | Pinned known-stable versions, `npm audit` in CI/maintenance, Dependabot-style updates, minimal Docker images (Alpine) |
| A07 Auth Failures | Rate-limited login, generic credential errors, refresh rotation + reuse revocation, forced change of seeded passwords, MFA-ready |
| A08 Integrity Failures | Lockfiles committed, CI builds from source, migrations reviewed, payment idempotency keys, audit trail |
| A09 Logging & Monitoring | Structured logs with request IDs, audit log table, health endpoints, alert on repeated 401/403/429 |
| A10 SSRF | No user-supplied URL fetching; S3 endpoint from server config only; upload handling never follows client URLs |

## 3. Roles & permission matrix

12 roles. `SUPER_ADMIN` holds `*` (all permissions, cross-school). Everyone
else is bound to one school; `STUDENT`/`PARENT` additionally to their own /
their children's records via `/me/*`.

Legend: **F** full CRUD + workflows · **W** create/update (no delete) ·
**R** read · **S** self/children only · **—** no access

| Module group | SUPER_ADMIN | PRINCIPAL | VICE_PRINCIPAL | SCHOOL_ADMIN | ACCOUNTANT | TEACHER | HR_MANAGER | LIBRARIAN | TRANSPORT_MGR | RECEPTIONIST | STUDENT | PARENT |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Dashboard & reports | F | F | R | F | R (fees) | R (class) | R (staff) | R (library) | R (transport) | R | S | S |
| Admissions & enquiries | F | W (approve) | W | F | — | — | — | — | — | W | — | — |
| Students & parents | F | R | R | F | R | R (class) | — | R | R | W | S | S |
| Academics (classes/subjects) | F | W | W | F | — | R | — | R | — | R | S | S |
| Attendance & leave | F | R/W approve | W approve | F | — | W (own class) | W (staff) | — | — | R | S | S |
| Exams, marks, results | F | W (publish) | W | F | — | W (own subjects) | — | — | — | — | S | S |
| Fees, invoices, payments | F | R | R | R | F | — | — | — | — | R | S | S |
| Expenses | F | W approve | R | R | F | — | — | — | — | — | — | — |
| Timetable | F | W | W | F | — | R | — | — | R | R | S | S |
| Homework & assignments | F | R | R | R | — | F (own) | — | — | — | — | S (submit) | S |
| HR, employees, payroll | F | R | R | R | R (payroll) | S (own payslip) | F | — | — | — | — | — |
| Library | F | R | R | R | — | R | — | F | — | R | S (own loans) | S |
| Transport | F | R | R | R | — | — | — | — | F | R | S | S |
| Communication | F | F | W | F | — | W (class) | W (staff) | — | — | W | S | S |
| Inventory & purchases | F | W approve | R | F | R | — | — | — | — | — | — | — |
| Certificates | F | W (issue) | W | F | — | — | — | — | — | R | S | S |
| Users, roles, permissions | F | — | — | W (no role edit) | — | — | — | — | — | — | — | — |
| Audit logs | F | R | — | R | — | — | — | — | — | — | — | — |
| Documents/upload | F | W | W | F | W (finance) | W (class) | W (HR) | W | W | W | S | S |

The matrix is the *policy*; the seeded permission strings
(`students.read`, `fees.collect`, `payroll.generate`, …) are the *mechanism*.
When they disagree, fix the seed — never bypass the guard. Custom roles can
be composed from the same permission strings without code changes.

## 4. Authentication & sessions

- **Passwords:** bcrypt cost 12 with per-user salt (pure-JS bcryptjs for reliable Docker/CI builds; single swap point `src/common/utils/password.ts` for Argon2id),
  minimum length + breached-password check recommended at policy level.
  Seeded demo password `ChangeMe@123` with `mustChangePassword=true` —
  change or delete demo users before production use.
- **Tokens:** JWT access (default 15m) + refresh (default 7d) with
  **rotation on every refresh** and reuse detection (presenting an old
  refresh token revokes the whole session family). Refresh tokens stored
  hashed server-side.
- **Web transport:** httpOnly, `SameSite=Lax` cookies; `Secure` when behind
  HTTPS (always in production). CSRF risk is mitigated by SameSite + CORS
  allowlist + JSON content-type requirements; add CSRF tokens if cookie
  policy ever loosens.
- **Mobile transport:** Bearer header, tokens in Expo SecureStore
  (Keychain/Keystore), never AsyncStorage for refresh tokens on device.
- **MFA:** TOTP enrolment designed-in (`MFA_ISSUER`); enforce for
  `SUPER_ADMIN`, `PRINCIPAL`, `ACCOUNTANT`, `HR_MANAGER` in production.
- **Throttling:** login attempts rate-limited per IP + account
  (`AUTH_RATE_LIMIT_*`); generic "invalid credentials" errors.

## 5. Authorisation & IDOR defence

1. Every route declares required permission(s); the guard denies by default.
2. `schoolId` comes from the principal. Queries always filter by it.
3. Ownership scopes: teacher → assigned classes/subjects where configured;
   student → self; parent → linked children (`parent-students`).
4. Cross-tenant or unowned IDs return **404**, so existence is not leaked.
5. E2E tests must include negative cases: wrong role, wrong school, wrong
   parent, tampered IDs in workflow endpoints.

## 6. Uploads & files

- `POST /documents/upload`: extension + MIME allowlist
  (`UPLOAD_ALLOWED_MIME`), content sniffing, size cap (`UPLOAD_MAX_MB`),
  random object keys (never user filenames as paths), stored in a **private**
  S3 bucket; downloads via short-lived signed URLs after permission check.
- No executable content is served from the app origin; PDFs/images only by
  default. Add antivirus scanning (e.g. ClamAV) before accepting documents
  from untrusted users at scale.

## 7. Secrets & configuration

- All secrets via environment (`.env` locally, secret manager in production);
  `.env` is gitignored; `.env.example` contains only public dev defaults.
- Generate JWT secrets with `openssl rand -hex 32` (distinct access/refresh).
- Rotate on staff departure, suspected leak, and at least annually.
  Rotating JWT secrets invalidates sessions — schedule it.
- CI uses dummy secrets only; production secrets never enter GitHub Actions
  except as masked repository/environment secrets for deploy jobs.

## 8. Audit & accountability

Every mutation (and sensitive read/export) writes an audit record: actor,
role, school, action, entity + ID, before/after snapshot (secrets redacted),
IP, user agent, timestamp. Audit logs are read-only via API
(`audit-logs` list/detail for `SUPER_ADMIN`/`PRINCIPAL`/`SCHOOL_ADMIN`),
retained per school policy (recommend ≥ 1 academic year, archive beyond),
and included in backups.

## 9. Pre-production security checklist

- [ ] All default secrets rotated; demo users removed or passwords changed
- [ ] HTTPS enforced (nginx TLS + HSTS), `Secure` cookies verified
- [ ] MFA enforced for privileged roles
- [ ] `CORS_ORIGINS` set to exact production origins
- [ ] Swagger (`/api/docs`) disabled or restricted per policy
- [ ] Rate limits, upload caps, and body-size limits verified under load test
- [ ] Backups encrypted, off-host, restore tested (BACKUP_AND_RECOVERY.md)
- [ ] `npm audit` clean or risk-accepted; images scanned
- [ ] IDOR/negative-permission e2e tests green


## Security hardening pass (2026-12-30, pre-public-release)

- `mustChangePassword` enforced server-side: seeded/demo accounts can only
  change password / read profile / log out until the password is changed.
- Privilege-escalation guards: only SUPER_ADMIN assigns SUPER_ADMIN or mutates
  roles/permissions/schools; system roles immutable; admin-set passwords are
  random temporary values returned once, always forced-change.
- Own-row IDOR scoping for parent/student/teacher on generic CRUD, applied
  after client filters; fail-closed when a non-super user has no school.
- Uploads: magic-byte sniffing, executable/HTML/SVG rejection, random stored
  names, authenticated download with attachment + nosniff; no public /uploads.
- Financial integrity: workflow-only payments/refunds, server-recomputed
  invoice totals, idempotency conflict detection, serializable overpayment /
  over-refund checks, duplicate open-invoice guard.
- Injection: scalar-only filters, dangerous-key rejection, sort whitelist,
  plain-text policy for stored text, CSV formula-injection escaping.
- Sessions: tokenVersion revocation on password/role/status change, atomic
  refresh rotation with reuse revocation, CSRF origin check for cookie auth,
  login enumeration/timing hardening, certificate verify returns no PII.
- Web: cookie-only auth (no localStorage tokens), CSP + security headers,
  demo credentials hidden in production builds. Mobile: SecureStore tokens,
  no PII in AsyncStorage cache, cleartext API refused in release builds,
  biometric unlock fails closed.
- Infra: localhost-bound ports, env-required secrets with production guard,
  Redis password, nginx rate limiting + headers, backup script hardening.
- Known residuals: MFA design-ready not enabled; bcrypt cost 12 (Argon2id
  swap point documented); payment/SMS/email/push are provider adapters;
  CSP still allows inline scripts (Next.js bootstrap; nonce is future work).
