# Backup & Recovery

School records are legal and financial history. Backups are part of the
product, not an afterthought.

## 1. What to back up

| Data | Where | Method |
|---|---|---|
| PostgreSQL database | `postgres` volume / managed DB | `scripts/backup.sh` (pg_dump custom format) or PITR |
| Uploaded files | MinIO `minio-data` volume / S3 bucket | Bucket replication/versioning, or `mc mirror` / `aws s3 sync` |
| Configuration | `.env`, `docker-compose.yml`, nginx conf, TLS certs | Secret manager + git (never commit real `.env`) |
| Redis | Queues/cache | Not backed up — jobs are re-derivable; AOF persistence covers restarts |

A database backup without the file bucket (or vice versa) restores an
inconsistent system: document rows pointing at missing files. Back up both,
on the same schedule.

## 2. Backup script

```bash
./scripts/backup.sh                 # → ./backups/school-erp-YYYYMMDD-HHMMSS.dump
./scripts/backup.sh /mnt/backups    # custom output directory
```

Behaviour: uses `DATABASE_URL` + local `pg_dump` if available, otherwise runs
`pg_dump` inside the Compose `postgres` container. Custom format
(`--format=custom --no-owner --no-privileges`), fails loudly on empty output.
It does **not** delete old backups and does **not** copy off-host — schedule
both (below).

### Scheduling (example: nightly cron on the host)

```cron
# 01:30 daily: backup, then copy off-host, then prune local copies > 14 days
30 1 * * * cd /opt/school-erp && ./scripts/backup.sh >> /var/log/school-erp-backup.log 2>&1
45 1 * * * rclone copy /opt/school-erp/backups remote:school-erp-backups --max-age 25h
0 2 * * * find /opt/school-erp/backups -name '*.dump' -mtime +14 -delete
```

Retention recommendation: 14 daily + 8 weekly + 12 monthly (align with school
policy / local regulation). Encrypt off-host copies (rclone crypt, S3 SSE-KMS,
or age/gpg) — backups contain children's PII and payroll.

File bucket example:

```bash
# MinIO → S3-compatible target (or use bucket replication in production)
mc mirror --overwrite local/school-erp remote/school-erp-backup
```

## 3. Restore script

```bash
docker compose stop api web            # stop writers first
./scripts/restore.sh backups/school-erp-20261230-013000.dump
docker compose start api web
curl http://localhost:4000/api/v1/health/ready
```

- Accepts custom-format `.dump` (pg_restore `--clean --if-exists`) and
  plain `.sql` / `.sql.gz` (psql).
- Prompts for explicit `restore` confirmation — it **replaces** current data.
- Uses `DATABASE_URL` + local tools if present, else the Compose container.
- If the backup predates the current schema, run
  `docker compose exec api npx prisma migrate deploy` after restoring.
- Restore the file bucket to the matching point in time, then spot-check
  document downloads and a report card/invoice print view.

**Test restores quarterly** into a scratch environment and record the time
taken — that measurement is your real RTO.

## 4. Point-in-time recovery (PITR)

Nightly dumps give RPO up to 24 h. For tighter recovery on managed
PostgreSQL (RDS, Cloud SQL, Neon, Supabase, …) enable automated backups +
WAL archiving/PITR in the provider console; typical RPO ≤ 5 minutes.
Self-hosting PITR means configuring `archive_mode`/`archive_command` (or a
tool like pgBackRest/WAL-G) shipping WAL to object storage, plus periodic
base backups. Adopt it when the school cannot afford to re-enter a day of
attendance/fee collections — and rehearse a PITR restore before relying on it.

## 5. Disaster recovery targets

| Scenario | Mechanism | RPO | RTO |
|---|---|---|---|
| Accidental delete / bad migration | Restore last dump to scratch, extract rows, or full restore | ≤ 24 h (dump) | 1–4 h |
| Host/disk failure (Compose) | Rebuild host, `docker compose up`, restore DB + bucket | ≤ 24 h | 2–4 h |
| Managed DB failure | Provider failover / PITR | ≤ 5 min | ≤ 1 h |
| Ransomware / account compromise | Immutable off-host backups (object lock/versioning), rotate all secrets, restore to clean infra | ≤ 24 h | 4–24 h |

Set contractual RTO/RPO with the school; the table is a starting point, not a
promise. The two numbers that matter are measured by your last restore drill.

## 6. Checklist

- [ ] Nightly backup scheduled and monitored (alert on failure/missing file)
- [ ] Backups copied off-host, encrypted, with retention + immutability
- [ ] File bucket backed up on the same schedule
- [ ] Restore tested quarterly; RTO recorded
- [ ] `.env`/secrets recoverable from a secret manager (not only the host)
- [ ] Runbook owner named; school admin knows who to call
