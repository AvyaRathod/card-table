'use client';
import type { DrawOp, SeatId } from '@cardtable/schema';
import { GUESS_MAX } from '@cardtable/rules';
import { useEffect, useRef, useState } from 'react';
import type { ResultProps, ScreenProps } from '../games/registry';
import { cardText } from './FillBlank';
import { seatName } from './model';
import { ActionDock, PartyTop, PlayerChip, PlayerStrip, PromptCard, Recap, Standings, StatusLine } from './party';
import { Countdown } from './Rounds';

type Line = Extract<DrawOp, { kind: 'line' }>;
type Color = Line['color'];
const COLORS: Record<Color, string> = { ink: '#1b1b1f', red: '#e8445a', blue: '#2f7de1', green: '#2fa36b', orange: '#f08c2e' };
/** Points (x,y numbers) a line collects before it is sent, so others see the drawing as it grows. */
const CHUNK = 40;

/** The lines a list of drawing steps leaves on the page (clear empties it, undo drops the last line). */
export function linesOf(ops: DrawOp[]): Line[] {
  const out: Line[] = [];
  for (const op of ops) {
    if (op.kind === 'line') out.push(op);
    else if (op.kind === 'clear') out.length = 0;
    else out.pop();
  }
  return out;
}

function paint(c: HTMLCanvasElement, lines: Line[]) {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  if (c.width !== Math.round(w * dpr)) c.width = c.height = Math.round(w * dpr);
  const g = c.getContext('2d');
  if (!g) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  const k = c.width / 1000;
  g.lineCap = g.lineJoin = 'round';
  for (const l of lines) {
    g.strokeStyle = COLORS[l.color];
    g.lineWidth = l.width * 4 * k;
    g.beginPath();
    g.moveTo(l.pts[0]! * k, l.pts[1]! * k);
    for (let i = 0; i < l.pts.length; i += 2) g.lineTo(l.pts[i]! * k, l.pts[i + 1]! * k);
    if (l.pts.length === 2) g.lineTo(l.pts[0]! * k + 0.1, l.pts[1]! * k); // a tap: a dot
    g.stroke();
  }
}

/** The square drawing. With `onOp` it takes a finger or mouse and reports each line chunk as it is drawn. */
function Canvas({ ops, onOp, color }: { ops: DrawOp[]; onOp?: (op: DrawOp) => void; color: Color }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<number[] | null>(null);
  const lines = linesOf(ops);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    paint(c, live.current ? [...lines, { kind: 'line', pts: live.current, color, width: 2 }] : lines);
    const redraw = () => paint(c, lines);
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  });
  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
    return [clamp(((e.clientX - r.left) / r.width) * 1000), clamp(((e.clientY - r.top) / r.height) * 1000)];
  };
  const flush = (keepLast: boolean) => {
    const pts = live.current;
    if (!pts || !onOp) return;
    onOp({ kind: 'line', pts, color, width: 2 });
    live.current = keepLast ? pts.slice(-2) : null;
  };
  return (
    <canvas
      ref={ref}
      className={`dg-canvas${onOp ? ' drawing' : ''}`}
      aria-label={onOp ? 'Your drawing: draw here' : 'The drawing'}
      onPointerDown={
        onOp &&
        ((e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          live.current = at(e);
          paint(e.currentTarget, [...lines, { kind: 'line', pts: live.current, color, width: 2 }]);
        })
      }
      onPointerMove={
        onOp &&
        ((e) => {
          if (!live.current) return;
          live.current.push(...at(e));
          paint(e.currentTarget, [...lines, { kind: 'line', pts: live.current, color, width: 2 }]);
          if (live.current.length >= CHUNK * 2) flush(true);
        })
      }
      onPointerUp={onOp && (() => flush(false))}
      onPointerCancel={onOp && (() => flush(false))}
    />
  );
}

/**
 * Draw & Guess (draw pattern). Drawer: the word, the canvas, colours / Undo / Clear / New word, and the guesses with a
 * tap to mark the right one. Everyone else: the drawing as it grows, the guesses, and a box to guess.
 */
export function DrawGuess({ snap, viewer, sendRules, hostMenu, turnAt = null, drawing = null, sendDraw }: ScreenProps) {
  const t = snap.rules?.draw;
  const [mine, setMine] = useState<DrawOp[]>([]);
  const [color, setColor] = useState<Color>('ink');
  const [text, setText] = useState('');
  // A new turn: start from what the room kept (a reload mid-drawing), else a blank page.
  useEffect(() => setMine(drawing?.turn === t?.turn ? drawing!.ops : []), [t?.turn]);
  if (!t) return null;
  const def = snap.def;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const players = snap.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  const playing = players.includes(viewer);
  const host = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const drawer = t.drawer === viewer;
  const drawerName = t.drawer ? name(t.drawer) : '';
  const word = snap.rules?.words?.[viewer];
  const send = sendRules ?? (() => {});
  const op = (o: DrawOp) => {
    setMine((m) => [...m, o]);
    sendDraw?.(t.turn, o);
  };
  const ops = drawer ? mine : drawing?.turn === t.turn ? drawing.ops : [];
  const guess = () => {
    const g = text.trim();
    if (!g) return;
    send({ type: 'write', answers: [g.slice(0, GUESS_MAX)] });
    setText('');
  };

  const status =
    t.step === 'over' ? 'Game over'
    : t.step === 'ready' ? (drawer ? 'Your turn to draw! Tap Start to see your word. The clock starts.' : `${drawerName} draws next. Get ready to guess!`)
    : drawer ? 'Draw it! No letters or numbers. Tap the right guess when someone gets it.'
    : playing ? `What is ${drawerName} drawing? Type your guesses.`
    : `${drawerName} is drawing…`;

  return (
    <div className="table fb drawguess">
      <PartyTop def={def} hostMenu={hostMenu}>
        <PlayerStrip label="Players (points)">
          {players.map((s) => (
            <PlayerChip key={s} seat={s} name={name(s)} me={s === viewer} lead={s === t.drawer} score={t.scores[s] ?? 0} scoreTitle="Points" badge={s === t.drawer && t.step !== 'over' && 'Drawing'} />
          ))}
        </PlayerStrip>
      </PartyTop>

      {t.step === 'draw' && turnAt !== null && <Countdown deadline={turnAt} seconds={t.seconds} label={(n) => `${n}s left`} />}
      {t.step === 'draw' && drawer && word && (
        <PromptCard label="Your word" className="dg-word">
          <small>Draw:</small> {cardText(def, word)}
        </PromptCard>
      )}
      <StatusLine>{status}</StatusLine>

      {t.step === 'draw' && (
        <>
          <ol className="dg-guesses" aria-label="Guesses">
            {t.guesses.length === 0 && <li className="hint">No guesses yet.</li>}
            {t.guesses.map((g, i) => [g, i] as const).reverse().map(([g, i]) => (
              <li key={i}>
                <span className="np-who">{name(g.seat)}</span> <span className="np-answer">{g.text}</span>
                {drawer && (
                  <button type="button" className="btn small" aria-label={`${g.text} is right`} onClick={() => send({ type: 'pick', group: i })}>
                    ✓ Right
                  </button>
                )}
              </li>
            ))}
          </ol>
          <Canvas ops={ops} onOp={drawer ? op : undefined} color={color} />
          {drawer && (
            <div className="dg-tools" aria-label="Drawing tools">
              {(Object.keys(COLORS) as Color[]).map((c) => (
                <button key={c} type="button" className={`dg-color${color === c ? ' picked' : ''}`} style={{ background: COLORS[c] }} aria-label={c === 'ink' ? 'Black' : c} aria-pressed={color === c} onClick={() => setColor(c)} />
              ))}
              <button type="button" className="btn small" disabled={!linesOf(mine).length} onClick={() => op({ kind: 'undo' })}>
                Undo
              </button>
              <button type="button" className="btn small" disabled={!linesOf(mine).length} onClick={() => op({ kind: 'clear' })}>
                Clear
              </button>
              <button type="button" className="btn small" onClick={() => (op({ kind: 'clear' }), send({ type: 'answer', yes: false }))}>
                New word
              </button>
            </div>
          )}
        </>
      )}

      {t.last && t.step !== 'draw' && (
        <Recap label="Last turn">
          <p className="nhie-last-q">
            <small>{name(t.last.drawer)} drew:</small> {cardText(def, t.last.word)}
          </p>
          <p>{t.last.winner ? `${name(t.last.winner)} got it!` : 'Nobody got it in time.'}</p>
        </Recap>
      )}

      <ActionDock>
        {t.step === 'ready' && (drawer || host) && (
          <button type="button" className="btn primary-btn" onClick={() => send({ type: 'done' })}>
            {drawer ? 'Start' : `Start for ${drawerName}`}
          </button>
        )}
        {t.step === 'draw' && playing && !drawer && (
          <form
            className="dg-guess"
            onSubmit={(e) => {
              e.preventDefault();
              guess();
            }}
          >
            <input value={text} maxLength={GUESS_MAX} placeholder="Your guess" autoComplete="off" enterKeyHint="send" aria-label="Your guess" onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn primary-btn" disabled={!text.trim()}>
              Guess
            </button>
          </form>
        )}
      </ActionDock>
    </div>
  );
}

/** Game over: points, best first (players still at the table). */
export function DrawGuessStandings({ snap, viewer }: ResultProps) {
  const scores = snap.rules?.draw?.scores ?? {};
  const rows = snap.seats
    .filter((s) => s.plays && s.role !== 'spectator')
    .map((s) => [s.id, scores[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), n] as const);
  return <Standings rows={rows} ranked />;
}
