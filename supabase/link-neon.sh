#!/usr/bin/env bash
# One-time: lets GitHub's deploys reach the Neon project, and gives each site a Cloudflare Hyperdrive (pooled connection) to its Neon branch.
# Needs the neon, gh and wrangler tools signed in. Shows no keys or passwords.
set -euo pipefail
cd "$(dirname "$0")/../apps/server"
profile=cardtable
project=fancy-smoke-53397442
for need in NEON_API_KEY:secret HYPERDRIVE_TEST:variable HYPERDRIVE_LIVE:variable; do
  if gh "${need#*:}" list | grep -q "^${need%:*}[[:space:]]"; then echo "${need%:*} is already set; nothing changed." >&2; exit 1; fi
done
for pair in test:dev live:production; do
  site=${pair%:*}
  url=$(neon connection-string "${pair#*:}" --project-id "$project" --profile "$profile" | sed -E 's/channel_binding=[^&]*&?//; s/[?&]$//')
  id=$(npx wrangler hyperdrive list | grep " cardtable-$site " | grep -oE '[0-9a-f]{32}' | head -1 || true) # made by an earlier try
  [ -n "$id" ] || id=$(npx wrangler hyperdrive create "cardtable-$site" --connection-string="$url" --caching-disabled < /dev/null | grep -oE '[0-9a-f]{32}' | head -1)
  [ -n "$id" ] || { echo "No Hyperdrive for the $site site; stopped." >&2; exit 1; }
  gh variable set "HYPERDRIVE_$(echo "$site" | tr a-z A-Z)" --body "$id"
done
neon api-keys create --name github-actions --project-id "$project" --profile "$profile" -o json | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).key' | tr -d '\n' | gh secret set NEON_API_KEY
gh variable set NEON_PROJECT_ID --body "$project"
echo 'Linked: GitHub can reach this Neon project, and both sites have their database connection.'
