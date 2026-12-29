'use client';
import type { CafeNetwork, CafePeople, CafeSettings, CafeTable } from '@cardtable/schema';
import type { Tab } from './Partner';
import { cafeApi } from './lib';

export type Step = { tab: Tab; title: string; why: string; done: boolean; optional?: boolean };

/** What a new cafe still has to do, from what it has saved. */
export async function setupSteps(cafe: CafeSettings): Promise<Step[]> {
  const [{ tables }, { networks }, people] = await Promise.all([
    cafeApi<{ tables: CafeTable[] }>(cafe.id, 'GET', '/tables'),
    cafeApi<{ networks: CafeNetwork[] }>(cafe.id, 'GET', '/networks'),
    cafeApi<CafePeople>(cafe.id, 'GET', '/people'),
  ]);
  return [
    { tab: 'details', title: 'Say where your cafe is', why: 'So only phones at your cafe can start a table. Add your logo while you’re there.', done: !!cafe.place },
    { tab: 'look', title: 'Pick your look', why: 'Your colours and lettering, instead of Card Table’s.', done: !!cafe.theme, optional: true },
    { tab: 'wifi', title: 'Add your guest Wi-Fi', why: 'Guests on it start a table without any other check.', done: !!cafe.wifi && networks.length > 0, optional: true },
    { tab: 'people', title: 'Invite your staff', why: 'They see the live tables on their own phones.', done: people.members.some((m) => m.role === 'staff') || people.invites.some((i) => i.role === 'staff'), optional: true },
    { tab: 'tables', title: 'Add your tables and print their QR cards', why: 'One card on each table. This is how guests get in.', done: tables.length > 0 },
  ];
}

export function Setup({ steps, onTab, onHide }: { steps: Step[]; onTab: (t: Tab) => void; onHide: () => void }) {
  const next = steps.find((s) => !s.done && !s.optional) ?? steps.find((s) => !s.done);
  const ready = steps.every((s) => s.done || s.optional);
  return (
    <>
      <p className="lead">{ready ? 'Your cafe is ready. Scan a printed card with your phone to try it as a guest.' : 'A few steps and your guests can play. Do them in any order.'}</p>
      <ol className="admin-games pc-steps">
        {steps.map((s) => (
          <li key={s.tab}>
            <span className={`pc-tick${s.done ? ' done' : ''}`} role="img" aria-label={s.done ? 'Done' : 'Not done yet'}>
              {s.done ? '✓' : ''}
            </span>
            <span className="admin-game">
              <strong>{s.title}</strong>
              <small>
                {s.optional && 'Optional. '}
                {s.why}
              </small>
            </span>
            <button type="button" className={`btn small${s === next ? ' primary-btn' : ''}`} aria-label={`${s.done ? 'Change' : 'Do this'}: ${s.title}`} onClick={() => onTab(s.tab)}>
              {s.done ? 'Change' : 'Do this'}
            </button>
          </li>
        ))}
      </ol>
      {ready && (
        <button type="button" className="btn" onClick={onHide}>
          Hide this list
        </button>
      )}
    </>
  );
}
