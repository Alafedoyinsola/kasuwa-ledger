#!/usr/bin/env bash
# Run on your own computer, once. Needs Sprites 2. Wakes the Sprite at 8 PM Lagos time to send the day's summary.
set -euo pipefail
SPRITE="${1:-kasuwa-ledger}"
fly sprites automations create -s "$SPRITE" evening-summary --cron '0 20 * * *' --timezone Africa/Lagos \
  --timeout 5m --after sleep_if_woken --exec -- sh -c 'cd /home/sprite/app && node --env-file=.env src/daily.js'
