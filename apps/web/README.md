# School Management ERP — Web Frontend

Next.js 15.5 (App Router) + React 19 + TypeScript (strict) + Tailwind CSS 4.
Talks to the NestJS API (`apps/api`) at `NEXT_PUBLIC_API_URL`.

## Run locally

```bash
cd apps/web
cp .env.example .env.local   # adjust NEXT_PUBLIC_API_URL if needed
npm install
npm run dev                  # http://localhost:3000
```

The API must be running separately (default `http://localhost:4000/api/v1`).
The production build does **not** need the API: all data is fetched client-side.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build (standalone output) |
| `npm run start` | Serve the production build |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` (strict) |

## Demo logins

Password for all demo accounts: `ChangeMe@123` (password change required on first login).
Emails: `admin@`, `principal@`, `viceprincipal@`, `schooladmin@`, `accountant@`,
`teacher@`, `hr@`, `librarian@`, `transport@`, `receptionist@`, `student@`,
`parent@` — all `@school.local`. The login page has one-tap quick-fill buttons.

## Structure

- `lib/api.ts` — API client: base URL from `NEXT_PUBLIC_API_URL`, `credentials: 'include'`
  plus bearer token from `localStorage`, 15s timeout, standardized readable errors,
  list/get/create/update/delete helpers, login/logout/me/change-password, CSV download.
- `lib/resources.ts` — config for every API resource (columns, form fields with
  relation lookups, search placeholder, permission prefix, workflow row actions).
- `components/ResourceScreen.tsx` — generic list screen: debounced search, sortable
  columns, pagination, create/edit modal with validation, view modal, delete confirm,
  workflow actions (approve/reject, publish, return, compute results, refund…).
- `components/Shell.tsx` — protected app shell: sidebar grouped by module and filtered
  by the user's permissions (SuperAdmin sees all), school name header, dark-mode toggle.
- `components/auth.tsx` — auth context; redirects to `/login`, and to
  `/change-password` when `mustChangePassword` is set.
- `app/(app)/` — dashboard (`GET /dashboard/stats`), generic `/[resource]` screens, and
  dedicated workflows: `attendance-mark` (bulk), `marks-entry` (bulk + compute results),
  `operations` (generate invoice, record payment, issue book/certificate, generate
  payroll, publish announcement), `reports` (preview + CSV), `settings` (school profile).
- `app/print/` — print views with school header from the API:
  `invoice/[id]`, `report-card/[studentId]?examinationId=`, `certificate/[id]`,
  `timetable/[classId]`.

## Docker

```bash
docker build -t school-erp-web --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1 .
docker run -p 3000:3000 school-erp-web
```

## Notes / limits

- Relation selects load the first 100 records of the related resource.
- The dashboard reads `/dashboard/stats` defensively (several possible key names);
  missing values show as “—”.
- Document upload (`POST /documents/upload`) is not wired into the UI; documents can
  be registered by URL in the Documents module.
