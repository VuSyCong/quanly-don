#!/usr/bin/env bash
# Cap nhat phien ban moi: lay code moi, build lai, khoi dong lai.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull
docker compose up -d --build
# Caddyfile đổi (tên miền) thì Caddy nạp lại cấu hình. Cấu hình lỗi thì Caddy giữ cấu hình cũ, chỉ báo lỗi (web không sập).
if ! docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/tmp/caddy-reload.log 2>&1; then
  echo "CANH BAO: Caddy khong nap duoc cau hinh moi (van chay cau hinh cu):"
  tail -5 /tmp/caddy-reload.log
fi
# Dọn bộ nhớ tạm của các lần build cũ để ổ không đầy dần (không đụng dữ liệu)
docker image prune -f >/dev/null
docker builder prune -f --filter until=24h >/dev/null
echo "Da cap nhat xong."
