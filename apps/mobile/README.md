# Greenwood School — Mobile App

Expo SDK 54 + React Native 0.81 + React 19.1 + TypeScript (strict) app for
**students and parents** of the Enterprise School Management ERP. It talks to
the NestJS API (`apps/api`, port 4000, base path `/api/v1`) using a bearer
token and the parent/student-scoped `/me/*` endpoints from `CONTRACT.md`.

## Screens

- **Login** — email/password (`POST /auth/login`); demo accounts
  `student@school.local` / `parent@school.local`, password `ChangeMe@123`.
- **Home** — role-based dashboard (attendance %, fees due, homework count,
  unread notifications, latest attendance) with links to the stack screens.
- **Child selector** (parents) — chips from `GET /me/children`; the selected
  child scopes every `/me/*` call via `?studentId=` and is remembered.
- Bottom tabs: **Home, Attendance, Timetable, Homework** (homework +
  assignments), **Notifications** (tap to mark read, best-effort).
- Stack: **Results** (report-card summary), **Fees** (balance, invoices,
  receipts, pay-online via `POST /payments`), **Announcements**,
  **Leave request** (parent submit + history), **Profile** (change password,
  biometric toggle, push opt-in, sign out).

Every data screen has loading, empty, and error-with-retry states, plus
pull-to-refresh. English UI throughout.

## Run it

Prerequisite: the API running and seeded (see `apps/api`), reachable from the
device/emulator.

```bash
cd apps/mobile
npm install
cp .env.example .env   # then set EXPO_PUBLIC_API_URL (see below)
npx expo start
```

- **Expo Go**: scan the QR code with Expo Go (Android) / Camera (iOS).
  Note: push notifications and some native modules are limited in Expo Go
  on newer SDKs — the app guards those calls and keeps working.
- **Dev build** (recommended for push/biometrics):
  `npx expo run:android` or `npx expo run:ios` (needs Android Studio / Xcode),
  or build with EAS: `npx eas build --profile development`.
- Typecheck: `npm run typecheck` (`tsc --noEmit`, strict, `skipLibCheck`).

### API URL per target (`EXPO_PUBLIC_API_URL`, restart Expo after changing)

| Target | Value |
| --- | --- |
| iOS simulator, web | `http://localhost:4000/api/v1` (default) |
| Android emulator | `http://10.0.2.2:4000/api/v1` |
| Physical device (same Wi-Fi) | `http://<your-computer-LAN-IP>:4000/api/v1` |
| Deployed API | `https://<your-domain>/api/v1` |

The API must listen on `0.0.0.0:4000` (not only localhost) for emulator/device
access, and cleartext HTTP to a LAN IP may need an Android network-security
exception in a production build — use HTTPS in production.

## How it works

- **Auth/session**: token in `expo-secure-store` (Keychain/Keystore) with an
  in-memory fallback on web; never in AsyncStorage. On launch the token is
  verified with `GET /auth/me`; any `401` ends the session and returns to
  Login. Logout calls `POST /auth/logout`, then wipes token, user, selected
  child, and the offline cache.
- **API client** (`src/api.ts`): bearer header, standardized error parsing
  (`{statusCode, message, …}`), friendly unreachable-server message, and
  list normalisation (paginated envelope or bare array). `/me/*` payload
  types are deliberately loose (`src/types.ts`) so API field additions do
  not break screens.
- **Offline cache** (`src/cache.ts`, `src/hooks.ts`): last successful
  attendance / timetable / homework / results / fees / notifications /
  announcements / home payloads are cached in AsyncStorage and shown —
  labelled “Offline — showing saved data from …” with a *last updated* note —
  when a fetch fails.
- **Push notifications** (`src/notifications.ts`): foreground handler,
  Android channel, permission request, Expo push-token retrieval, and a
  best-effort `POST /me/push-token` registration (failures swallowed if the
  endpoint does not exist yet). **Server push still needs credentials**: an
  EAS `projectId` in `app.json` (`extra.eas.projectId`, currently blank),
  APNs key / FCM credentials via EAS, and API code to store tokens and send
  via the Expo Push Service. In-app notifications work without any of that.
- **Biometric unlock** (`src/biometric.ts`): optional, off by default,
  enabled from Profile; guarded on web / no hardware / not enrolled (never
  locks the user out). It gates the on-device session only.
- **Fees payment**: “Pay online” posts to `POST /payments` with an
  idempotency key. If the school has not configured a payment gateway, the
  API error is shown with a note to pay at the office — the app never fakes
  a successful payment.

## Project layout

```
App.tsx                  entry (SafeArea + AuthProvider + navigator)
app.json                 Greenwood School, com.greenwood.school (iOS + Android)
src/api.ts               API client, session-expiry hook
src/auth.tsx             auth context, child selection, /me/children
src/storage.ts           SecureStore wrapper (+ memory fallback)
src/cache.ts, hooks.ts   offline cache + useFetch (loading/error/retry)
src/notifications.ts     push setup/registration (guarded)
src/biometric.ts         optional biometric unlock (guarded)
src/navigation.tsx       bottom tabs + native stack, lock screen
src/components.tsx       cards, states, child selector, badges
src/screens/*.tsx        Login, Home, Attendance, Timetable, Homework,
                         Results, Fees, Notifications, Announcements,
                         LeaveRequest, Profile
assets/                  placeholder icon/splash (solid green) — replace
                         with real artwork before release
```

## Honest limits

- **Not run on an emulator/device in this environment** — verified by
  `tsc --noEmit` only. First real run may surface native-module or
  navigation issues that typechecking cannot.
- The API was not running while this was built, so `/me/*` response shapes
  are coded defensively from `CONTRACT.md`, not observed live. Fields the
  API names differently will show as “—”/empty rather than crash; align
  `src/types.ts` once the API is up.
- `GET /me/assignments`, `GET /me/announcements`, `GET /me/leave-requests`,
  `PATCH /notifications/:id/read`, and `POST /me/push-token` are not in the
  contract; calls to them are guarded with fallbacks (general list endpoints
  or silent skip). Leave submission uses `POST /leave-requests` with
  `{studentId, fromDate, toDate, reason}` — confirm field names with the API.
- Push delivery needs the EAS/APNs/FCM credentials described above; only
  the client half is implemented.
- Icon/splash are solid-colour placeholders.
- No app-store/EAS build configuration beyond `app.json` basics.
