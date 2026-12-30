# Environment Variables

Canonical list with local defaults in [`.env.example`](../.env.example).
Copy it to `.env` for local work; inject via your platform/secret manager in
production. **Never commit a real `.env`.** Variables prefixed `NEXT_PUBLIC_` /
`EXPO_PUBLIC_` are shipped to clients — never put secrets in them.

## General

| Variable | Default (local) | Required | Description |
|---|---|---|---|
| `NODE_ENV` | `development` | Yes | `development` / `test` / `production`. Production enables secure cookies, stricter logging, disables dev conveniences |
| `APP_NAME` | `School Management ERP` | No | Display name in emails/notifications |
| `LOG_LEVEL` | `info` | No | `debug` / `info` / `warn` / `error` |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost` | Yes (prod) | Comma-separated exact browser origins allowed to call the API. No wildcards in production |

## Host ports (Docker Compose only)

| Variable | Default | Description |
|---|---|---|
| `WEB_PORT` | `3000` | Host port → web container |
| `API_PORT` | `4000` | Host port → api container |
| `NGINX_PORT` | `80` | Host port → nginx |
| `POSTGRES_PORT` | `5432` | Host port → postgres (do not expose in production) |
| `REDIS_PORT` | `6379` | Host port → redis (do not expose in production) |
| `MINIO_PORT` | `9000` | Host port → MinIO S3 API |
| `MINIO_CONSOLE_PORT` | `9001` | Host port → MinIO console |

## Database

| Variable | Default (local) | Required | Description |
|---|---|---|---|
| `POSTGRES_DB` | `school_erp` | Compose | Database name created by the postgres image |
| `POSTGRES_USER` | `school_erp` | Compose | Database user |
| `POSTGRES_PASSWORD` | `school_erp_dev_password` | Compose | **Change in production.** Also used to build the API's `DATABASE_URL` inside Compose |
| `DATABASE_URL` | `postgresql://school_erp:…@localhost:5432/school_erp?schema=public` | Yes | Prisma connection string. Inside Compose the api service overrides host to `postgres:5432`. Add `?connection_limit=` / PgBouncer params when scaling |

## Redis / queues

| Variable | Default | Required | Description |
|---|---|---|---|
| `REDIS_URL` | `redis://localhost:6379` | Yes | BullMQ queues, cache, rate-limit counters. Inside Compose overridden to `redis://redis:6379`. Use `rediss://` + auth for managed Redis |

## Auth / JWT

| Variable | Default (local) | Required | Description |
|---|---|---|---|
| `JWT_ACCESS_SECRET` | dev-only placeholder | **Yes** | Signs access tokens. `openssl rand -hex 32`. Rotating logs everyone out |
| `JWT_REFRESH_SECRET` | dev-only placeholder | **Yes** | Signs refresh tokens; must differ from access secret |
| `JWT_ACCESS_TTL` | `15m` | No | Access-token lifetime (`15m`, `1h`, …) |
| `JWT_REFRESH_TTL` | `7d` | No | Refresh-token lifetime; rotation on every use |
| `MFA_ISSUER` | `SchoolERP` | No | TOTP issuer label in authenticator apps |
| `AUTH_RATE_LIMIT_MAX` | `10` | No | Max login attempts per window per IP/account |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | `900` | No | Login rate-limit window |

## API

| Variable | Default | Required | Description |
|---|---|---|---|
| `PORT` | `4000` | No | API listen port inside its process/container |
| `UPLOAD_MAX_MB` | `10` | No | Max document upload size (keep nginx `client_max_body_size` above this) |
| `UPLOAD_ALLOWED_MIME` | `application/pdf,image/png,image/jpeg,image/webp` | No | Upload MIME allowlist (content is also sniffed) |

## Web & mobile (public, build-time)

| Variable | Default | Description |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | API base for the browser. **Inlined at web build time** — rebuild web after changing. Production: `https://<domain>/api/v1` |
| `EXPO_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | API base for mobile. On a real device use your LAN IP or production URL, not `localhost` |

## Object storage (S3-compatible)

| Variable | Default (local) | Required | Description |
|---|---|---|---|
| `MINIO_ROOT_USER` | `minioadmin` | Compose | MinIO root user; also the API's S3 access key locally |
| `MINIO_ROOT_PASSWORD` | `minioadmin_dev_password` | Compose | **Change in production** (or replace MinIO with real S3) |
| `S3_ENDPOINT` | `http://localhost:9000` | Yes | S3 endpoint. Inside Compose overridden to `http://minio:9000`. AWS: leave provider default/`https://s3.<region>.amazonaws.com` |
| `S3_REGION` | `us-east-1` | Yes | Bucket region |
| `S3_BUCKET` | `school-erp` | Yes | Private bucket for documents/photos/certificates |
| `S3_ACCESS_KEY_ID` | `minioadmin` | Yes | Access key (least-privilege IAM user in production) |
| `S3_SECRET_ACCESS_KEY` | `minioadmin_dev_password` | Yes | Secret key — secret-manager only in production |
| `S3_FORCE_PATH_STYLE` | `true` | No | `true` for MinIO; `false` for AWS S3 virtual-hosted style |

## Seed

| Variable | Default | Description |
|---|---|---|
| `SEED_SCHOOL_NAME` | `Greenwood International School` | Demo school created by `db:seed` |
| `SEED_CURRENCY` | `INR` | School currency code |
| `SEED_TIMEZONE` | `Asia/Kolkata` | School IANA timezone (storage stays UTC) |
| `SEED_DEMO_PASSWORD` | `ChangeMe@123` | Password for the 12 demo users (`mustChangePassword=true`). Change/disable demo seeding outside local dev |

## External providers (optional — features inert until set)

| Variable | Default | Description |
|---|---|---|
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | — / `587` / `false` | Outbound email server |
| `SMTP_USER` / `SMTP_PASSWORD` | — | SMTP credentials |
| `SMTP_FROM` | `no-reply@school.local` | From address (use a verified domain in production: SPF/DKIM/DMARC) |
| `SMS_PROVIDER` / `SMS_API_KEY` / `SMS_SENDER_ID` | — | SMS adapter credentials (provider-specific) |
| `EXPO_ACCESS_TOKEN` | — | Expo push notifications access token |
| `FCM_SERVER_KEY` | — | Firebase Cloud Messaging (native push builds) |
| `PAYMENT_PROVIDER` / `PAYMENT_API_KEY` / `PAYMENT_WEBHOOK_SECRET` | — | Payment gateway (e.g. Razorpay/Stripe). Ledger payments work without it; online collection requires it plus webhook verification |

## Precedence

1. Real environment (platform/secret manager) — highest
2. `.env` file (local/Compose `env_file`)
3. Compose `environment:` overrides for container-internal URLs
   (`DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT` point at service names)
4. Code defaults — development-safe only; production must set secrets explicitly
