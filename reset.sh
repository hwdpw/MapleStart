#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if docker info >/dev/null 2>&1; then
  DOCKER=(docker)
else
  DOCKER=(sudo docker)
fi
COMPOSE=("${DOCKER[@]}" compose)
PROFILE=()
if grep -qE '^APP_DOMAIN=.+' .env 2>/dev/null; then
  PROFILE=(--profile tls)
fi

echo "Stopping services..."
"${COMPOSE[@]}" "${PROFILE[@]}" down

echo "Removing ./data/postgres, ./data/uploads and ./data/caddy ..."
sudo rm -rf data/postgres data/uploads data/caddy

echo "Starting fresh stack..."
"${COMPOSE[@]}" "${PROFILE[@]}" up -d --build

echo
echo "Done. Admin password:"
echo "  grep ADMIN_PASSWORD .env"
echo
echo "Old named volumes (not used anymore):"
"${DOCKER[@]}" volume ls --format '{{.Name}}' 2>/dev/null | grep maplestart || true
