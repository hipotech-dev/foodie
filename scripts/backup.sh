#!/bin/sh
# Schedule daily with cron. Copy backups/ off the server. Restore: pg_restore -c -d "$DATABASE_URL" file.dump
set -eu
: "${DATABASE_URL:?}"
mkdir -p backups
pg_dump -Fc "$DATABASE_URL" > "backups/db-$(date +%F-%H%M).dump"
tar -czf "backups/uploads-$(date +%F).tar.gz" "${UPLOAD_DIR:-uploads}" 2>/dev/null || true
find backups -type f -mtime +14 -delete
