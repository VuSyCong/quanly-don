#!/usr/bin/env bash
# Sao luu database ra thu muc backups/ (giu 14 ban gan nhat).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
F="backups/qld-$(date +%Y%m%d-%H%M).sql.gz"
docker compose exec -T db pg_dump -U qld qld | gzip > "$F"
ls -1t backups/*.sql.gz | tail -n +15 | xargs -r rm --
echo "Da sao luu: $F"
