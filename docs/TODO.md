# To do

Known gaps, most important first. Move an item out when it ships.

## Analytics (PostHog)

- [ ] **Ad blockers hide visitors.** Many blockers stop requests to `*.posthog.com`, so those visitors send no
      analytics and no errors. Fix: serve PostHog through our own domain (a reverse proxy on the Worker, e.g.
      `/ingest/*` → `us.i.posthog.com`, and `api_host: '/ingest'` with `ui_host` set to the PostHog app).
      See https://posthog.com/docs/advanced/proxy.
- [ ] **Errors before consent are lost.** Browser errors are only sent after the visitor accepts the cookie banner.
      Consider PostHog's cookieless mode for declined/undecided visitors (needs enabling in project settings).
- [ ] **Nearby server errors aren't reported.** `apps/server/src/nearby.ts` (players on the same network) doesn't call
      `reportError` yet; the Worker and the Room do.
- [ ] **Privacy policy page.** The cookie banner has nowhere to link to.

## Profile and XP

- [ ] **XP can be farmed.** Starting a game and ending it straight away from the host menu still earns the finish XP.
      Needs each game to say whether a winner is possible, and a minimum length.
- [ ] **Wins are reported by the phone.** The server recomputes XP but trusts the phone's win/loss. Record results
      on the server (the Room knows the outcome) if leaderboards ever matter.

## Accounts

- [ ] **No "forgot password".** Supabase supports a reset email; we have no page for it.
- [ ] **Sign-in is only reachable from the profile sheet.** No sign-in link on the home page.
- [ ] **Cloudflare Access app on `/admin`** still exists in the Cloudflare dashboard; delete it (Supabase handles admin
      sign-in now).
