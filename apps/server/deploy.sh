#!/usr/bin/env bash
# Builds the web app and deploys it with the server as one Cloudflare Worker: `pnpm run cf:deploy live` or `pnpm run cf:deploy test`.
set -euo pipefail
case "${1:-}" in
  live)
    # Cafes: SLUG.unseriousgames.app. Needs a proxied DNS record for * in Cloudflare, and a token that may edit Workers routes.
    worker=cardtable-live site=https://banter.unseriousgames.app cafes=unseriousgames.app neon=https://ep-damp-king-bsvszf0z
    where=(--domain banter.unseriousgames.app --domain unseriousgames.app --domain www.unseriousgames.app --route '*.unseriousgames.app/*')
    ;;
  test)
    worker=cardtable site=https://cardtable.playcardtable.workers.dev cafes= neon=https://ep-steep-brook-bsulftxb where=()
    unset NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN NEXT_PUBLIC_POSTHOG_HOST POSTHOG_API_KEY # testing stays out of the live numbers
    ;;
  *) echo "usage: deploy.sh live|test" >&2; exit 1 ;;
esac
export NEXT_PUBLIC_SERVER_URL=$site NEXT_PUBLIC_CAFE_DOMAIN=$cafes
# Each site has its own Neon branch: its sign-in address, and a Hyperdrive that holds its database connection.
: "${HYPERDRIVE_ID:?set it to the Hyperdrive of this site}"
trap 'rm -f wrangler.deploy.jsonc' EXIT
sed "s/HYPERDRIVE_ID/$HYPERDRIVE_ID/" wrangler.jsonc > wrangler.deploy.jsonc
(cd ../web && pnpm build)
wrangler deploy -c wrangler.deploy.jsonc --name "$worker" ${where[@]+"${where[@]}"} --assets ../web/out --var "ALLOWED_ORIGIN:$site" --var "CAFE_DOMAIN:$cafes" \
  --var "NEON_AUTH_URL:$neon.neonauth.c-7.ap-southeast-1.aws.neon.tech/neondb/auth" \
  --var "POSTHOG_PROJECT_TOKEN:${NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN:-}" --var "POSTHOG_HOST:${NEXT_PUBLIC_POSTHOG_HOST:-}"
