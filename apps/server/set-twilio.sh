#!/usr/bin/env bash
# Gives a site its key to Twilio, for texted sign-in codes: `apps/server/set-twilio.sh test` or `live`. Asks for both values; nothing is shown or saved here.
# First make the key at Twilio: Account > API keys & tokens > Create API key, type Standard.
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in live) worker=cardtable-live ;; test) worker=cardtable ;; *) echo "usage: set-twilio.sh live|test" >&2; exit 1 ;; esac
read -rp 'Key SID (starts with SK): ' key
[[ $key =~ ^SK[0-9a-f]{32}$ ]] || { echo 'That is not a key SID.' >&2; exit 1; }
read -rsp 'Secret (hidden): ' secret; echo
code=$(printf 'user = "%s:%s"' "$key" "$secret" | curl -s -o /dev/null -w '%{http_code}' -K - https://verify.twilio.com/v2/Services/VA6dc7ab4193efef43b55e706cfc1f4e0d)
[ "$code" != 401 ] || { echo 'Twilio refused this key and secret. Nothing changed.' >&2; exit 1; }
printf %s "$key" | npx wrangler secret put TWILIO_API_KEY --name "$worker"
printf %s "$secret" | npx wrangler secret put TWILIO_API_SECRET --name "$worker"
