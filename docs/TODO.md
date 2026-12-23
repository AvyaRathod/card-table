# To do

Known gaps, most important first. Move an item out when it ships.

## Analytics (PostHog)

- [ ] **Analytics counted as necessary.** The cookie banner lists PostHog (analytics, returning-visitor recognition,
      error tracking) as necessary, always on. EU/UK rules (GDPR, ePrivacy/PECR) usually treat analytics as optional,
      needing opt-in. Check with someone who knows the law before marketing to EU/UK players; the fallback is PostHog's
      cookieless mode until the visitor opts in.

- [ ] **Dashboard needs the new events.** The code sends the events listed in `Events` (apps/web/src/analytics.ts); add
      game nights, joins, refusals and time played to the PostHog dashboard.
- [ ] **Crash reports show minified code.** Source maps are not uploaded to PostHog (needs a PostHog key in CI).

## Profile and XP

- [ ] **Wins are reported by the phone.** The server recomputes XP but trusts the phone's win/loss. Record results
      on the server (the Room knows the outcome) if leaderboards ever matter.

## Privacy

- [ ] **`/privacy` has no contact address, and accounts can't be deleted in the app.** Add both before marketing.
      The page describes what the code stores; have it checked by someone who knows the law.

## Rooms

- [ ] **`POST /rooms` has no rate limit.** A script could create rooms without end (each lives 30 days).

## Accounts

- [ ] **Cloudflare Access app on `/admin`** still exists in the Cloudflare dashboard; delete it (Supabase handles admin
      sign-in now).
