#!/usr/bin/env bash
# Runs inside the Sprite: makes the webhook secret, starts the service and tells Telegram where to call.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
URL="${1:?give the Sprite URL}"
[ -f .env ] || printf 'WEBHOOK_SECRET=%s\nBASE_URL=%s\nPORT=8080\nBOOK=/home/sprite/book/book.db\n' "$(openssl rand -hex 32)" "$URL" > .env
sprite-env services create kasuwa --cmd node --args "--env-file=.env,src/server.js" --dir "$PWD" --http-port 8080 --no-stream
node --env-file=.env scripts/webhook.js
