'use client';
import type { CafeMembership, CafeSettings } from '@cardtable/schema';
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { ContentAdmin } from '../admin/ContentAdmin';
import { isSignedIn, signOut } from '../auth/auth';
import { type Me, me as whoAmI } from '../lobby/api';
import { cafeAddress } from '../net/server';
import { Numbers } from '../numbers/Numbers';
import { Offers } from '../offers/Offers';
import { type Section, Shell } from '../work/Shell';
import { SignedLink } from './Agreement';
import { Cafes } from './Cafes';
import { Details } from './Details';
import { Games } from './Games';
import { Look } from './Look';
import { Links } from './Links';
import { Loyalty } from './Loyalty';
import { People } from './People';
import { type Step, Setup, setupSteps } from './Setup';
import { Tables } from './Tables';
import { Wifi } from './Wifi';
import { cafeApi } from './lib';
import { Unsaved } from './parts';

export type Tab = 'setup' | 'look' | 'games' | 'questions' | 'tables' | 'offers' | 'loyalty' | 'details' | 'wifi' | 'people' | 'links' | 'numbers';
const SECTIONS: Section<Tab>[] = [
  { title: 'Your cafe', items: [['setup', 'Setup'], ['details', 'Cafe details'], ['look', 'Look'], ['wifi', 'Wi-Fi'], ['people', 'People']] },
  { title: 'Playing', items: [['tables', 'Tables'], ['games', 'Games'], ['questions', 'Question packs']] },
  { title: 'Guests', items: [['offers', 'Offers'], ['loyalty', 'Loyalty'], ['links', 'Links'], ['numbers', 'Numbers']] },
];
const hashCafe = () => decodeURIComponent(location.hash.slice(1));
const toSignIn = () => location.replace(`/signin?next=${encodeURIComponent(`/partner${location.hash}`)}`);

/** `/partner[#cafe id]`: a cafe admin's settings. Without an id: the list of their cafes, or their only one. Super admins arrive with the cafe's id. */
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
    only.current = mine.length === 1 ? mine[0]!.id : null;
    show(hashCafe() || only.current);
  };
  const shown = useRef<string | null>(null);
  const only = useRef<string | null>(null);
  const show = (id: string | null) => setCafeId((shown.current = id));
  /** Another cafe, or with null the list of them; the browser's Back undoes it. */
  const go = (id: string | null) => {
    if (id === shown.current || !mayLeave()) return;
    history.pushState(null, '', id ? `#${id}` : location.pathname);
    show(id);
  };
  useEffect(() => {
    void load();
    const back = () => {
      const id = hashCafe() || only.current;
      if (id === shown.current) return;
      if (mayLeave()) show(id);
      else history.pushState(null, '', shown.current ? `#${shown.current}` : location.pathname);
    };
    addEventListener('popstate', back);
    const ask = (e: BeforeUnloadEvent) => unsaved.current && e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => (removeEventListener('beforeunload', ask), removeEventListener('popstate', back));
  }, []);

  /** True when nothing typed would be lost, or they don't mind. */
  const mayLeave = () => {
    if (unsaved.current && !confirm('You have changes that aren’t saved. Leave without saving them?')) return false;
    unsaved.current = false; // answered: the browser needn't ask again
    return true;
  };
  const link = (e: MouseEvent) => void (mayLeave() || e.preventDefault());
  const cafes = me?.cafes ?? [];
  const foot = (
    <>
      <a href={me?.role === 'admin' ? '/admin' : '/'} onClick={link}>
        ← {me?.role === 'admin' ? 'Admin' : 'All games'}
      </a>
      {me && (
        <>
          <small className="ph-no-capture">Signed in as {me.phone}</small>
          <button type="button" className="link" onClick={() => mayLeave() && void signOut().then(toSignIn)}>
            Sign out
          </button>
        </>
      )}
    </>
  );
  if (me && cafeId) {
    const pick = cafes.length > 1 && (
      <div className="wk-cafe">
        <label>
          Cafe
          <select value={cafeId} onChange={(e) => go(e.target.value)}>
            {!cafes.some((c) => c.id === cafeId) && <option value={cafeId}>The cafe you opened</option>}
            {cafes.map((c: CafeMembership) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="link" onClick={() => go(null)}>
          See all your cafes
        </button>
      </div>
    );
    return (
      <Unsaved value={unsaved}>
        <Cafe key={cafeId} id={cafeId} mayLeave={mayLeave} onLink={link} pick={pick} foot={foot} />
      </Unsaved>
    );
  }
  return (
    <Shell name={cafes.length ? 'Your cafes' : 'Cafe settings'} foot={foot}>
      {!me ? (
        error ? (
          <Failed text={error} onRetry={() => void load()} />
        ) : (
          <p className="muted">Loading…</p>
        )
      ) : cafes.length ? (
        <Cafes cafes={cafes} onOpen={go} />
      ) : me.role === 'admin' ? (
        <p>
          Pick a cafe under Cafes in <a href="/admin">Admin</a>.
        </p>
      ) : (
        <p>This account isn’t on any cafe’s team. If someone sent you an invite link, open it again, or sign in with the mobile number you joined with.</p>
      )}
    </Shell>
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

function Cafe({ id, mayLeave, onLink, pick, foot }: { id: string; mayLeave: () => boolean; onLink: (e: MouseEvent) => void; pick: ReactNode; foot: ReactNode }) {
  const [cafe, setCafe] = useState<CafeSettings | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [tab, setTab] = useState<Tab>('setup');
  const [setup, setSetup] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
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

  if (error || !cafe)
    return (
      <Shell name="Cafe settings" top={pick} foot={foot}>
        {error ? <Failed text={error} onRetry={() => void load()} /> : <p className="muted">Loading…</p>}
      </Shell>
    );
  const liveTables = (
    <a href={`/staff?cafe=${cafe.id}`} className="btn primary-btn" onClick={onLink}>
      Live tables
    </a>
  );
  if (cafe.role !== 'admin')
    return (
      <Shell name={cafe.name} top={pick} foot={foot}>
        <p>You’re on the staff here. Only the cafe’s admin can change these settings. Your page is the live tables.</p>
        <p>{liveTables}</p>
      </Shell>
    );
  const top = (
    <>
      {pick}
      {liveTables}
    </>
  );
  const about = (
    <>
      <a href={`//${cafeAddress(cafe.slug)}`} target="_blank" rel="noreferrer">
        Your cafe’s page ↗
      </a>
      <SignedLink cafeId={id} />
      {foot}
    </>
  );
  const sections = SECTIONS.map((s) => ({ ...s, items: s.items.filter(([t]) => (t !== 'setup' || setup) && (t !== 'loyalty' || cafe.loyaltyOpen)) }));
  return (
    <Shell name={cafe.name} label="Cafe settings" sections={sections} at={tab} onPick={open} top={top} foot={about}>
      {cafe.status === 'paused' && <p className="pc-warn">This cafe is paused: its QR codes don’t work and nothing here can be changed. Ask Banter to turn it back on.</p>}
      {tab === 'setup' && (steps ? <Setup steps={steps} onTab={open} onHide={() => (localStorage.setItem(hiddenKey(id), '1'), setSetup(false), setTab('look'))} /> : <p className="muted">Loading…</p>)}
      {tab === 'look' && <Look cafe={cafe} onCafe={setCafe} />}
      {tab === 'games' && <Games cafeId={id} />}
      {tab === 'questions' && (
        <>
          <p className="lead">What your guests are asked. Switch off any pack you don’t want here, and make your own, like a quiz about your cafe.</p>
          <ContentAdmin api={`/partner/api/${id}`} />
        </>
      )}
      {tab === 'tables' && <Tables cafe={cafe} onCafe={setCafe} />}
      {tab === 'offers' && <Offers cafe={cafe} />}
      {tab === 'loyalty' && <Loyalty cafe={cafe} onCafe={setCafe} />}
      {tab === 'details' && <Details cafe={cafe} onCafe={setCafe} />}
      {tab === 'wifi' && <Wifi cafe={cafe} onCafe={setCafe} />}
      {tab === 'people' && <People cafe={cafe} />}
      {tab === 'links' && <Links cafe={cafe} onNumbers={() => open('numbers')} />}
      {tab === 'numbers' && <Numbers cafeId={id} slug={cafe.slug} timezone={cafe.timezone} />}
    </Shell>
  );
}
