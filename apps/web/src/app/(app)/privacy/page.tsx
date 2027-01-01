import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy | Banter', description: 'What Banter keeps about you, where it is stored and for how long, and how to say no to analytics and cookies.', alternates: { canonical: '/privacy' } };

/** `/privacy`: what the code really stores. Keep it in step with consent.ts, analytics.ts, progress.ts, room.ts and floor.ts. */
export default function PrivacyPage() {
  return (
    <div className="bt">
      <main className="home bt-home text-page">
        <a href="/" className="back-link">
          ← All games
        </a>
        <h1>Privacy</h1>
        <p>You can play without an account. This page says what Banter keeps, and where.</p>

        <h2>On your phone</h2>
        <ul>
          <li>Your name, a random device id, your settings, saved games and the rooms you joined.</li>
          <li>Your sign-in, if you have an account.</li>
          <li>Your XP while signed out, only if you allowed “Experience” in the cookie choice. You can change that in your profile, under Cookies.</li>
          <li>If you said no to “Experience”, we send only crash reports: no analytics, no screen recording.</li>
        </ul>
        <p>Clearing this site’s data in your browser removes all of it.</p>
        <p>In a Solitaire versus, we keep the name you type and the summary of your game (time, moves, cards home) for 30 days. Anyone with the link who has finished the deal can see them.</p>

        <h2>When you play online</h2>
        <ul>
          <li>The room keeps the players’ names and every move, so you can reconnect. Other players see your name.</li>
          <li>We count each game: which one, how many players and rounds, and when. No names.</li>
          <li>A room is deleted 30 days after the last person leaves it.</li>
          <li>
            If you switch it on, people on the same network can see your name in “nearby players”, so they can invite you. We group people by a scrambled form of the network address, not
            the address itself. It is off until you turn it on.
          </li>
        </ul>

        <h2>At a partner cafe’s table</h2>
        <ul>
          <li>
            When you scan the QR code on a table, or open a cafe’s page by one of its own links or codes, we count it, even if you don’t join: which one, when, and for a table whether you sat down. It is kept
            under a random number, which is a new one after an hour, so it doesn’t say who you are. We delete it after 12 months.
          </li>
          <li>
            When you join a table, we keep a record of that table’s stay for the cafe: when it began and ended, how many phones joined and when, which games were played and for how
            long, offers shown and used, and the bill amount if the cafe enters it.
          </li>
          <li>That record has no names, unless you join the cafe’s loyalty programme (below). Each phone gets a new random number for every stay, so it can’t be followed from one visit to the next.</li>
          <li>While you are at the table, the cafe’s staff can see the name you typed, so they can help the right person. It is not kept with the record.</li>
          <li>
            To open a table, we may check that you are at the cafe: by its Wi-Fi, by a code from staff, or, only if you say yes, by your phone’s location. The location is compared once and
            thrown away. We keep only which of the three it was.
          </li>
          <li>The cafe and we can see these records. We may use totals over many tables, never one table’s, to show other cafes how game nights work.</li>
          <li>After 12 months we delete the details (phones, games and offers). Each stay’s totals and bill stay.</li>
          <li>
            If you join a cafe’s loyalty programme, we keep the mobile number you sign in with, the name you give and the points of each visit, for that cafe only. That does link your visits there to you. You can leave
            the programme on your phone while you are at a table: your number, name and points are then deleted.
          </li>
          <li>If you work for a partner cafe, its admins and we can see your mobile number in its team list. If you sign our agreement for a cafe, we keep your name, your mobile number and when you signed; the cafe’s admins can see them.</li>
        </ul>

        <h2>If you make an account</h2>
        <ul>
          <li>We keep your mobile number, your display name, the games you finished, your XP and your friends.</li>
          <li>Friends see your name, your XP and how often you played and won. They never see your number.</li>
          <li>We use your number to text you sign-in codes, not for offers or ads. To stop misuse, we keep a note for a day of which numbers asked for a code.</li>
          <li>You stay signed in on a phone for 6 months after your last visit, or until you sign out.</li>
        </ul>

        <h2>If you write to us</h2>
        <ul>
          <li>Venues: we keep what you put in the form (the venue, your name, the area, how to reach you and your note) and use it only to talk to you about game nights.</li>
          <li>Asking for a game: we keep the game, what you say about it and, if you give it, your email, only to tell you about that game.</li>
        </ul>

        <h2>Analytics and crash reports</h2>
        <p>
          If you allow “Experience”, we use PostHog to see which games are played, where people get stuck, and to find crashes. It records the pages you open, what you do there (for example,
          that you started a game or tapped a button), your browser and device type, your country, and the random device id, and recognises you when you come back.
          It also records your screen while you use Banter: we can replay what was shown and what you tapped, including the names, cards and answers on the
          screen. What you type in a box, such as your number, is hidden in the recording until the game shows it on screen. We never use your camera or microphone
          for this. If you sign in, this is linked to your account, but we don’t send PostHog your number. These reports are sent through our own address.
        </p>

        <h2>Who runs it for us</h2>
        <ul>
          <li>Cloudflare: the website and game rooms.</li>
          <li>Neon: accounts, results, friends, partner cafes’ records and what you send in our forms.</li>
          <li>Twilio: texts you the sign-in code, so it gets your mobile number.</li>
          <li>PostHog: analytics, screen recordings and crash reports.</li>
          <li>Google Fonts: only for partner cafes that chose their own lettering. Google then sees your network address when it loads.</li>
        </ul>
        <p>We don’t show ads.</p>

        <h2>Questions, or want something deleted?</h2>
        <p>
          Write to <a href="mailto:avyarathod20@gmail.com">avyarathod20@gmail.com</a>.
        </p>
      </main>
    </div>
  );
}
