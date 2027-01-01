'use client';
import type { Proof, TableLook } from '@cardtable/schema';
import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NO_STORAGE, getSeat } from '../lobby/db';
import { nameFromAccount } from '../lobby/api';
import { getProfile, newId, setName as saveName } from '../profile';
import { rememberCafe } from './look';
import { scanId } from './scan';
import { TableError, goToRoom, isOut, joinTable, leaveTable, lookAtTable, openTable, sit, tableSeat, troubleText, useTable, writeSeat } from './seat';
import { WifiBox, useAsk } from './TableBar';

const TOKEN = 'cardtable.scan';
let token: string | null = null;
/** This scan's number, and whether the server still has to hear of it: a reload is no scan, one that didn't get through is sent again. */
let scan: string | undefined;
let uncounted = false;

/** The table's token leaves the address at once, so it isn't shared or photographed with it; this tab keeps it for a reload. */
function takeToken() {
  const hash = location.hash.slice(1);
  if (hash) {
    history.replaceState(history.state, '', location.pathname + location.search);
    token = /^[\w-]{22}$/.test(hash) ? hash : null;
  }
  try {
    if (hash) sessionStorage.setItem(TOKEN, token ?? '');
    else token = sessionStorage.getItem(TOKEN) || null;
  } catch {
    // Storage blocked: only a reload is lost.
  }
  scan = token ? scanId(token) : undefined;
  uncounted = !!hash;
}

/** Only for counting wrong codes. Not the profile's id: phones nearby can see that one. */
function device() {
  const key = 'cardtable.device';
  try {
    const id = localStorage.getItem(key) ?? newId();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return undefined;
  }
}

const locate = () =>
  new Promise<Proof>((done, fail) => {
    if (!navigator.geolocation) return fail(new Error('none'));
    navigator.geolocation.getCurrentPosition(({ coords: c }) => done({ by: 'location', lat: c.latitude, lng: c.longitude, accuracy: Math.min(c.accuracy, 100_000) }), fail, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 });
  });

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** `/t#TOKEN`: scanned the QR on a table. Opens a free table, joins one in use, or goes straight back in. */
export function TableScan() {
  const [look, setLook] = useState<TableLook | null>(null);
  const [problem, setProblem] = useState<keyof typeof PROBLEM | null>(null);

  /** `quiet`: the page is in use, so a failure leaves it as it is. */
  const load = async (quiet = false): Promise<TableLook | null> => {
    if (!token) return setProblem('none'), null;
    if (!quiet) setProblem(null);
    const asked = token;
    try {
      const l = await lookAtTable(asked, uncounted ? scan : undefined);
      if (asked !== token) return null; // another table was scanned meanwhile
      uncounted = false;
      if (l.state === 'yours') return await goToRoom(true).catch((e: unknown) => setProblem(isOut(e) ? 'out' : 'trouble')), null;
      if (tableSeat()?.tableId === l.table.id) writeSeat(null); // that stay is over
      rememberCafe(l.cafe);
      setLook(l);
      setProblem(null);
      return l;
    } catch (e) {
      const status = e instanceof TableError ? e.status : -1;
      if (!quiet) setProblem(status === 0 ? 'offline' : status === 429 || status >= 500 || status < 0 ? 'trouble' : 'inactive');
      return null;
    }
  };
  useEffect(() => {
    const arrive = () => {
      takeToken();
      setLook(null);
      void load();
    };
    arrive();
    const onHash = () => location.hash && arrive();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Back from the phone's Wi-Fi settings, or online again: look again by itself.
  const shown = useRef(false);
  shown.current = !!look;
  useEffect(() => {
    const back = () => document.visibilityState !== 'hidden' && token && void load(shown.current);
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  const { seat } = useTable();
  if (problem) return <Problem kind={problem} atTable={!!seat} retry={() => void load()} />;
  if (!look) return <main className="loading">Finding your table…</main>;
  if (seat && seat.tableId !== look.table.id) return <Elsewhere look={look} onLeft={() => load()} />;
  return <Door key={look.table.id} look={look} reload={load} />;
}

const JustPlay = () => (
  <p className="table-just-play">
    <a className="btn" href="/">Just play, without the table</a>
  </p>
);

const PROBLEM = {
  none: ['Scan the QR on your table', 'Open your phone’s camera and point it at the QR code on the table.'],
  inactive: ['This table isn’t active right now', 'The QR code may be an old one, or the cafe has paused its tables. Ask a member of staff.'],
  offline: ['You seem to be offline', 'Check your internet. This page tries again by itself when you are back.'],
  out: ['The host took you out of the game', 'If that wasn’t meant, you can sit down again: ask your friends for the table code.'],
  trouble: ['We couldn’t open this table', 'Something went wrong on our side. Wait a moment and try again.'],
} as const;

function Problem({ kind, atTable, retry }: { kind: keyof typeof PROBLEM; atTable: boolean; retry: () => void }) {
  const [title, text] = PROBLEM[kind];
  const { busy, error, ask } = useAsk();
  return (
    <main className="home table-scan">
      <h1>{title}</h1>
      <p>{text}</p>
      {(kind === 'offline' || kind === 'trouble') && (
        <button type="button" className="primary" onClick={retry}>
          Try again
        </button>
      )}
      {kind === 'out' && (
        <button type="button" className="primary" disabled={busy} onClick={ask(async () => (await leaveTable(), retry()))}>
          Sit down again
        </button>
      )}
      {kind === 'none' && atTable && (
        <button type="button" className="primary" disabled={busy} onClick={ask(() => goToRoom(true))}>
          Back to your table’s game
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <JustPlay />
    </main>
  );
}

/** This phone is still at another table. */
function Elsewhere({ look, onLeft }: { look: TableLook; onLeft: () => Promise<unknown> }) {
  const { seat, table } = useTable();
  const { busy, error, ask } = useAsk();
  const old = table?.label ?? seat?.label;
  return (
    <main className="home table-scan">
      <h1>You’re still at {old}</h1>
      <p>
        You scanned {look.table.label} at {look.cafe.name}. A phone can be at one table at a time, so leave {old} first.
      </p>
      <button type="button" className="primary" disabled={busy} onClick={ask(() => leaveTable().then(onLeft))}>
        Leave {old} and sit here
      </button>
      <button type="button" className="secondary" disabled={busy} onClick={ask(() => goToRoom(true))}>
        Stay at {old}
      </button>
      {error && <p role="alert">{error}</p>}
      <JustPlay />
    </main>
  );
}

/** The way in: a free table is opened (on the cafe's Wi-Fi, by location, or with staff's code), one in use is joined with its code. */
function Door({ look, reload }: { look: TableLook; reload: (quiet?: boolean) => Promise<TableLook | null> }) {
  const [name, setName] = useState(() => getProfile().name);
  useEffect(() => void nameFromAccount().then(() => setName((typed) => typed || getProfile().name)), []);
  const [code, setCode] = useState('');
  const [staffCode, setStaffCode] = useState(false);
  const [busy, setBusy] = useState<'in' | 'wifi' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const wait = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [wait, now]);

  const place = look.cafe.name;
  const table = look.table.label;
  const joining = look.state === 'open';
  const locked = look.state === 'locked';
  const how = joining ? 'join' : locked || staffCode || (!look.onWifi && !look.canLocate) ? 'code' : look.onWifi ? 'wifi' : 'location';
  const digits = how === 'join' ? 4 : how === 'code' ? 6 : 0;

  // Before the box is on screen: a later clear could wipe a digit just typed.
  useLayoutEffect(() => setCode(''), [digits]);

  const enter = async () => {
    const who = name.trim();
    if (!who) return setError('Add your name, so your table knows who you are.');
    if (digits && code.length !== digits) return setError(`The code has ${digits} digits.`);
    saveName(who);
    // Before the table is taken: a browser that can't keep the seat could not play in the room.
    try {
      await getSeat('-');
    } catch {
      return setError(NO_STORAGE);
    }
    let proof: Proof = how === 'code' ? { by: 'code', code } : { by: 'wifi' };
    if (how === 'location')
      try {
        proof = await locate();
      } catch (e) {
        setStaffCode(true);
        return setError((e as GeolocationPositionError).code === 1 ? 'Your phone didn’t share its location. That’s fine: ask a member of staff for a code.' : 'Your phone couldn’t find where it is. Ask a member of staff for a code.');
      }
    const base = { token, name: who, device: device(), scan };
    try {
      await sit(await (joining ? joinTable({ ...base, code }) : openTable({ ...base, proof })), look.cafe);
    } catch (e) {
      if (!(e instanceof TableError)) return setError(NO_STORAGE);
      if (e.status === 0 || e.status >= 500) return setError(troubleText(e));
      if (e.status === 429) {
        const at = Date.now();
        setNow(at);
        return setUntil(at + (e.waitSeconds ?? 60) * 1000);
      }
      setCode('');
      if (joining && e.status === 403) return setError('That code isn’t right. Ask your friends to read out the code on their phone again.');
      // The table may have changed hands or locked since we looked.
      const l = await reload(e.status !== 404);
      if (e.status !== 403 || (l && l.state !== look.state)) return setNote(l?.state === 'open' ? 'Someone at your table has just opened it.' : 'This table has just changed. Try again.');
      if (how !== 'code') setStaffCode(true);
      setError(how === 'code' ? 'That code didn’t work. Ask staff for a new one.' : `We couldn’t tell that you’re at ${place}. Ask a member of staff for a code.`);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || wait) return;
    setBusy('in');
    setError(null);
    setNote(null);
    void enter().finally(() => setBusy(null));
  };
  const checkWifi = () => {
    setBusy('wifi');
    setNote(null);
    void reload(true)
      .then((l) => {
        if (l?.onWifi) setStaffCode(false);
        else setNote(l ? `This phone isn’t on ${look.wifi?.name ?? 'the cafe’s Wi-Fi'} yet. You can also go on without it.` : 'Could not check. Look at your internet and try again.');
      })
      .finally(() => setBusy(null));
  };

  // With a code to type, that comes first: on a small phone the Wi-Fi would push it off the screen.
  const wifi = look.onWifi ? (
    <p className="table-on-wifi">You’re on the cafe’s Wi-Fi ✓</p>
  ) : (
    look.wifi && (
      <WifiBox wifi={look.wifi}>
        <button type="button" className="btn" disabled={!!busy} onClick={checkWifi}>
          {busy === 'wifi' ? 'Checking…' : 'Joined? Check again'}
        </button>
      </WifiBox>
    )
  );

  return (
    <main className="home table-scan">
      <form className="form setup" onSubmit={submit}>
        <h1>
          {table} at {place}
        </h1>
        {look.cafe.welcome && <p>{look.cafe.welcome}</p>}
        {note && <p role="status">{note}</p>}
        <p>
          {joining
            ? 'This table is in use. If they’re your friends, ask them for the 4-digit code on their phone.'
            : locked
              ? 'Staff have just reset this table. Ask them for a 6-digit code to open it.'
              : how === 'code'
                ? 'You’re first here. Ask a member of staff for a 6-digit code to open the table.'
                : 'You’re first here. Open the table, then your friends scan the same QR to join you.'}
        </p>
        {!digits && wifi}
        <label>
          Your name
          <input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" placeholder="e.g. Asha" />
        </label>
        {digits > 0 && (
          <label className="ph-no-capture">
            {joining ? 'Table code (4 digits)' : 'Code from staff (6 digits)'}
            <input className="code-input" inputMode="numeric" autoComplete="off" maxLength={digits} value={code} onChange={(e) => (setCode(e.target.value.replace(/\D/g, '')), setError(null))} />
          </label>
        )}
        {digits > 0 && wifi}
        {how === 'location' && <p className="muted">Your phone will ask to share your location. We use it once, to check you’re at the cafe, and don’t keep it.</p>}
        {!joining && !locked && (look.onWifi || look.canLocate) && (
          <button type="button" className="linkish" onClick={() => (setStaffCode(how !== 'code'), setError(null))}>
            {how !== 'code' ? 'I have a code from staff' : look.onWifi ? 'Open it without a code' : 'Check my location instead'}
          </button>
        )}
        <p className="muted">
          We record this table’s time, games and bill for the cafe. No names. <a href="/privacy">Privacy</a>
        </p>
        <JustPlay />
        <div className="start-bar">
          {error && <p role="alert">{error}</p>}
          {wait > 0 && (
            <p>
              <span role="alert">Too many tries.</span> You can try again in <b>{clock(wait)}</b>.
            </p>
          )}
          <button type="submit" className="primary" disabled={!!busy || wait > 0}>
            {busy === 'in' ? 'One moment…' : joining ? 'Join this table' : how === 'location' ? `Check you’re at ${place}` : 'Open this table'}
          </button>
        </div>
      </form>
    </main>
  );
}
