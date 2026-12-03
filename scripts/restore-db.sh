#!/usr/bin/env bash
# Khoi phuc database tu 1 ban sao luu .sql.gz (tai tu S3, thu muc db/).
# Cach dung: ./scripts/restore-db.sh backups/qld-2026-12-03_0200.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
F="${1:-}"
if [ -z "$F" ] || [ ! -f "$F" ]; then
  echo "Can duong dan file .sql.gz, vi du: ./scripts/restore-db.sh backups/qld-2026-12-03_0200.sql.gz"
  exit 1
fi
gzip -t "$F" || { echo "File hong hoac khong phai .gz"; exit 1; }
echo "Se GHI DE toan bo database hien tai bang: $F"
read -r -p "Go 'khoi phuc' de tiep tuc: " OK
[ "$OK" = "khoi phuc" ] || { echo "Da huy."; exit 1; }
echo "Sao luu database hien tai truoc khi ghi de..."
./scripts/backup.sh
echo "Tam dung web..."
docker compose stop web
gunzip -c "$F" | docker compose exec -T db psql -U qld -d qld -v ON_ERROR_STOP=1 -q
docker compose start web
echo "Da khoi phuc xong tu $F"
