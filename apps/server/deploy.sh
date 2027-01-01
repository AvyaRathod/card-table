#!/usr/bin/env bash
# Builds the web app and deploys it with the server as one Cloudflare Worker: `pnpm run cf:deploy live` or `pnpm run cf:deploy test`.
set -euo pipefail
case "${1:-}" in
  live) worker=cardtable-live site=https://unseriousgames.app where=(--domain unseriousgames.app --domain www.unseriousgames.app) ;;
  test)
    worker=cardtable site=https://cardtable.playcardtable.workers.dev where=()
    unset NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN NEXT_PUBLIC_POSTHOG_HOST POSTHOG_API_KEY # testing stays out of the live numbers
    ;;
  *) echo "usage: deploy.sh live|test" >&2; exit 1 ;;
esac
export NEXT_PUBLIC_SERVER_URL=$site
# shortcut: the test site shares the live database, until it has a Supabase project (and a Hyperdrive id in wrangler.jsonc) of its own.
export NEXT_PUBLIC_SUPABASE_URL=https://fodrvlvxdaoddqhwwexb.supabase.co
export NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZvZHJ2bHZ4ZGFvZGRxaHd3ZXhiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4OTkxNDYsImV4cCI6MjExMjQ3NTE0Nn0.IHo2PCTMj4suHrcYQ0sEewjw0JM96eoOmr98QGhtW_g
(cd ../web && pnpm build)
wrangler deploy --name "$worker" ${where[@]+"${where[@]}"} --assets ../web/out --var "ALLOWED_ORIGIN:$site" \
  --var "POSTHOG_PROJECT_TOKEN:${NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN:-}" --var "POSTHOG_HOST:${NEXT_PUBLIC_POSTHOG_HOST:-}"
