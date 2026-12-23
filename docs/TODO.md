# To do

Known gaps, most important first. Move an item out when it ships.

## Analytics (PostHog)

- [ ] **Analytics counted as necessary.** The cookie banner lists PostHog (analytics, returning-visitor recognition,
      error tracking) as necessary, always on. EU/UK rules (GDPR, ePrivacy/PECR) usually treat analytics as optional,
      needing opt-in. Check with someone who knows the law before marketing to EU/UK players; the fallback is PostHog's
      cookieless mode until the visitor opts in.

## Profile and XP

- [ ] **Wins are reported by the phone.** The server recomputes XP but trusts the phone's win/loss. Record results
      on the server (the Room knows the outcome) if leaderboards ever matter.

## Privacy

- [ ] **`/privacy` has no contact address, and accounts can't be deleted in the app.** Add both before marketing.
      The page describes what the code stores; have it checked by someone who knows the law.

## Rooms

- [ ] **`POST /rooms` has no rate limit.** A script could create rooms without end (each lives 30 days).
- [ ] **A host who leaves after a game ends takes the room with them.** Nobody else can start the next game.

## Accounts

- [ ] **Cloudflare Access app on `/admin`** still exists in the Cloudflare dashboard; delete it (Supabase handles admin
      sign-in now).
