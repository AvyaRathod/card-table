# WebRTC hotspot spike (Lane E, task E1)

Week-1 risk test from the PRD ("Local mode: no internet, no power" / Phase 0 exit test).
Question: can phones talk to each other over WebRTC data channels on the GM phone's hotspot with
**no internet** and **no STUN/TURN**, using a QR handshake?

One static page. Host = GM phone, up to 8 players. Every peer connection uses `iceServers: []`.
The page shows a per-peer table (connection / ICE / data channel state, ping RTT, message counts,
selected candidate pair), a broadcast chat (host relays), and a log of every ICE candidate,
marked **mDNS** (`xxxx.local`) or **raw IP**. The log is the point: browsers hide local IPs behind
mDNS names, and mDNS failing on a hotspot is the suspected failure mode.

## Run it

```sh
cd spikes/webrtc-hotspot
pnpm install --ignore-workspace
pnpm test        # SDP compress/decompress unit tests
pnpm e2e         # headless Chromium: host + 2 tabs connect via copy/paste (see "Local results")
pnpm phone       # build + serve dist over HTTPS on the LAN, port 8443
```

`pnpm phone` prints `https://<laptop-LAN-IP>:8443/`. HTTPS is needed because the camera
(QR scanning) only works in a secure context. The cert is self-signed (`@vitejs/plugin-basic-ssl`),
so each phone shows a warning once: tap **Show details → visit this website** (iOS) or
**Advanced → Proceed** (Android).

### Getting the page onto phones, then going offline

Phones must load the page once while they can reach a server, then everything runs with no network.

- **Option A (best): real HTTPS host.** Upload `dist/` to any static host with a real certificate
  (Vercel, Netlify, Cloudflare Pages, GitHub Pages). Open it on each phone while it still has
  data. The service worker caches the page, so it **reloads offline**. Then turn mobile data off
  and join the hotspot.
- **Option B: laptop on the hotspot.** Join the laptop to the GM phone's hotspot, run `pnpm phone`,
  open `https://<laptop-ip>:8443/` on each phone. Browsers **refuse to register a service worker
  on a self-signed cert**, so with option B the page will not reload offline: do not reload. The log
  line `service worker NOT registered` confirms this. Close the laptop's Wi-Fi (or close the lid)
  before the test so it is not on the network.

The host itself cannot serve the page (a browser can't run a web server).

## Phone test procedure (Gate 1)

**Setup.** 6 phones: the GM phone plus 5 players. Use the phones your group actually owns, a mix of
iPhone and Android. Load the page on all 6 (see above). On every phone: **mobile data off**.
Home Wi-Fi forgotten or router off, so no phone can reach the internet.

**Run 1: iPhone as host.**

1. iPhone: turn on Personal Hotspot (Settings → Personal Hotspot → Allow Others to Join;
   turn on **Maximize Compatibility** if Android phones can't see it). Keep this screen open until
   the others join, because iOS hides the hotspot once you leave that screen.
2. The 5 other phones join the hotspot Wi-Fi. Confirm they show "no internet" or similar.
3. Host: open the page → **I am the host**. Players: open the page → **I am a player**.
4. For each player in turn:
   1. Host taps **Add player (show offer)**. A QR appears.
   2. Player taps **Scan host's offer** and points the camera at the host's QR. Player now shows
      an answer QR.
   3. Host taps **Scan player's answer** and scans the player's QR.
   4. Within a few seconds the host's peer table row should show `connected / connected / open`
      and an RTT.
   - If the camera won't scan: open **Manual fallback**, tap **Copy** on one phone, and get the text
     to the other phone any way you can (it's ~450–550 characters). This tests the network, not the QR.
5. With all 5 joined: send a chat line from the host and from 2 players. Every phone should
   see every line. Leave it running **5 minutes** and watch the RTT and the counters keep rising.
6. On each phone tap **Copy log** and paste it into a note (or screenshot the peer table and log).

**Run 2: Android as host.** Repeat steps 1–6 with an Android phone as host (Settings → Hotspot &
tethering → Wi-Fi hotspot). An iPhone must be one of the players.

### What to record (one row per phone per run)

| Run | Phone (model) | OS + version | Browser + version (top line of page) | Role | Connected? (pass/fail) | Local candidate types (mDNS / raw IP) | Selected pair | RTT avg ms | Chat both ways? | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | host | | | | | | |

Also note: how long one QR join took (target 10–15 s), and whether any QR wouldn't scan.

### If a phone fails

The log shows why. Look for:

- `REMOTE cand ... (mDNS)` but ICE stuck at `checking` then `failed`: the phone couldn't resolve the
  other phone's `.local` name. **This is the suspected failure.** To confirm, turn mDNS off on that
  phone and retry: Android Chrome `chrome://flags` → "Anonymize local IPs exposed by WebRTC" →
  Disabled; iOS Settings → Apps → Safari → Advanced → Feature Flags → turn off the WebRTC mDNS
  ICE candidates flag (flag names vary by version). If it then passes, mDNS is the cause. (Asking users to change flags is not
  a fix, so it still counts as a fail.)
- Note: once a page has camera permission, some browsers stop hiding local IPs. So candidates may
  turn from mDNS to raw IP after a phone scans a QR. Record what you see on both sides.
- `remote sent ZERO candidates` or `gathering not complete`: the phone found no usable network
  interface.
- `camera failed`: not HTTPS, or permission denied. Use the copy/paste fallback.

### Go / no-go

- **Go (local mode stays in the browser):** in **both** runs, every one of the 5 players connects,
  chat reaches all 6 phones, and the link holds for 5 minutes. Small retries are fine (e.g. one QR
  rescanned).
- **No-go (local mode goes native):** any phone that consistently can't connect in either run,
  without changing browser flags. Then Wave 3 local mode becomes a Capacitor wrapper with Android
  Nearby Connections and iOS Multipeer Connectivity (PRD "Fallback, native").

## How the handshake works

- Host creates one `RTCPeerConnection` and data channel per player, waits for ICE gathering to
  finish (8 s cap), then encodes the offer.
- Payload = `base64url(deflate-raw("O<peerId>\n" + strippedSdp))`. Stripping keeps only `v o s t m c`
  and `group, ice-ufrag, ice-pwd, fingerprint, setup, mid, sctp-port, candidate`, drops TCP
  candidates on port 9 (never connectable), and drops the optional `generation/network-id/...`
  candidate fields.
- The player echoes the peer id in its answer (`A<peerId>`), so the host knows which pending
  connection it belongs to and players can be joined in any order.

## Local results (laptop, headless Chromium 159)

- Unit tests: round trip, strip rules, garbage rejected. A typical phone offer (2 mDNS UDP + 2 TCP
  candidates) is 1044 B raw → 562 B stripped → **526-char QR payload** (QR version ~15, ECC L).
  With one candidate, real offers/answers came out at **440–470 chars** (QR version 14–15).
- `NO_MDNS=1 pnpm e2e` (raw IPs): host + 2 players, and `PLAYERS=8`, all connect, RTT measured, chat
  relayed. The stripped SDP is accepted by Chromium.
- `pnpm e2e` with mDNS on: **did not connect** on this laptop. Both sides gathered only an mDNS
  candidate and ICE never started checking: the headless browser couldn't resolve `.local` names
  here (likely macOS local-network permission for the spawned browser). This is not a phone result,
  but it is exactly the failure mode the phone test must check.
- Not verified: real phones, Safari/iOS, Firefox, QR scanning with a real camera, offline reload.
