# Partner cafes: build prompt

Status: green light given 2026-12-30: build both rounds on the branch `partner-cafes`, then push that branch. Written against commit `5b3b7b6` on `dev`.

This file is the single source of truth for the project. The lead agent and every subagent read all of Part 1 and Part 2, then their own section in Part 4. If code and this file disagree, stop and tell the lead; don't guess.

- [Part 1. What we are building](#part-1-what-we-are-building)
- [Part 2. Shared contract](#part-2-shared-contract)
- [Part 3. How the work is run](#part-3-how-the-work-is-run)
- [Part 4. Agent briefs](#part-4-agent-briefs)
- [Part 5. Checks before the owner sees it](#part-5-checks-before-the-owner-sees-it)
- [Part 6. Decisions, risks and what the owner must supply](#part-6-decisions-risks-and-what-the-owner-must-supply)

---

# Part 1. What we are building

## 1.1 In one paragraph

Card Table becomes one app that many partner cafes can make their own. A cafe is **data, not a copy of the code**: one repository, one deployment, one database. We (the super admin) add a cafe. The cafe's own admin sets its look, games, questions, tables and promotions. Every table has its own QR code. Scanning it opens a **table session**: one group's stay at one table. Sessions give the cafe live tables, bills and promotions, and give both of us real numbers on how play relates to time and spend.

## 1.2 Goals

1. Adding a cafe takes minutes and never needs a deploy.
2. A cafe can change its look, games and offers alone, and can't break the app or reach another cafe.
3. A photo of a QR code, or a saved link, is worth nothing away from the table.
4. Each table's stay, group, games and bill are recorded well enough to compare honestly.
5. With no cafes added, Card Table looks and works exactly as it does today.

## 1.3 Not in this project

Do not build these, and do not add "for later" code for them beyond what Part 2 names.

- Loyalty points (sessions and redemptions are recorded so it can be added)
- Billing cafes for the service
- Taking guests' payments
- A connector to any cafe billing (POS/ERP) system
- Custom domains, or a separate installable app per cafe
- NFC tags
- One group spread over two tables
- Emailing invites (the super admin copies a link)

## 1.4 Who does what

| | Super admin | Cafe admin | Cafe staff | Guest |
|---|---|---|---|---|
| Add, pause, edit any cafe | Yes | | | |
| Invite cafe admins | Yes | Own cafe | | |
| Invite staff | Yes | Own cafe | | |
| Theme, logo, name, welcome text | Yes | Own cafe | | |
| Games on/off **everywhere**, testing stage, go-live checklist, inbox | Yes | | | |
| Hide or feature games | Yes | Own cafe | | |
| Shared question packs | Yes | | | |
| The cafe's own question packs | Yes | Own cafe | | |
| Tables and their QR codes | Yes | Own cafe | | |
| Promotions | Yes | Own cafe | | |
| Reports | All cafes | Own cafe | | |
| Live tables, codes, restart, remove a phone | Yes | Own cafe | Own cafe | |
| Bills, redeeming offers | Yes | Own cafe | Own cafe | |
| Open or join a table, play, ask for the bill, claim an offer | | | | Yes |

"Super admin" is today's `admin` role in `profiles.role`; don't rename it in the database. A game the super admin switches off is off in every cafe.

## 1.5 The guest's visit, start to finish

1. **Scan.** The table's QR opens `https://<site>/t#<table token>`. The page reads the token, removes it from the address straight away (`history.replaceState`), and asks the server about the table.
2. **Name.** Asked once, prefilled if this phone has a name.
3. **Free table: open it.** The phone must show it is at the cafe (1.6). It then opens the session, becomes host of a new room and sees the **4-digit table code** in large type: "Tell your table this code."
4. **Occupied table: join it.** The phone asks for the 4-digit code. The right code seats it in the group's room at once, with no approval by the host. No presence check: knowing the code is the proof.
5. **Play.** The cafe's look applies. A small "Table 7 · code 4821" control is on the home, lobby and between-games screens. It opens the table sheet: code, how long they've been there, "Ask for the bill", "Leave table".
6. **Offers.** When one is due, it covers the screen at the next break in play (1.8).
7. **Bill.** "Ask for the bill" tells staff. When staff mark it ready, a banner shows on every phone at the table, with the amount if the cafe allows that.
8. **End.** Staff tap "Paid". Phones see a short thank-you and are released from the table. A running game is not cut off: the room stays playable, but it is no longer attached to the table.

A phone that already belongs to the open session goes straight back in on a rescan or reload. A phone without a session still gets the whole app: every game works, only table features are missing.

Friends who join through the ordinary room link (`/join#CODE`) can play. They are **not** at the table: no code, offers or bill, and they are counted separately.

## 1.6 Presence: proving the first phone is at the cafe

Only the phone that **opens** a free table is checked. In order, stopping at the first pass:

1. **Wi-Fi.** The phone's network matches one the cafe saved. Silent.
2. **Location.** Asked once, only after a button that says why ("Check you're at Hop House"). Passes within the cafe's radius (default 150 m), counting the phone's own stated accuracy, and refusing a reading vaguer than 200 m.
3. **Opening code.** Six digits from the staff page for that one table, valid 15 minutes, usable once. Always offered as a way out, also when location is refused.

Rules:
- Coordinates are checked in memory on the server, then dropped. Never stored, logged or sent to analytics. The session records only which way it passed: `wifi`, `location`, `staff_code` or `staff`.
- Networks are saved only as the salted hash `networkHash` already makes in `apps/server/src/nearby.ts`. A cafe admin or staff member adds one by tapping "This phone is on our Wi-Fi", with a warning not to do it on mobile data. At most 5 a cafe.
- Wi-Fi and location can be faked. The staff's live list and in-person redemption are what actually protect value. Never describe presence as proof in the interface.

**Guest Wi-Fi.** A cafe can enter its guest Wi-Fi name and password. This is optional, but the setup checklist suggests it, because it makes the check above silent for most guests.
- The scan page shows it **before** the presence check, on free and occupied tables: "Free Wi-Fi: HopHouse-Guest", the password, a Copy button, and "Joined? Check again", which retries the Wi-Fi match without asking for location. It is also in the table sheet.
- A web page can't join a network for the guest. They copy the password and join in their phone's settings. Guests can skip this: Wi-Fi is never required to play.
- Changing networks drops the connection, so the page and the room must reconnect by themselves when the guest returns.
- The cafe may also print a "Join our Wi-Fi" QR on the table card, which a phone's camera can join from directly. Off by default, because changing the password means printing again.
- The form says: "Use your guest network, never the one your till or office uses." Anyone with a table's QR can see the password.
- Shown only to phones holding an active table's token. Never on the cafe's public page, in its public API answer, in logs or in analytics. Hidden while the cafe is paused.
- The guest network may reach the internet by a different address from the staff's, so "This phone is on our Wi-Fi" must be tapped while on the **guest** network. The form says so.

## 1.7 Staff control

The staff page (`/staff`) is made for one hand on a phone. It lists every table live: free, open, asking for the bill, bill ready, or locked. Each open table shows how long, how many phones, the current game, the table code and how it was opened.

For one table, staff can:
- **Seat:** open a session before anyone scans. This catches the time before the scan, and guests join with the code.
- **Give an opening code** (1.6).
- **Remove a phone.** It is kicked from the room and the table, and the table code changes.
- **Restart the table.** Every phone is kicked, the room closes, the session ends as `restarted`, and the table **locks for 15 minutes**. A locked table opens only with a new opening code, which the page shows immediately so staff can read it out.
- **Bill:** ready with an amount, then paid.
- **Set the group size,** because phones aren't people.

Why lock instead of blocking the kicked phone: a private tab makes a phone look new, and blocking a network would lock out everyone on the cafe's Wi-Fi. A code from staff shuts out the outsider and nobody else.

## 1.8 Promotions

The cafe decides everything about an offer:

| Setting | Meaning |
|---|---|
| Photo, headline, text, terms | Text up to 60, 240 and 300 characters. Photo optional. |
| Trigger | Table opened; N minutes of play (5–240); N games finished (1–20) |
| Group size | Smallest and largest number of phones at the table |
| When | Start and end date, days of the week, hours of the day, in the cafe's time zone. Hours may cross midnight. |
| Limits | Times per session (default 1), total redemptions (optional) |
| Order | If several are due, the first in the cafe's order wins |
| State | Draft, on, paused |

Fixed rules:
- At most one offer every 30 minutes per table.
- **Never cover a turn.** The server says an offer is due; each phone shows it at its next break: the lobby, the game list, a round's scores or game over. If no break comes in 5 minutes, a small banner appears, and a tap opens the full screen.
- The offer fills the screen, with a cross at the top right that works **from the first moment**. No countdown, no second question, no re-showing after it is closed. A closed offer stays available in the table sheet until the session ends.
- **Claiming** gives a 6-character code valid 15 minutes. One claim per table per offer, whichever phone taps. Staff enter the code on `/staff` to redeem it. It works once, only at that cafe. If it expires unredeemed, the table can claim again.
- The total cap counts redemptions, checked when redeeming, so it can't be passed.
- Before switching an offer on, the cafe ticks a box: "This offer is allowed where we are, including any rules on alcohol."
- Minutes of play are counted by the server from the room (2.6), so a reload doesn't reset them.

## 1.9 Bills and numbers

- States: `requested` (by a guest, optional) → `ready` (staff enter the amount) → `paid` (ends the session). Staff can go straight to `ready` or `paid`. An amount can be corrected until the session has been ended for 24 hours; the change keeps who and when.
- Amounts are whole minor units (paise, cents) with the cafe's currency. Never floating point.
- The cafe chooses whether phones show the amount (default on).
- Each bill has a `source` (`staff` today) and an optional `external_ref`, so an imported bill can fill the same row later. That is the only preparation for a connector.

**Reports** (cafe: its own; super admin: any cafe, or all):
- Sessions, average stay, tables in use by hour, average group, phones per session
- Games by plays and minutes; share of sessions with at least one game
- Average bill, spend per person (only where staff gave a group size) and **spend per table-hour**
- Offers: shown, closed, claimed, redeemed
- "Played" against "didn't play" sessions, side by side, only when both sides have at least 30 paid sessions, always with this line: "Groups that play may differ in other ways, so this is not proof that games raise spending."
- CSV download of sessions

**Honest data rules:**
- A session that ended by itself has its end set to the last activity and is marked **estimated**.
- `restarted` sessions, and sessions under 2 minutes, are left out of averages, and the report says how many.
- People are never inferred from phones.

## 1.10 Look and feel

- Follow the app as it is: same type, spacing, buttons and wording style. Read the UI of `/admin`, the home sheet and the lobby first.
- **Self-explanatory.** Real players got lost in an early test. Every screen says what to do now. No manual needed for cafe staff either.
- Plain, short words. No jargon ("tenant", "session token", "presence") in the interface. Guests see "table", staff see "table open since 7:40 pm".
- Buttons that commit an action (Start, Publish, Save, Claim) **stay stuck to the bottom of the screen**. This broke three times. Reuse `.start-bar` and the scrolling-box rule beside it in `globals.css`; don't write a new sticky bar.
- Phone first at 390 px wide, usable at 320 px, comfortable on a laptop for the cafe admin.
- Touch targets at least 44 px, visible focus, labels for screen readers, reduced motion respected.
- Every screen has its loading, empty, error and offline state.

---

# Part 2. Shared contract

The lead builds this part alone, before any subagent starts. After that it changes only through the lead.

## 2.1 Facts about the code to respect

- pnpm monorepo: `apps/web` (Next.js, **static export**, no server rendering), `apps/server` (Cloudflare Worker + Durable Objects), `packages/{schema,engine,rules,templates}`, `supabase/migrations`.
- The Worker serves the web pages and the API from one address. **A web page wins over an API route with the same path,** so no API path may equal a page path.
- Static pages can't have dynamic paths. The app passes values in the hash (`/join#CODE`), which also keeps them out of server logs. Follow that.
- Database tables have row-level security on with **no policies**: only the Worker touches them, so permission checks live in the Worker and must be complete.
- `public.profiles.role` is `player` or `admin`. Sign-ups are always players.
- Rooms: one `Room` Durable Object per code. `POST /rooms {night: true}` already makes a room with no game yet, where the host picks each game. **Use this for a table's room.**
- The service worker precaches pages and ignores query strings. A new static page is covered automatically.
- PostHog records screens after consent and labels taps with the button's words. `hideCodes` in `apps/web/src/analytics.ts` strips room codes.
- Randomness for secrets: `crypto.getRandomValues`, never `Math.random`.

## 2.2 Pages and API paths

| Page | For |
|---|---|
| `/t#<token>` | A table's QR |
| `/c#<slug>` | A cafe's own page: its look and games, without a table. The Worker redirects `/c/<slug>` to it. |
| `/partner` | Cafe admin |
| `/staff` | Live tables, bills, redeeming |
| `/invite#<token>` | Accept an invite |
| `/admin` | Super admin; gains a "Cafes" tab |

| API prefix | Who | Module |
|---|---|---|
| `/cafes/api/*` | Public, rate limited | `apps/server/src/cafes.ts` |
| `/tables/api/*` | Guests, by table token or phone token | `apps/server/src/tables.ts` |
| `/partner/api/:cafeId/*` | Members of that cafe | `apps/server/src/partner.ts` |
| `/admin/api/cafes*` | Super admin | `apps/server/src/partner.ts` |

`index.ts` gets one line per prefix, written by the lead. No subagent edits `index.ts`.

## 2.3 Permission check

One function, used by every partner route, written and tested by the lead:

```ts
/** The signed-in member of this cafe with at least `need`, or a Fail. Super admins pass for every cafe. */
export async function memberOf(req: Request, env: Env, db: () => Sql, cafeId: string, need: 'staff' | 'admin'): Promise<{ user: User; role: 'admin' | 'staff' } | Fail>;
```

- Not signed in: 401. Signed in but not a member: **404**, so a cafe's existence isn't revealed. Staff asking for admin work: 403.
- Every query on a cafe's rows includes `cafe_id = ${cafeId}` as well as the row's id. Never trust that an id belongs to the cafe.
- A paused cafe is read-only for its members, and its QR codes show "This table isn't active right now."

## 2.4 Database

One additive migration per round. Never edit an existing migration. RLS on, no policies, for every table. All times `timestamptz`. Ids are `uuid default gen_random_uuid()` unless stated.

**Round 1**

| Table | Columns that matter |
|---|---|
| `cafes` | `slug` unique (`^[a-z0-9-]{3,40}$`), `name`, `status` (`active`/`paused`), `timezone` (IANA), `currency` (ISO 4217), `lat`, `lng`, `radius_m` default 150, `theme` jsonb, `welcome`, `website`, `contact`, `show_bill_amount`, `wifi_name` (1–32 bytes), `wifi_password` (empty = open network, else 8–63 characters), `wifi_on_card` default false, `logo_id`, `created_at`, `updated_at`, `updated_by` |
| `cafe_members` | `cafe_id`, `user_id`, `role` (`admin`/`staff`); primary key (`cafe_id`, `user_id`) |
| `cafe_invites` | `cafe_id`, `role`, `token_hash` unique, `expires_at` (7 days), `used_at`, `used_by`, `created_by` |
| `cafe_networks` | `cafe_id`, `hash`, `label`, `added_by`; unique (`cafe_id`, `hash`) |
| `cafe_games` | `cafe_id`, `game_id`, `hidden`, `featured_position` null = not featured |
| `cafe_images` | `cafe_id`, `kind` (`logo`/`promo`), `mime`, `bytes` bytea (at most 300 KB) |
| `cafe_tables` | `cafe_id`, `label`, `token` unique (128 random bits), `seats`, `position`, `archived_at` |
| `table_sessions` | `cafe_id`, `table_id`, `room_code`, `started_at`, `ended_at`, `end_reason` (`paid`/`cleared`/`idle`/`restarted`), `end_estimated`, `opened_by` (`wifi`/`location`/`staff_code`/`staff`), `phones`, `peak_group`, `remote_players`, `party_size`, `play_seconds` |
| `session_phones` | `session_id`, `phone_id` (random, per session), `joined_at`, `left_at`, `removed` |
| `session_games` | `session_id`, `play_id`, `game_id`, `players`, `at_table` (phone ids), `started_at`, `ended_at`, `finished` |

Also `content_packs.cafe_id` (null = shared) and `game_plays.cafe_id` (null = no cafe).

**Round 2**

| Table | Columns that matter |
|---|---|
| `promotions` | Everything in 1.8, `position`, `state`, `confirmed_at`, `confirmed_by`, `image_id`, `redeemed` count |
| `promotion_claims` | `promotion_id`, `session_id`, `code_hash`, `expires_at`, `redeemed_at`, `redeemed_by`; a partial unique index allows one live or redeemed claim up to the per-session limit |
| `promotion_events` | `promotion_id`, `session_id`, `kind` (`shown`/`closed`/`claimed`/`redeemed`), `at` |
| `bills` | `session_id` unique, `status`, `amount_minor` bigint, `currency`, `source` default `staff`, `external_ref`, `requested_at`, `ready_at`, `paid_at`, `updated_by` |

**QR scans and links** (contract: `packages/schema/src/qr.ts`)

| Table | Columns that matter |
|---|---|
| `cafe_links` | `cafe_id`, `label`, `code` unique (8 characters), `archived_at`. A tagged link to the cafe's page, like one for the window: `/q/<code>` redirects there. It never opens a table. A removed link still redirects but isn't counted. |
| `qr_scans` | `id` (random, made by the phone, the same for one code within an hour), `cafe_id`, `table_id` or `link_id`, `at`, `joined` (the phone went on to sit at the table) |

Indexes: every foreign key, `table_sessions (cafe_id, started_at)`, and a partial unique index allowing **one open session per table**.

**Privacy of rows:** no guest names, IP addresses, device ids or coordinates in any of these tables. `phone_id` is new for every session, and a scan's id after an hour, so one person can't be followed across visits.

**Retention:** a daily scheduled job deletes `session_phones`, `session_games`, `promotion_events` and `qr_scans` rows older than 12 months. `table_sessions` and `bills` keep their totals.

## 2.5 The theme object

In `packages/schema/src/theme.ts`. Strict, versioned, validated on the server and again on the phone.

```ts
export const Theme = z.strictObject({
  v: z.literal(1),
  page: Hex, card: Hex, text: Hex,        // home, lobby, sheets
  button: Hex, accent: Hex,               // main action; highlights
  table: Hex, tableText: Hex,             // the card table
  cardBack: Hex, cardBackDetail: Hex,
  cardBackPattern: z.enum(['lattice', 'plain', 'logo']),
  font: z.enum(['bricolage', 'inter', 'poppins', 'playfair', 'space-grotesk']),
  corners: z.enum(['sharp', 'soft', 'round']),
  gameColours: z.enum(['own', 'cafe']),   // party, quiz, bluff, stage games: their own colours, or the cafe's
  poweredBy: z.literal(true),
});
```

- `deriveTheme(theme)` returns the full map of CSS variables: hover, muted, borders, glow, button text and so on. Pure, tested, the only place shades are worked out.
- `themeProblems(theme)` returns plain-language problems. Body text needs 4.5:1 contrast, and large text and controls 3:1. A theme with problems can't be published, and the editor offers the nearest colour that passes.
- **No theme = today's look, exactly.** Without a cafe, no variable is set and the current CSS applies, including light and dark mode. A cafe theme is one fixed look in both modes.
- **Safety:** colours must match `^#[0-9a-f]{6}$`. Apply them only with `style.setProperty`. Never build CSS text from a cafe's values, never accept a URL or font name from them.
- **Known trap:** game skins (`body:has(main[data-skin=…])`) set the same variables on `body`, so they beat values set on `<html>`. The provider must handle both, and `gameColours` decides who wins.
- **No flash:** the last theme is kept on the phone and applied before first paint.

## 2.6 Live state: the `Floor` object

One `Floor` Durable Object per cafe (new SQLite class, wrangler migration `v5`). It is the only writer of live table state, so "is this table free?" has one answer even when two phones scan together.

It holds, for each table: the open session, table code, room code, phones (token hash, `phone_id`, connected or not), opening code, lock time, play clock, bill state and the offer due. It writes to Postgres when something starts, changes state or ends. If the database is down, it keeps the change and retries with an alarm. A database failure must never stop a game.

**Connections:** guests at a table and staff each hold one WebSocket to the Floor (with hibernation), separate from the room's. Messages are zod unions in `packages/schema/src/floor.ts`. A guest socket gets only its own table. A staff socket gets the cafe's list. Neither is ever sent a table token.

**Room ↔ Floor**
- `Room.Meta` gains an optional `table: { cafeId, tableId, sessionId }`. Rooms without it behave exactly as now.
- `Room.seatFromTable(name, phoneId)` seats a phone that gave the right table code and returns its seat token, whatever `autoJoin` says. If a game is running, the phone waits like any late joiner.
- `Room.kickPhone(phoneId)` and `Room.closeForTable()` for remove and restart.
- The room tells the Floor when a game starts or ends, when its first phone connects or last one leaves, and its number of remote players. **No regular ticks.** Play time is the sum of stretches with a game running and at least one phone connected.
- One-phone games (`/play`) have no room, so the table's phone reports start and stop over its Floor socket. That time counts for the report and offers.
- Calls to the Floor never delay or fail a move. Use `waitUntil` and report errors with `reportError`.

**Codes**

| Code | Form | Life |
|---|---|---|
| Table token (in the QR) | 128 random bits | Until the cafe makes a new QR |
| Table code | 4 digits | The session, or until changed |
| Opening code | 6 digits | 15 minutes, once |
| Phone token | 128 random bits, stored as a hash | The session |
| Claim code | 6 characters from the room-code alphabet | 15 minutes, once |

**Guessing limits**
- Wrong table codes: 5 per phone, then that phone waits 5 minutes; 10 in 10 minutes per network hash.
- After 30 wrong tries on one table, its code **changes by itself**, and the phones and staff see the new one. This stops guessing without letting an outsider lock out real guests.
- Opening codes: 5 wrong tries cancel the code.
- Claim codes: 10 wrong tries a minute per staff member.
- Codes are compared on the server only. A wrong code and an expired one give the same message.

**Ending by itself:** after 45 minutes with no connected phone and no bill open, end as `idle`, with `ended_at` = last activity and `end_estimated` = true. A session staff opened that nobody joined is not closed this way until 4 hours.

## 2.7 Cafe content and games

- A cafe's game list = games that are live everywhere, minus its hidden ones, featured first.
- `GET /games` and `GET /content` accept `?cafe=<id>`. Without it, the answer is exactly today's, and never contains a cafe's packs.
- `POST /rooms` and `/rooms/CODE/next` for a table's room refuse a game the cafe hides, and build content games from shared packs plus that cafe's own.
- A cafe's packs follow the same limits as shared ones and can't edit shared ones.

## 2.8 Images

- Chosen photo → resized in the browser (logo 512 px, promotion 1280 px on the long side) → WebP, at most 300 KB → sent to the server.
- The server checks size and the file's first bytes, and accepts PNG, JPEG or WebP. **Never SVG.** The declared type is ignored.
- Served from `/cafes/api/images/<id>` with the checked type, `X-Content-Type-Options: nosniff` and a one-year immutable cache. A changed picture is a new id.
- Stored in Postgres. `shortcut: fine for hundreds of cafes; move to object storage if the table passes about 1 GB.`

## 2.9 Analytics and privacy

- Extend `hideCodes` to cover `/t#…`, `/c#…` and `/invite#…`.
- Add `ph-no-capture` to anything showing the Wi-Fi password, a table code, opening code, claim code or bill, and to all of `/staff` and `/partner`.
- `/t` shows one short line before a session opens: "We record this table's time, games and bill for the cafe. No names." It links to `/privacy`.
- Update `/privacy`: what a table session records, the location check, who sees it and the 12-month limit. It needs the owner's contact address (Part 6). Leave a clearly marked gap; never invent one or use the owner's private email.

---

# Part 3. How the work is run

## 3.1 Permissions

The green light covers building on the branch `partner-cafes`, and the lead pushing that branch when it is done. It does **not** cover:

- Pushing to or merging into `dev` or `main`. **A push to `dev` deploys to the live site and runs migrations on the live database.** Ask first, every time.
- Changing the live database, Cloudflare, Supabase or PostHog settings.
- Contacting any cafe.

Leave these alone; they aren't part of this work: `docs/GTM/`, `docs/playtests/`, `imposter images/`, and the deleted file in `docs/mental notes/`.

## 3.2 Setup (lead)

1. `git fetch`, then branch `partner-cafes` from the latest `origin/dev`.
2. One git worktree per agent in `~/card-table-work/<agent>`, a path **without spaces** (the space in this folder's name breaks `wrangler dev`). Each has its own branch, `partner-cafes--<agent>`.
3. The disk is 96% full with about 19 GB free. Check space first. Share pnpm's store, don't copy `node_modules`, remove each worktree once merged.
4. Docker must be answering for server tests (it was running but not responding on 2026-12-30). If it isn't, ask the owner to restart it. Never mark server work as tested without them.
5. All server test runs share **one** local database and clear it. Only one may run at a time: take the lock `~/card-table-work/.db-lock` (`mkdir` to take, `rmdir` to release). Web and package tests can run in parallel.

## 3.3 Order

| Step | Who | What |
|---|---|---|
| 0 | Lead | Part 2 contract: schemas, round 1 migration, `memberOf`, `Floor` shell, empty route modules, empty CSS files and pages, test helpers (two cafes, four people). Default-look screenshots for later comparison. |
| 1 | Agents A–E in parallel | Round 1 |
| 2 | Lead | Merge in the order B, A, E, D, C. Run everything. Fix the joins. |
| 3 | Checkers H, I | Part 5, round 1 items |
| 4 | Lead | Fix findings. **Stop and show the owner.** |
| 5 | Lead, then F and G | Round 2 migration and contract, then the two agents |
| 6 | Lead, then H and I | Merge, full checks, fix. **Stop and show the owner again.** |

## 3.4 Who owns which files

An agent edits only its own files. If it needs a change elsewhere, it tells the lead in its report, or right away if blocked.

| Agent | Owns |
|---|---|
| Lead | `packages/schema/**`, `supabase/migrations/**`, `apps/server/src/index.ts`, `wrangler.jsonc`, `apps/server/test/{setup,helpers}.ts`, `layout.tsx` files, `analytics.ts` |
| A Theme | Existing CSS files, `apps/web/src/theme/**`, inline colours in `apps/web/src/table/*.tsx` |
| B Cafes server | `apps/server/src/{cafes,partner,admin,content}.ts` and their tests |
| C Admin screens | `apps/web/src/{admin,partner}/**`, `/partner` and `/invite` pages, `auth/**`, `signin`, `partner.css` |
| D Guest side | `apps/web/src/{cafe,home,lobby,versus,net}/**`, `/t`, `/c`, `join`, `room`, `create`, `night` and `play` pages, `cafe.css` |
| E Tables | `apps/server/src/{floor,tables,room}.ts` and their tests, `apps/web/src/staff/**`, `/staff` page, `staff.css` |
| F Promotions | `apps/server/src/promotions.ts`, `apps/web/src/promotions/**`; after round 1, small marked edits in `floor.ts`, `partner/`, `staff/` |
| G Bills and reports | `apps/server/src/{bills,reports}.ts`, `apps/web/src/{bills,reports}/**`; after round 1, small marked edits in `floor.ts`, `partner/`, `staff/`, `cafe/` |

In round 2, F edits `floor.ts` first and G starts there only after F's part is merged.

## 3.5 Rules for every agent

1. Read Parts 1 and 2, `apps/web/AGENTS.md`, and the code you'll touch before writing.
2. The smallest complete change. Reuse what exists. No new dependency without the lead's yes.
3. Match the surrounding style. Comment only why, in one line. Mark a known limit as `shortcut: <limit>, <when to upgrade>`.
4. Tests for every permission rule, state change and calculation. A test that only repeats the code is not a test.
5. Never weaken, skip or delete an existing test to get a pass. If one looks wrong, tell the lead.
6. Validate everything at the server. The phone is never trusted.
7. Never log or report tokens, codes, Wi-Fi passwords, coordinates, IP addresses or bill amounts.
8. Commit small steps on your own branch. Never push, never touch another worktree, never stop a program you didn't start.
9. Before reporting: `pnpm typecheck` and the tests of every folder you touched.
10. Report in this form: **Done** / **Not done** / **Tests run, with results** / **Changes needed from others** / **Risks**. Say plainly what you didn't check.

## 3.6 Working with others' changes

Utkarsh also pushes to `dev`. On 2026-12-30 the remote design branches (`ui-v2`, `tanya/ui-revamp`) held nothing that wasn't already in `dev`; the lead checks again before step 0 and tells the owner if that has changed. `git fetch` at every step, and merge `origin/dev` into `partner-cafes` at least once a round, not only at the end.

---

# Part 4. Agent briefs

Each brief is given to its agent together with Parts 1–3.

## Agent A: Theme

**Goal:** the whole app follows the theme object, and looks identical without one.

The CSS (`globals.css`, `refresh.css`, `bluff.css`, `night.css`) holds about 710 colour values, of which about 155 are already variables.

1. Sort every hard-coded colour into **follows the theme** (page, panels, text, buttons, borders, table, card back) or **fixed artwork** (suit colours, card faces, board pieces, game pictures, role colours, warnings). Write the split at the top of `theme/README.md` in one short table.
2. Replace the first kind with variables. Use few, well-named ones; reuse `--felt`, `--ink`, `--accent` and the `--b-*` set. Don't make one variable per use.
3. Write `deriveTheme`, `themeProblems` and `ThemeProvider` (cafe theme, preview theme, or none), including the first-paint step and the game-skin trap in 2.5.
4. Card backs: three patterns; `logo` centres the cafe's logo.
5. Five fonts, loaded only when used.
6. Export `ThemePreview`: phone-sized home, lobby and card table, driven only by props, for Agent C's editor.

**Done when:** default screens match the lead's step 0 screenshots in light and dark; a test fails if a new hard-coded colour appears outside the artwork list; two very different themes (light and pastel; dark and neon) are readable on home, setup, lobby, a card game, a party game and a result screen.

## Agent B: Cafes on the server

**Goal:** cafes, members, invites, settings, games, packs and images, safely separated.

- Super admin: list, create, edit, pause cafes; invite admins.
- Members: read and edit their cafe; publish a theme (server runs `themeProblems`); games; packs; tables; networks; images; invite and remove members. The last admin of a cafe can't be removed.
- Invites: the token is shown once and stored only as a hash; 7 days; once. Accepting needs a sign-in. A super admin accepting one keeps their own role.
- Public: a cafe's look by slug or id: name, logo, theme, welcome text, games. Nothing else: no Wi-Fi, location, contact, members or counts. The Wi-Fi is returned only by `/tables/api` for an active table's token (Agent E's route).
- `/me` also returns `cafes: [{id, name, role}]`.
- Content and games by cafe (2.7).
- Moving an image into use checks that it belongs to the same cafe.

**Done when:** there is a test for every route as: signed out, a stranger, staff, admin of **another** cafe, admin, super admin, and a paused cafe. Today's `/games`, `/content` and `/admin/api` tests pass unchanged.

## Agent C: Admin screens

**Goal:** you add a cafe in under two minutes; a cafe owner who has never seen the app sets it up alone.

- `/admin` gains **Cafes**: list, add (name, address part, time zone, currency), invite link with a copy button, pause, open as that cafe.
- `/invite`: says which cafe and role, leads through sign-in or sign-up, then accepts. **Trap:** confirming an email returns to `/signin` with nothing else, so keep the pending invite on the phone until it is accepted.
- After sign-in: super admin → `/admin`, cafe admin → `/partner`, staff → `/staff`, player → `/profile`.
- `/partner`: **Setup checklist** (until complete), **Look** (theme editor with live `ThemePreview`, draft until Publish, "Back to Card Table's look"), **Games** (hide, feature, order), **Questions** (reuse `ContentAdmin`), **Tables** (add many at once, print QR sheet, new QR with a warning that the printed one stops working), **Cafe details** (logo, welcome, location, bill amount), **Wi-Fi** (guest name and password, the "This phone is on our Wi-Fi" button, print on table card), **People**.
- QR sheet: one card per table with cafe name, logo, table label and "Scan to play". Prints on A4 and Letter. The QR is dark on white, whatever the theme.
- Someone in several cafes gets a switcher.
- Unsaved changes warn before leaving.

**Done when:** the whole setup works at 390 px and on a laptop by keyboard alone, and every form shows the server's own error in plain words.

## Agent D: Guest side

**Goal:** scan to playing in under 30 seconds.

- `/t`: every state in 1.5 and 1.6: free, occupied, locked, paused cafe, unknown QR, wrong code, wait, offline, location refused, Wi-Fi offered (joined, wrong network, skipped), already at this table, already at **another** table (offer to leave it).
- Opening makes the room and lands in its lobby. Joining lands in the group's current screen.
- The table sheet and its small control (1.5). It must not cover game controls, and stays off screens where a turn is being played.
- `/c`: the cafe's page, without table features.
- The cafe's look comes from the table session, else from the room (`GET /cafes/api/of-room/CODE`; room messages stay as they are, because phones with an older cached app refuse fields they don't know), else from a cafe page opened in the last 12 hours, else none. Leaving the table or 12 hours clears it.
- The home list, game sheet, "Change game" and "Pick for us" all use the cafe's games.
- "Powered by Card Table" at the foot of the cafe's home and lobby.
- One phone passed round: works at a table, and reports its play time.
- "Card Table" in the app's own text becomes the cafe's name only where it names the place being visited. Legal, sign-in and install text keep Card Table.

**Done when:** every state has a test, and a guest who never gives a location or uses Wi-Fi can still get in with a staff code.

## Agent E: Tables, sessions and staff

**Goal:** one correct answer at all times to "who is at this table?"

- `Floor` as in 2.6, `tables.ts` routes, and the room changes. `Room` is the heart of the live app: rooms without `table` must behave exactly as before, and all existing room tests must pass unchanged.
- `/staff` as in 1.7, live over the socket, with a clear "reconnecting" state. Restart and remove ask once, saying what will happen.
- Sort tables needing attention first: bill asked for, then open the longest.
- A session's phone counts, peak group, remote players and play time.
- Scheduled clean-up (2.4 retention).

**Done when:** tests cover two phones opening one table at the same instant (exactly one wins); restart, lock and staff code; the code changing after 30 wrong tries with nobody locked out; reconnect; the Floor waking from hibernation; the database being down at start and at end; idle ending with an estimated time; host leaving mid-game; a kicked phone trying its old phone token and its old room seat token.

## Agent F: Promotions (round 2)

**Goal:** a cafe makes an offer in two minutes; a table sees it at a good moment.

- Editor in `/partner`: list with drag or up/down order, photo, text, trigger, who, when, limits, live phone preview, plain summary ("Tables of 4 or more, after 30 minutes, Monday to Thursday, 5–8 pm"), draft/on/paused, results.
- Deciding what is due is one pure function `dueOffer(offers, session, now)`, tested on edges: exactly 30 minutes, hours crossing midnight, daylight saving, group shrinking, two due together, cap reached, 30-minute gap.
- The Floor sets an alarm for the next moment something could be due. No polling.
- Pop-up as in 1.8: a real dialog (focus, Escape, screen reader), the photo reserves its space so nothing jumps, and a missing photo still looks right.
- Claim, countdown, redeem box on `/staff`: shows the offer, table and group before the staff member confirms.

**Done when:** an offer never covers a turn in a timed game (test with Speed, Charades and Draw & Guess); two phones claiming at once give one claim; redeeming twice, late or at another cafe fails; 20 people redeeming the last 5 of a cap gives exactly 5.

## Agent G: Bills and reports (round 2)

**Goal:** the bill flow helps staff on a busy night; the numbers can be shown to another cafe without embarrassment.

- Guest: ask for the bill (once, can be cancelled), banner when ready, thank-you when paid.
- Staff: amount entry that can't be misread (currency shown, confirm line), ready, paid, correct, group size.
- Reports as in 1.9 for one cafe, and for all in `/admin`. Ranges: today, 7 days, 30 days, custom; in the cafe's time zone.
- Calculate in SQL. Different currencies are never added together.
- CSV: escape cells that start with `=`, `+`, `-` or `@`, so a spreadsheet doesn't run them.

**Done when:** a hand-made set of 20 sessions gives numbers worked out by hand in the test, including estimated, restarted, unpaid, corrected and no-group-size sessions.

---

# Part 5. Checks before the owner sees it

## 5.1 Checker H: try to break in

Works only against local test servers. Reports each attempt with the result. All must fail:

1. Cafe B's admin reads or changes anything of cafe A: settings, games, packs, images, tables, sessions, offers, bills, reports, members. Try every route with swapped ids.
2. Staff do admin work. A removed member uses their old sign-in.
3. Use an invite twice, late, or change its role.
4. Open a table with a saved link and with a photographed QR, away from the cafe.
5. Join an occupied table without the code; guess codes; use guessing to lock real guests out.
6. Return after being removed or after a restart: old phone token, old seat token, old room code, new private tab.
7. Open during a lock without a staff code; reuse an opening code.
8. See offers or the bill as someone who joined through the room link.
9. Claim twice, redeem twice, redeem at another cafe, beat the cap.
10. Put script or CSS in a cafe name, theme, welcome text, offer or table label; upload an SVG or an HTML file named `.png`.
11. Get a cafe's Wi-Fi password without a table's QR, or while the cafe is paused; break the printed Wi-Fi QR with a name or password containing `;`, `:`, `,`, `\` or quotes.
12. Find a token, code, Wi-Fi password, coordinate, IP address or bill amount in logs, analytics calls or an API answer that shouldn't have it.

## 5.2 Checker I: use it like real people

Set up **two** cafes that look nothing alike, then at phone size:

1. Super admin adds a cafe; its owner accepts, sets the look, hides a game, adds a pack, adds six tables, prints QRs.
2. Four phones at one table: open, join by code, play two games, host leaves, one phone reloads mid-game.
3. A second table in the other cafe at the same time. Nothing crosses over.
4. An outsider opens an empty table; staff restart it; the real group gets in.
5. Round 2: an offer at 30 minutes (shortened by a test setting), claim, redeem, bill, paid. Compare the report with what really happened.
6. No cafe at all: home, one card game, one party game, one-phone play, versus, game night, `/admin`. All as today.
7. Every new screen: loading, empty, error, offline, 320 px, long names, a 60-character headline, keyboard only.

For each problem: what happened, what a real person would think, how bad, a screenshot.

## 5.3 Lead's final gate

- [ ] `pnpm typecheck` and every test folder pass, including `apps/server` and `e2e` with the database
- [ ] A production web build works (`next build`, static export)
- [ ] Migrations run on an empty database **and** on a copy of today's schema with data
- [ ] Without a cafe: screenshots match, and no new request is sent by a normal visitor
- [ ] Every item in H and I passes, or is listed openly
- [ ] Old phones: a phone still running yesterday's cached app can join and play in a room on the new server

**What the owner gets at each stop:** screenshots of the main screens in both demo cafes, a short list of what works, what isn't done and what wasn't checked, and one clear question.

---

# Part 6. Decisions, risks and what the owner must supply

## 6.1 Settled with the owner

- One app and one repository. No fork, no copy per cafe.
- We are super admin; each cafe has its own admin who controls look, games, questions and offers.
- Every table has its own QR.
- The first phone opens the table; later ones need a code.
- Staff and admin see each table's room, can restart it, and a restart shuts outsiders out for 15 minutes.
- Offers: full screen, photo, cross at the top; the cafe decides the content, group size, time and limits.
- Bills: staff mark them ready, with the amount.
- Cafes can enter their guest Wi-Fi, shown to people who scan a table.
- Loyalty and a billing-system connection come later.

## 6.2 Defaults chosen here (change any before the green light)

| Default | Value |
|---|---|
| Table code | 4 digits |
| Presence radius | 150 m |
| Lock after a restart | 15 minutes |
| Session ends by itself | 45 minutes without a connected phone |
| Gap between offers | 30 minutes |
| Wait for a break before the small banner | 5 minutes |
| Claim code | 15 minutes |
| Details deleted after | 12 months |
| Bill amount on guests' phones | On |
| Wi-Fi shown to | Anyone who scans an active table's QR, before joining |
| "Powered by Card Table" | Always shown |
| Game colours of party, quiz and bluff games | Their own, unless the cafe switches to its colours |

## 6.3 Risks

| Risk | What we do |
|---|---|
| The CSS change touches every screen of the live app | Before/after screenshots; no-cafe look must be identical |
| Clashes with other people's design work | 3.6; ask others to hold large style edits until this is merged |
| `room.ts` runs every live game | Changes only act when a room has a table; all existing tests unchanged |
| Presence can be faked | Staff list, restart, in-person redemption |
| Staff don't close tables, so times are wrong | Automatic end, marked as estimated |
| Staff find it slow and stop using it | Two taps for a bill; try it in one cafe before selling the numbers |
| "Games raise spending" is claimed too soon | Minimum sample, fixed warning line; a fair trial with QRs on half the tables |
| Alcohol offers are restricted in some places | The cafe confirms each offer |
| Rules on tracking guests differ by country | No names, short notice, 12 months; have the privacy text checked before the first paying cafe |

## 6.4 Needed from the owner

1. **Before building:** the green light, and Docker answering on this computer.
2. **Before anything goes live:** a contact address for the privacy page, and a yes to push. The live database gets new tables at that moment.
3. **Before the first cafe:** the cafe's agreement in writing about what is recorded, and about using its numbers in marketing.
4. **Later:** the first cafe's billing system, for the first connector.
