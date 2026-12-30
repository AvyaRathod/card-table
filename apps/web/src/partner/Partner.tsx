'use client';
import type { CafeMembership, CafeSettings } from '@cardtable/schema';
import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { ContentAdmin } from '../admin/ContentAdmin';
import { isSignedIn, signOut } from '../auth/auth';
import { type Me, me as whoAmI } from '../lobby/api';
import { Numbers } from '../numbers/Numbers';
import { Offers } from '../offers/Offers';
import { SignedLink } from './Agreement';
import { Details } from './Details';
import { Games } from './Games';
import { Look } from './Look';
import { Loyalty } from './Loyalty';
import { People } from './People';
import { type Step, Setup, setupSteps } from './Setup';
import { Tables } from './Tables';
import { Wifi } from './Wifi';
import { cafeApi } from './lib';
import { Unsaved } from './parts';

export type Tab = 'setup' | 'look' | 'games' | 'questions' | 'tables' | 'offers' | 'loyalty' | 'details' | 'wifi' | 'people' | 'numbers';
const TABS: [Tab, string][] = [
  ['setup', 'Setup'],
  ['look', 'Look'],
  ['games', 'Games'],
  ['questions', 'Questions'],
  ['tables', 'Tables'],
  ['offers', 'Offers'],
  ['loyalty', 'Loyalty'],
  ['details', 'Cafe details'],
  ['wifi', 'Wi-Fi'],
  ['people', 'People'],
  ['numbers', 'Numbers'],
];
const hashCafe = () => decodeURIComponent(location.hash.slice(1));
const toSignIn = () => location.replace(`/signin?next=${encodeURIComponent(`/partner${location.hash}`)}`);

/** `/partner[#cafe id]`: a cafe admin's settings. Super admins arrive with the cafe's id; everyone else gets a cafe of their own. */
export function Partner() {
  const [me, setMe] = useState<Me | null>(null);
  const [cafeId, setCafeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsaved = useRef(false);

  const load = async () => {
    if (!isSignedIn()) return toSignIn();
    setError(null);
    const m = await whoAmI();
    if (!m) return isSignedIn() ? setError('Could not reach the server.') : toSignIn();
    const mine = m.cafes ?? [];
    setMe(m);
    setCafeId(hashCafe() || (mine.find((c) => c.role === 'admin') ?? mine[0])?.id || null);
  };
  useEffect(() => {
    void load();
    const ask = (e: BeforeUnloadEvent) => unsaved.current && e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, []);

  /** True when nothing typed would be lost, or they don't mind. */
  const mayLeave = () => {
    if (unsaved.current && !confirm('You have changes that aren’t saved. Leave without saving them?')) return false;
    unsaved.current = false; // answered: the browser needn't ask again
    return true;
  };
  const link = (e: MouseEvent) => void (mayLeave() || e.preventDefault());
  const cafes = me?.cafes ?? [];
  return (
    <main className="home partner ph-no-capture">
      <a href={me?.role === 'admin' ? '/admin' : '/'} className="back-link" onClick={link}>
        ← {me?.role === 'admin' ? 'Admin' : 'All games'}
      </a>
      {!me ? (
        error ? (
          <Failed text={error} onRetry={() => void load()} />
        ) : (
          <p className="muted">Loading…</p>
        )
      ) : (
        <>
          <p className="pc-who muted">
            Signed in as {me.email} ·{' '}
            <button type="button" className="link" onClick={() => mayLeave() && void signOut().then(toSignIn)}>
              Sign out
            </button>
          </p>
          {cafes.length > 1 && cafeId && (
            <label className="admin-field">
              Cafe{' '}
              <select
                value={cafeId}
                onChange={(e) => {
                  if (!mayLeave()) return;
                  history.replaceState(null, '', `#${e.target.value}`); // a reload stays on this cafe
                  setCafeId(e.target.value);
                }}
              >
                {!cafes.some((c) => c.id === cafeId) && <option value={cafeId}>The cafe you opened</option>}
                {cafes.map((c: CafeMembership) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {cafeId ? (
            <Unsaved value={unsaved}>
              <Cafe key={cafeId} id={cafeId} mayLeave={mayLeave} onLink={link} />
            </Unsaved>
          ) : me.role === 'admin' ? (
            <p>
              Pick a cafe under Cafes in <a href="/admin">Admin</a>.
            </p>
          ) : (
            <p>This account isn’t on any cafe’s team. If someone sent you an invite link, open it again, or sign in with the email you joined with.</p>
          )}
        </>
      )}
    </main>
  );
}

function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <>
      <p role="alert">{text}</p>
      <button type="button" className="btn" onClick={onRetry}>
        Try again
      </button>
    </>
  );
}

const hiddenKey = (id: string) => `cardtable.setupHidden.${id}`;

function Cafe({ id, mayLeave, onLink }: { id: string; mayLeave: () => boolean; onLink: (e: MouseEvent) => void }) {
  const [cafe, setCafe] = useState<CafeSettings | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [tab, setTab] = useState<Tab>('setup');
  const [setup, setSetup] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const picked = useRef<HTMLButtonElement>(null);
  // On a phone the tabs are wider than the screen: the open one stays in view.
  useEffect(() => void picked.current?.scrollIntoView?.({ inline: 'center', block: 'nearest' }), [tab, cafe]);
  useEffect(() => {
    live.current = true;
    void load();
    return () => void (live.current = false);
  }, []);

  const fail = (e: Error) => live.current && (isSignedIn() ? setError(e.message) : toSignIn());
  async function load() {
    setError(null);
    try {
      const c = await cafeApi<CafeSettings>(id, 'GET', '');
      const s = c.role === 'admin' ? await setupSteps(c) : [];
      if (!live.current) return;
      const hide = s.every((x) => x.done) || (s.every((x) => x.done || x.optional) && localStorage.getItem(hiddenKey(id)) === '1');
      setCafe(c);
      setSteps(s);
      setSetup(!hide);
      if (hide) setTab('look');
    } catch (e) {
      fail(e as Error);
    }
  }
  const open = (t: Tab) => {
    if (t === tab || !mayLeave()) return;
    setTab(t);
    if (t !== 'setup' || !cafe) return;
    // The other screens may have ticked a step off.
    setSteps(null);
    setupSteps(cafe).then((s) => live.current && setSteps(s), fail);
  };

  if (error) return <Failed text={error} onRetry={() => void load()} />;
  if (!cafe) return <p className="muted">Loading…</p>;
  const liveTables = (
    <a href={`/staff?cafe=${cafe.id}`} className="btn small" onClick={onLink}>
      Live tables
    </a>
  );
  if (cafe.role !== 'admin')
    return (
      <>
        <h1>{cafe.name}</h1>
        <p>You’re on the staff here. Only the cafe’s admin can change these settings. Your page is the live tables.</p>
        <p>{liveTables}</p>
      </>
    );
  return (
    <>
      <header className="admin-head">
        <h1>{cafe.name}</h1>
        {liveTables}
      </header>
      {cafe.status === 'paused' ? (
        <p className="pc-warn">This cafe is paused: its QR codes don’t work and nothing here can be changed. Ask Card Table to turn it back on.</p>
      ) : (
        <p className="muted pc-tight">
          Your cafe’s page:{' '}
          <a href={`/${cafe.slug}`} target="_blank" rel="noreferrer">
            {location.host}/{cafe.slug}
          </a>{' '}
          · <SignedLink cafeId={id} />
        </p>
      )}
      <div className="admin-tabs" role="tablist" aria-label="Cafe settings">
        {TABS.filter(([t]) => t !== 'setup' || setup).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} ref={tab === t ? picked : undefined} onClick={() => open(t)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'setup' && (steps ? <Setup steps={steps} onTab={open} onHide={() => (localStorage.setItem(hiddenKey(id), '1'), setSetup(false), setTab('look'))} /> : <p className="muted">Loading…</p>)}
      {tab === 'look' && <Look cafe={cafe} onCafe={setCafe} />}
      {tab === 'games' && <Games cafeId={id} />}
      {tab === 'questions' && (
        <>
          <p className="lead">Add your own questions, like a quiz about your cafe. Your packs sit beside Card Table’s, and only guests here can play them.</p>
          <ContentAdmin api={`/partner/api/${id}`} />
        </>
      )}
      {tab === 'tables' && <Tables cafe={cafe} />}
      {tab === 'offers' && <Offers cafe={cafe} />}
      {tab === 'loyalty' && <Loyalty cafe={cafe} onCafe={setCafe} />}
      {tab === 'details' && <Details cafe={cafe} onCafe={setCafe} />}
      {tab === 'wifi' && <Wifi cafe={cafe} onCafe={setCafe} />}
      {tab === 'people' && <People cafe={cafe} />}
      {tab === 'numbers' && <Numbers cafeId={id} slug={cafe.slug} timezone={cafe.timezone} />}
    </>
  );
}
