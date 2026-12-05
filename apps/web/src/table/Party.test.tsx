import { engine, seededRng } from '@cardtable/engine';
import type { GameDef, Intent, Seat } from '@cardtable/schema';
import { housie, mafiaDef, neverHaveIEverDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { Housie } from './Housie';
import { Mafia } from './Mafia';
import { NeverHaveIEver } from './NeverHaveIEver';
import { emptyRoom, roomReducer } from './useRoom';

afterEach(cleanup);

/** A room driven in process; `ui(seat)` renders that seat's screen from what that seat's phone received. */
function game(def: GameDef, names: string[], Screen: typeof Mafia) {
  const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, def, seats, seededRng(4), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  const ui = (seat: string) => {
    cleanup();
    t.actAs(seat);
    const send = (intent: Intent) => t.send({ type: 'intent', reqId: `r${n++}`, intent });
    render(<Screen snap={view.snapshot!} viewer={seat} sendRules={send} />);
    return view.snapshot!;
  };
  return { ui };
}

describe('Never Have I Ever screen', () => {
  it('asker picks 1 of 5, everyone answers, then all answers show', () => {
    const { ui } = game(neverHaveIEverDef('mild'), ['Ravi', 'Asha', 'Meera'], NeverHaveIEver);
    ui('s2');
    expect(screen.getByText(/Ravi is picking/)).toBeTruthy();
    ui('s1');
    const options = screen.getByLabelText('Statements to ask').querySelectorAll('button');
    expect(options).toHaveLength(5);
    fireEvent.click(options[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Ask everyone' }));
    for (const [s, yes] of [['s1', true], ['s2', false], ['s3', true]] as const) {
      ui(s);
      expect(screen.getByLabelText('Statement').textContent).toMatch(/^Never have I ever /);
      fireEvent.click(screen.getByRole('button', { name: yes ? 'I have' : 'I have not' }));
    }
    const snap = ui('s2');
    expect(snap.rules!.nhie!.asker).toBe('s2');
    expect(screen.getByText('I have (take a sip!)').nextElementSibling!.textContent).toBe('Ravi, Meera');
    expect(screen.getByText('I have not').nextElementSibling!.textContent).toBe('You');
  });
});

describe('Mafia screen', () => {
  it('each phone receives only its own role; night picks, morning news, day vote', () => {
    const { ui } = game(mafiaDef({ mafia: 1, police: 1, doctor: 1 }), ['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'], Mafia);
    const roles: Record<string, string> = {};
    for (const s of ['s1', 's2', 's3', 's4', 's5']) {
      const snap = ui(s);
      expect(Object.keys(snap.rules!.secret!)).toEqual([s]); // nobody else's secret reached this phone
      expect(snap.rules!.mafia!.roles).toBeNull();
      roles[s] = snap.rules!.secret![s]!.role;
    }
    const of = (r: string) => Object.keys(roles).filter((s) => roles[s] === r);
    const [maf] = of('mafia');
    const [civ] = of('civilian');
    ui(civ!);
    expect(screen.getByText(/Night\. The mafia, police and doctors/)).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Kill|^Save|^Suspect/ })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Your secret role/ }));
    expect(screen.getByText('You are a civilian')).toBeTruthy();

    // The mafia kills the civilian, the doctor saves them, the police suspect the mafia.
    ui(maf!);
    fireEvent.click(screen.getByRole('button', { name: `Kill ${['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'][Number(civ!.slice(1)) - 1]}` }));
    ui(of('doctor')[0]!);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Save ${['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'][Number(civ!.slice(1)) - 1]}`) }));
    ui(of('police')[0]!);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Suspect ${['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'][Number(maf!.slice(1)) - 1]}`) }));

    ui(civ!);
    expect(screen.getByText(/but a doctor saved them!/)).toBeTruthy();
    expect(screen.getByText('The police suspected the right person.')).toBeTruthy();
    expect(screen.getByText(/Day\. Talk it over/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Vote out/ })).toHaveLength(4);
  });
});

describe('Housie screen', () => {
  it('host calls numbers only they see; players mark their own ticket; host checks a claim', () => {
    const { ui } = game(housie, ['Ravi', 'Asha', 'Meera'], Housie);
    for (let i = 0; i < 90; i++) {
      ui('s1');
      fireEvent.click(screen.getByRole('button', { name: 'Next number' }));
    }
    ui('s1');
    expect(screen.getByText('90 of 90 called')).toBeTruthy();
    // A player: own ticket only, no called numbers, no Next number button.
    const p = ui('s2');
    expect(Object.keys(p.rules!.tickets!)).toEqual(['s2']);
    expect(p.rules!.tickets!.s2!.called).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Next number' })).toBeNull();
    expect(screen.queryByLabelText('Numbers called')).toBeNull();
    const cell = screen.getByLabelText('Your ticket').querySelector('button.hs-cell')!;
    fireEvent.click(cell);
    expect(ui('s2').rules!.tickets!.s2!.marks).toEqual([Number(cell.textContent)]);
    // The host checks Asha for the first line: every number is out, so she wins it.
    ui('s1');
    fireEvent.click(screen.getByRole('radio', { name: 'Asha' }));
    fireEvent.click(screen.getByRole('radio', { name: 'First line' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check ticket' }));
    ui('s1');
    expect(screen.getByText('✅ Asha wins First line!')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'First line' })).toBeNull();
    ui('s3');
    expect(screen.getByText('✅ Asha wins First line!')).toBeTruthy();
    // Players see the verdict, never which numbers were called; the host does.
    expect(document.querySelectorAll('.hs-check .hs-cell.hit, .hs-check .hs-cell.miss')).toHaveLength(0);
    expect(document.querySelectorAll('.hs-check .hs-cell.need')).toHaveLength(5);
    ui('s1');
    expect(document.querySelectorAll('.hs-check .hs-cell.hit')).toHaveLength(5);
  });
});
