#!/usr/bin/env bash
# Cap nhat phien ban moi: lay code moi, build lai, khoi dong lai.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull
docker compose up -d --build
docker image prune -f >/dev/null
echo "Da cap nhat xong."
