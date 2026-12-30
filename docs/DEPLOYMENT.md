# Deployment

## 1. Options at a glance

| Option | Shape | Best for |
|---|---|---|
| A. Docker Compose (default) | One host: nginx + web + api + postgres + redis + minio | Single school, pilot, on-prem |
| B. Managed services | Containers (ECS/Cloud Run/App Service/Kubernetes) + managed PostgreSQL/Redis/S3 | Production SaaS, HA needs |
| C. Split dev | Compose for postgres/redis/minio only; apps run with `npm run dev` | Local development (see README) |

The application code is identical across options; only environment and
infrastructure change.

## 2. Docker Compose deployment

```bash
cp .env.example .env
# Edit .env: rotate EVERY secret (openssl rand -hex 32), set CORS_ORIGINS,
# NEXT_PUBLIC_API_URL, strong POSTGRES_PASSWORD / MINIO_ROOT_PASSWORD.
docker compose up --build -d
docker compose exec api npx prisma migrate deploy
docker compose exec api npm run db:seed        # first install only
curl http://localhost:4000/api/v1/health/ready
```

Services (`docker-compose.yml`):

| Service | Image / build | Port | Notes |
|---|---|---|---|
| `postgres` | `postgres:16-alpine` | 5432 | Volume `postgres-data`, healthcheck `pg_isready` |
| `redis` | `redis:7-alpine` | 6379 | AOF persistence, volume `redis-data` |
| `minio` | `minio/minio` | 9000 / 9001 | S3 API + console, volume `minio-data`; create bucket `S3_BUCKET` on first run if the API does not auto-create it |
| `api` | `apps/api/Dockerfile` | 4000 | Waits for healthy postgres/redis; env from `.env` + Compose overrides |
| `web` | `apps/web/Dockerfile` | 3000 | `NEXT_PUBLIC_API_URL` baked in at **build** time |
| `nginx` | `nginx:1.27-alpine` | 80 | `/` → web, `/api/` → api (`nginx/nginx.conf`) |

Day-2 commands:

```bash
docker compose ps                 # status + health
docker compose logs -f api web    # logs
docker compose pull && docker compose up --build -d   # update
docker compose down               # stop (volumes kept)
docker compose down -v            # stop + DELETE data volumes (destructive)
```

> All service ports bind to `127.0.0.1` by default; only nginx (80/443)
> should be public. Secrets are env-required (no compose defaults) and a
> `secrets-guard` service refuses production startup while example/dev
> secrets remain. Redis runs with `--requirepass $REDIS_PASSWORD`.

## 3. Environment configuration

Every variable is documented in [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md).
Production minimums:

- `NODE_ENV=production`
- Fresh `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` (≥ 32 random bytes each)
- Strong `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD` (or real S3 credentials)
- `TRUST_PROXY=1` behind nginx; `SWAGGER_ENABLED=true` only if you want Swagger in production (off by default)
- Seed refuses production unless `ALLOW_DEMO_SEED=true` (demo installs only)
- `CORS_ORIGINS=https://erp.yourschool.edu` (exact origins, no wildcard)
- `NEXT_PUBLIC_API_URL=https://erp.yourschool.edu/api/v1` **before building web**
- `DATABASE_URL` / `REDIS_URL` pointing at managed services (option B)
- SMTP/SMS/push/payment keys only if those features are enabled

## 4. nginx + TLS

`nginx/nginx.conf` ships an HTTP server block for local use. For production:

1. Point DNS (`erp.yourschool.edu`) at the host.
2. Obtain certificates (Let's Encrypt via certbot, or your CA) and mount them
   into the nginx container (e.g. `/etc/nginx/certs`).
3. Add a `listen 443 ssl` server block reusing the same `location` rules,
   redirect port 80 → 443, enable HSTS (header is stubbed in the conf).
4. Verify cookies are `Secure` (API sets this when `NODE_ENV=production`
   behind HTTPS — confirm `X-Forwarded-Proto` is trusted by the API proxy
   settings) and that `NEXT_PUBLIC_API_URL` uses `https://`.
5. Rebuild the web image after changing `NEXT_PUBLIC_API_URL`:
   `docker compose up --build -d web`.

Alternatively terminate TLS at a cloud load balancer / Cloudflare and keep
nginx HTTP-only behind it — ensure forwarded-proto headers survive the chain.

## 5. CI/CD

`.github/workflows/ci.yml` runs on pushes/PRs to `main` and `develop`:

1. **quality job** — Node 22 (npm cache), install workspaces, `prisma validate`
   + `generate`, typecheck (api/web/mobile), lint, API tests (with ephemeral
   PostgreSQL 16 + Redis 7 services), build API and web.
2. **docker job** — builds `apps/api` and `apps/web` images and validates
   `docker-compose.yml` (`docker compose config`).

Deployment is intentionally not automated in the shipped workflow — add a
deploy job per environment (SSH + `docker compose pull/up`, or push images to
GHCR/ECR and roll your platform) with environment protection rules and masked
secrets. Recommended pipeline: merge to `main` → CI green → build & tag
images with the git SHA → deploy to staging → smoke test `/health/ready` +
login → promote to production → `prisma migrate deploy` runs **before** the
new API version takes traffic.

## 6. Scaling

- **API:** stateless — run N replicas behind nginx/ALB. Watch PostgreSQL
  connections; add PgBouncer when replicas × pool size grows.
- **Web:** Next.js standalone output scales the same way; static assets via CDN.
- **Workers:** BullMQ processors can run in the API process (default) or as a
  separate deployment of the same image with a worker entrypoint when queue
  load (report generation, notification fan-out) competes with requests.
- **Database:** vertical first; read replica for reports/analytics; partition
  `audit_logs`/`attendance` by term/year at very large scale.
- **Redis:** managed/clustered when queue throughput or cache hit-rate demands.
- **Storage:** MinIO → AWS S3 / Cloudflare R2 by changing `S3_*` env vars only.

## 7. Health checks & monitoring

| Check | Endpoint | Use |
|---|---|---|
| Liveness | `GET /api/v1/health` | Restart the container if this fails |
| Readiness | `GET /api/v1/health/ready` | Remove from load balancer if DB/Redis unreachable |
| Web | `GET /` on :3000 | Page renders |
| Postgres/Redis/MinIO | Compose healthchecks | `docker compose ps` shows `(healthy)` |

Alert on: readiness failures, 5xx rate, p95 latency, queue depth/failed jobs,
disk usage (DB + MinIO volumes), backup job failure, TLS expiry (< 14 days).
Ship container logs to your aggregator; the API logs structured JSON with
request IDs in production mode.

## 8. Release checklist

- [ ] CI green on the release commit; images tagged (semver + SHA)
- [ ] Backup taken (`scripts/backup.sh`) and copied off-host
- [ ] Migrations reviewed; `prisma migrate deploy` rehearsed on staging
- [ ] `.env` diff reviewed; new variables documented
- [ ] Smoke test: login, dashboard, one workflow per changed module, `/health/ready`
- [ ] Rollback plan: previous image tag + migration compatibility confirmed
- [ ] `docs/CHANGELOG.md` updated
