import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy | Card Table', description: 'What Card Table keeps, where, and for how long.' };

/** `/privacy`: what the code really stores. Keep it in step with consent.ts, analytics.ts, progress.ts and room.ts. */
export default function PrivacyPage() {
  return (
    <div className="bt">
      <main className="home bt-home game-page">
        <a href="/" className="back-link">
          ← All games
        </a>
        <h1>Privacy</h1>
        <p>You can play without an account. This page says what Card Table keeps, and where.</p>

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

        <h2>If you make an account</h2>
        <ul>
          <li>We keep your email, your display name, the games you finished, your XP and your friends.</li>
          <li>Friends see your name, your XP and how often you played and won. They never see your email.</li>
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
          It also records your screen while you use Card Table: we can replay what was shown and what you tapped, including the names, cards and answers on the
          screen. What you type in a box, such as your password, is hidden in the recording until the game shows it on screen. We never use your camera or microphone
          for this. If you sign in, this is linked to your account and email. These reports are sent through our own address.
        </p>

        <h2>Who runs it for us</h2>
        <ul>
          <li>Cloudflare: the website and game rooms.</li>
          <li>Supabase: accounts, results, friends and what you send in our forms.</li>
          <li>PostHog: analytics, screen recordings and crash reports.</li>
          <li>Google Fonts: one font, so Google sees your network address when it loads.</li>
        </ul>
        <p>We don’t show ads.</p>
      </main>
    </div>
  );
}
