#!/usr/bin/env bash
# Cap nhat phien ban moi: lay code moi, build lai, khoi dong lai.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull
docker compose up -d --build
# Dọn bộ nhớ tạm của các lần build cũ để ổ không đầy dần (không đụng dữ liệu)
docker image prune -f >/dev/null
docker builder prune -f --filter until=24h >/dev/null
echo "Da cap nhat xong."
