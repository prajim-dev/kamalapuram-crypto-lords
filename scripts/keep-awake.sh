#!/bin/sh
# Keeps a free Supabase project from pausing after 7 days without traffic.
# One tiny request a day: ping() returns 'ok' and touches no data.
# Usage: SUPABASE_URL=https://<ref>.supabase.co SUPABASE_KEY=<publishable key> sh scripts/keep-awake.sh
set -eu
if [ -z "${SUPABASE_URL:-}" ] || [ -z "${SUPABASE_KEY:-}" ]; then
  echo "SUPABASE_URL or SUPABASE_KEY not set; nothing to ping."
  exit 0
fi
reply=$(curl -fsS --retry 3 --retry-delay 10 -X POST "$SUPABASE_URL/rest/v1/rpc/ping" \
  -H "apikey: $SUPABASE_KEY" -H "Content-Type: application/json" -d '{}')
echo "Supabase replied: $reply"
[ "$reply" = '"ok"' ]
