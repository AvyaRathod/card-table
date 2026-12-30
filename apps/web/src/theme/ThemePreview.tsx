'use client';
import type { GameDef, Snapshot, Theme, ViewCard } from '@cardtable/schema';
import { type ReactNode, useCallback, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '../avatar/Avatar';
import { GameArt } from '../home/Home';
import { Table } from '../table/Table';
import { applyLook, lookOf } from './theme';

const [WIDTH, HEIGHT, SCALE] = [390, 720, 0.62];

/**
 * A phone in its own frame: the app's stylesheets have rules for the whole page (`body:has(.home)`), so only a separate
 * document keeps the preview from changing the page around it, and the page's own look out of the preview.
 */
function Phone({ label, theme, logo, children }: { label: string; theme: Theme | null; logo?: string | null; children: ReactNode }) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const open = useCallback((frame: HTMLIFrameElement | null) => {
    if (!frame) return;
    const read = () => {
      const doc = frame.contentDocument;
      if (!doc?.body) return;
      doc.documentElement.lang = 'en';
      doc.head.replaceChildren(...[...document.querySelectorAll('link[rel="stylesheet"]:not([data-cafe-look]), style')].map((e) => doc.importNode(e, true)));
      setRoot(doc.documentElement);
    };
    read();
    // Some browsers swap the empty page for a new one after it "loads".
    frame.addEventListener('load', read);
    return () => frame.removeEventListener('load', read);
  }, []);
  const look = JSON.stringify(theme && lookOf(theme, logo));
  useLayoutEffect(() => void (root && applyLook(root, JSON.parse(look))), [root, look]);
  return (
    <figure style={{ margin: 0, flex: 'none', width: WIDTH * SCALE }}>
      <div style={{ height: HEIGHT * SCALE, overflow: 'hidden', borderRadius: 18, border: '1px solid var(--line)' }}>
        <iframe ref={open} title={`Preview: ${label}`} inert style={{ width: WIDTH, height: HEIGHT, border: 0, transform: `scale(${SCALE})`, transformOrigin: '0 0' }} />
      </div>
      <figcaption style={{ marginTop: 6, textAlign: 'center', fontSize: 13 }}>{label}</figcaption>
      {root && createPortal(children, root.ownerDocument.body)}
    </figure>
  );
}

const def: GameDef = {
  schema: 1,
  id: 'preview',
  name: 'Preview',
  players: { min: 2, max: 6 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { id: 'draw', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
    { id: 'discard', owner: 'table', layout: 'stack', visibility: 'top', perms: {} },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: { take: 'owner' } },
  ],
  setup: [],
  turns: { order: 'clockwise', enforce: false },
  counters: [],
};
const hidden = (n: number): ViewCard[] => Array.from({ length: n }, () => ({ hidden: true }));
const snapshot: Snapshot = {
  def,
  seats: ['Asha', 'Ravi', 'Meera', 'Dev'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true })),
  zones: {
    draw: { cards: hidden(24) },
    discard: { cards: [{ id: '7S#0', faceUp: true }] },
    'hand@s1': { cards: ['AS#0', 'KH#0', '9H#0', 'QD#0', '7D#0', 'JC#0', '4C#0'].map((id) => ({ id, faceUp: false })) },
    ...Object.fromEntries(['s2', 's3', 's4'].map((s) => [`hand@${s}`, { cards: hidden(7) }])),
  },
  counters: {},
  turn: 's3',
  phase: 'playing',
  seq: 0,
  undone: [],
};
const GAMES = [
  ['hearts', 'Hearts', '4 players'],
  ['trivia', 'Trivia', '2–20 players'],
  ['bluff', 'Bluff', '3–8 players'],
  ['mafia', 'Mafia', '5–20 players'],
] as const;

/** A look on phone-sized home, lobby and card table, without changing anything outside them. `null`: Card Table's own look. */
export function ThemePreview({ theme, logo, name }: { theme: Theme | null; logo?: string | null; name: string }) {
  const phone = { theme, logo };
  return (
    <div style={{ display: 'flex', gap: 16, overflowX: 'auto', paddingBottom: 8 }}>
      <Phone label="Home" {...phone}>
        <div className="bt">
          <main className="home landing bt-home">
            <header className="landing-head">
              <span className="brand">{name}</span>
              <span className="bt-chip bt-profile">
                <Avatar name="Asha" small />
                <span>Asha</span>
              </span>
            </header>
            <section className="bt-ticket">
              <p>Already have a code? Enter it to join.</p>
              <div className="form join-compact">
                <label>
                  <input className="code-input" placeholder="Room code" readOnly />
                </label>
                <button type="button" className="primary">
                  Join
                </button>
              </div>
            </section>
            <div className="bt-chips">
              <span className="bt-chip pick">🎲 Pick for us</span>
              <span className="bt-chip sel">All games</span>
              <span className="bt-chip">Cards</span>
            </div>
            <ul className="bt-grid">
              {GAMES.map(([id, game, players]) => (
                <li key={id}>
                  <div className="bt-tile">
                    <span className="bt-art">
                      <GameArt id={id} />
                    </span>
                    <span className="bt-meta">
                      <strong>{game}</strong>
                      <span>{players}</span>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </main>
        </div>
      </Phone>
      <Phone label="Lobby" {...phone}>
        <main className="home lobby">
          <h1 className="lobby-game">Hearts</h1>
          <section className="lb-ticket">
            <div className="lb-ticket-code">
              <small>Room code</small>
              <p className="room-code">K7PQ</p>
            </div>
            <p className="lb-ticket-buttons">
              <button type="button" className="btn lb-invite">
                Invite friends
              </button>
              <button type="button" className="btn">
                Copy link
              </button>
              <button type="button" className="btn">
                Show QR
              </button>
            </p>
          </section>
          <section className="lb-table">
            <h2>
              At the table · 3<span className="lb-count ok">ready ✓</span>
            </h2>
            <ul>
              {['Asha', 'Ravi', 'Meera'].map((n, i) => (
                <li key={n} className="lb-person">
                  <Avatar name={n} small />
                  <span className="lb-name">
                    <strong>{n}</strong>
                    {i === 2 && <small>offline</small>}
                  </span>
                  {i === 0 && <span className="badge">Host</span>}
                </li>
              ))}
            </ul>
          </section>
          <div className="start-bar">
            <button type="button" className="primary">
              Start Hearts
            </button>
          </div>
        </main>
      </Phone>
      <Phone label="Card table" {...phone}>
        <main className="play" data-skin="cards">
          <Table def={def} snapshot={snapshot} viewer="s1" send={() => {}} coach={false} />
        </main>
      </Phone>
    </div>
  );
}
