#!/usr/bin/env bash
# Cai dat lan dau: tao .env (mat khau ngau nhien) roi chay toan bo he thong.
set -euo pipefail
cd "$(dirname "$0")/.."
DOMAIN="${1:-52-220-175-10.sslip.io}"
if [ ! -f .env ]; then
  echo "DOMAIN=$DOMAIN" > .env
  echo "DB_PASSWORD=$(openssl rand -hex 24)" >> .env
  echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .env
  chmod 600 .env
  echo "Da tao file .env"
else
  echo "Da co .env, giu nguyen"
fi
docker compose up -d --build
echo
echo "Xong. Mo trinh duyet: https://$(grep ^DOMAIN= .env | cut -d= -f2)/setup"
