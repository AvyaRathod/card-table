import { engine, seededRng } from '@cardtable/engine';
import type { GameDef, Intent, Seat } from '@cardtable/schema';
import { triviaRight } from '@cardtable/rules';
import { golfScore } from '@cardtable/rules';
import { landFace } from '@cardtable/schema';
import { gooseDef, baghChalDef, reversiDef, latrunculiDef, lobbyistDef, fourDef, mansionDef, landGrab, seaBattleDef, kriegsspielDef, whoIsItDef, golf, germanWhist, bingo, charadesDef, drawGuessDef, fishbowlDef, foreheadDef, triviaDef, secretWordDef, twoTruthsDef, hotSeatDef, housie, nameplaceDef, mafiaDef, mostLikelyToDef, neverHaveIEverDef, wouldYouRatherDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { Golf, GolfStandings } from './Golf';
import { Goose } from './Goose';
import { BaghChal } from './BaghChal';
import { Reversi } from './Reversi';
import { Mansion, MansionStandings } from './Mansion';
import { KriegResult, Kriegsspiel } from './Kriegsspiel';
import { FourInARow, FourStandings } from './FourInARow';
import { LandGrab } from './LandGrab';
import { Latrunculi } from './Latrunculi';
import { SeaBattle, SeaBattleResult } from './SeaBattle';
import { WhoIsIt } from './WhoIsIt';
import { WhistStandings, WhistStrip } from './Whist';
import { Forehead, ForeheadStandings } from './Forehead';
import { HotSeat, HotSeatStandings } from './HotSeat';
import { Housie } from './Housie';
import { DrawGuess, linesOf } from './DrawGuess';
import { Trivia, TriviaStandings } from './Trivia';
import { TwoTruths, TwoTruthsStandings } from './TwoTruths';
import { Nameplace, NameplaceStandings } from './Nameplace';
import { Lobbyist, LobbyistStandings } from './Lobbyist';
import { Mafia } from './Mafia';
import { MostLikelyTo, MostLikelyToStandings } from './MostLikelyTo';
import { NeverHaveIEver } from './NeverHaveIEver';
import { WouldYouRather } from './WouldYouRather';
import { seatName } from './model';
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

describe('Would You Rather screen', () => {
  it('asker picks 1 of 5 questions, everyone picks a side in secret, then all picks show under each choice', () => {
    const { ui } = game(wouldYouRatherDef(), ['Ravi', 'Asha', 'Meera'], WouldYouRather);
    ui('s1');
    const options = screen.getByLabelText('Questions to ask').querySelectorAll('button');
    expect(options).toHaveLength(5);
    expect(options[0]!.textContent).toMatch(/^Would you rather .+, or .+\?$/);
    fireEvent.click(options[2]!);
    fireEvent.click(screen.getByRole('button', { name: 'Ask everyone' }));
    let sides: string[] = [];
    for (const [s, first] of [['s1', true], ['s2', false], ['s3', true]] as const) {
      ui(s);
      sides = [...document.querySelectorAll('.thumb button')].map((b) => b.textContent!);
      expect(sides).toHaveLength(2);
      if (s === 's2') expect(screen.queryByText('Ravi, Meera')).toBeNull(); // nobody's pick shows before all are in
      fireEvent.click(screen.getByRole('button', { name: sides[first ? 0 : 1] }));
    }
    const snap = ui('s2');
    expect(snap.rules!.nhie!.asker).toBe('s2');
    expect(screen.getByText(sides[0]!).nextElementSibling!.textContent).toBe('Ravi, Meera');
    expect(screen.getByText(sides[1]!).nextElementSibling!.textContent).toBe('You');
  });
});

describe('Forehead screen', () => {
  it('the guesser starts and sees only "?"; the others see the word and Got it; a point shows on the guesser', () => {
    const { ui } = game(foreheadDef(1, 60), ['Ravi', 'Asha', 'Meera'], Forehead);
    ui('s2');
    expect(screen.getByText('Ravi guesses next. Get ready to give clues.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start/ })).toBeNull();
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const snap = ui('s1');
    expect(screen.getByLabelText('Your word').textContent).toBe('?');
    expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pass' })).toBeTruthy();
    expect(snap.rules!.words).toEqual({});
    ui('s2');
    const word = screen.getByLabelText('The word').textContent!;
    expect(word).not.toMatch(/^[?…]$/);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    ui('s3');
    expect(screen.getByLabelText('Got this turn').textContent).toBe(`Got: ${word}`);
    expect(screen.getByLabelText('The word').textContent).not.toBe(word);
    cleanup();
    render(<ForeheadStandings snap={snap} viewer="s1" />);
    expect(seatName({ ...snap, seats: snap.seats.filter((x) => x.id !== 's3') }, 's1', 's3')).toBe('A player who left');
  });
});

describe('Charades screen', () => {
  it('the actor and the other team see the word and Got it; the actor’s teammate sees "?" and no buttons; teams score', () => {
    const { ui } = game(charadesDef(1, 60), ['Ravi', 'Asha', 'Meera', 'Dev'], Forehead);
    ui('s3');
    expect(screen.getByText('Ravi acts next for your team. Get ready to guess!')).toBeTruthy();
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    ui('s1');
    const word = screen.getByLabelText('Act this').textContent!;
    expect(word).not.toMatch(/^[?…]$/);
    let snap = ui('s3');
    expect(screen.getByLabelText('Your word').textContent).toBe('?');
    expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pass' })).toBeNull();
    expect(snap.rules!.words).toEqual({});
    ui('s2');
    expect(screen.getByLabelText('The word').textContent).toBe(word);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    snap = ui('s4');
    expect(screen.getByLabelText('Team scores').textContent).toBe('Red 1 · Blue 0');
    cleanup();
    render(<ForeheadStandings snap={snap} viewer="s1" />);
    expect(document.querySelector('.fb-standings')!.textContent).toBe('Red: You, Meera 1Blue: Asha, Dev 0');
  });
});

describe('Secret Word screen', () => {
  it('the describer and the other team see the word and its forbidden words; the other team can Buzz for a point', () => {
    const { ui } = game(secretWordDef(1, 60), ['Ravi', 'Asha', 'Meera', 'Dev'], Forehead);
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    ui('s1');
    expect(screen.getByLabelText('Describe this').textContent).not.toContain('|');
    expect(screen.getByLabelText('Forbidden words').textContent).toMatch(/^Don’t say: \w+/);
    expect(screen.getByRole('button', { name: 'Pass' })).toBeTruthy();
    ui('s3');
    expect(screen.queryByLabelText('Forbidden words')).toBeNull();
    ui('s2');
    fireEvent.click(screen.getByRole('button', { name: 'Buzz' }));
    ui('s4');
    expect(screen.getByLabelText('Team scores').textContent).toBe('Red 0 · Blue 1');
  });
});

describe('Fishbowl screen', () => {
  it('shows the round and words left; the rules text follows the round', () => {
    const { ui } = game(fishbowlDef(2, 60), ['Ravi', 'Asha', 'Meera', 'Dev'], Forehead);
    ui('s1');
    expect(screen.getByLabelText('Fishbowl round').textContent).toBe('Round 1 of 3: Describe · 8 left in the bowl');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    ui('s1');
    expect(screen.getByText('Describe it without saying the word! Tap Got it when your team says it.')).toBeTruthy();
    for (let i = 0; i < 8; i++) {
      ui('s1');
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    }
    ui('s2');
    expect(screen.getByLabelText('Fishbowl round').textContent).toBe('Round 2 of 3: One word · 8 left in the bowl');
    expect(screen.getByText(/Your turn to give a one-word clue for Blue!/)).toBeTruthy();
  });
});

describe('Name Place Animal Thing screen', () => {
  it('type answers per category (secret), Done; then every answer shows with points, others can flag, the host moves on', () => {
    const { ui } = game(nameplaceDef('classic', 3, 90), ['Ravi', 'Asha'], Nameplace);
    let snap = ui('s1');
    const L = screen.getByLabelText('Letter').textContent!.slice(-1);
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.getByText('Animal')).toBeTruthy();
    const boxes = screen.getAllByRole('textbox');
    fireEvent.change(boxes[0]!, { target: { value: `${L}eena` } });
    fireEvent.change(boxes[2]!, { target: { value: `${L}at` } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    snap = ui('s2');
    expect(snap.rules!.drafts).toEqual({}); // Ravi's answers never reached this phone
    expect(screen.getByText(/^Type an answer for each/)).toBeTruthy();
    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: `${L}eena` } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    ui('s2');
    const review = screen.getByLabelText('Answers');
    expect(review.textContent).toContain(`${L}at`);
    expect(screen.queryByRole('button', { name: /Next round/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Flag' })[1]!); // Ravi's animal
    snap = ui('s1');
    expect(snap.rules!.npat!.last!.points).toEqual({ s1: [5, 0, 0, 0], s2: [5, 0, 0, 0] });
    fireEvent.click(screen.getByRole('button', { name: 'Next round' }));
    snap = ui('s1');
    expect(snap.rules!.npat).toMatchObject({ step: 'write', scores: { s1: 5, s2: 5 } });
    expect(screen.getAllByRole('textbox').every((b) => (b as HTMLInputElement).value === '')).toBe(true);
    cleanup();
    render(<NameplaceStandings snap={snap} viewer="s1" />);
  });
});

describe('Hot Seat screen', () => {
  it('the hot seat picks, the others guess (secret); the reveal shows the pick and who guessed right', () => {
    const { ui } = game(hotSeatDef(1), ['Ravi', 'Asha', 'Meera'], HotSeat);
    ui('s1');
    expect(screen.getByText(/You’re in the hot seat!/)).toBeTruthy();
    const sides = [...document.querySelectorAll('.thumb button')].map((b) => b.textContent!);
    expect(sides).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: sides[0] }));
    let snap = ui('s2');
    expect(snap.rules!.choices).toEqual({});
    expect(screen.getByLabelText('Question').textContent).toMatch(/^Would Ravi rather/);
    fireEvent.click(screen.getByRole('button', { name: sides[0] }));
    ui('s3');
    fireEvent.click(screen.getByRole('button', { name: sides[1] }));
    snap = ui('s2');
    expect(snap.rules!.hotseat!.scores).toEqual({ s2: 1 });
    expect(screen.getByLabelText('The reveal').textContent).toContain(`Ravi would rather: ${sides[0]}`);
    expect(screen.queryByRole('button', { name: /^Next/ })).toBeNull(); // only the hot seat or the host
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    snap = ui('s2');
    expect(snap.rules!.hotseat!.seat).toBe('s2');
    expect(screen.getByText(/You’re in the hot seat!/)).toBeTruthy();
    cleanup();
    render(<HotSeatStandings snap={snap} viewer="s1" />);
  });
});

describe('Two Truths and a Lie screen', () => {
  it('write three and mark the lie (secret); vote on each player; the reveal shows the lie and the votes', () => {
    const { ui } = game(twoTruthsDef(), ['Ravi', 'Asha', 'Meera'], TwoTruths);
    const fill = (seat: string, lie: number) => {
      ui(seat);
      expect(screen.getByRole('button', { name: 'Mark your lie' })).toHaveProperty('disabled', true);
      screen.getAllByRole('textbox').forEach((box, i) => fireEvent.change(box, { target: { value: `${seat} fact ${i + 1}` } }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Lie' })[lie]!);
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    };
    fill('s1', 1);
    let snap = ui('s2');
    expect(snap.rules!.drafts).toEqual({});
    fill('s2', 0);
    fill('s3', 2);
    ui('s2');
    expect(screen.getByText('Which one is Ravi’s lie? Tap it, then Vote.')).toBeTruthy();
    fireEvent.click(screen.getByText('s1 fact 2'));
    fireEvent.click(screen.getByRole('button', { name: 'Vote' }));
    ui('s3');
    fireEvent.click(screen.getByText('s1 fact 1'));
    fireEvent.click(screen.getByRole('button', { name: 'Vote' }));
    snap = ui('s1');
    expect(screen.getByLabelText('The reveal').textContent).toContain('Your lie was: s1 fact 2');
    expect(snap.rules!.twotruths!.scores).toEqual({ s2: 1, s1: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    ui('s2');
    expect(screen.getByText(/Everyone is hunting for your lie/)).toBeTruthy();
    cleanup();
    render(<TwoTruthsStandings snap={snap} viewer="s1" />);
  });
});

describe('Team Trivia screen', () => {
  it('four answers, one tap each (secret); the reveal marks the right one and who picked it; the host moves on', () => {
    const { ui } = game(triviaDef(5, 20), ['Ravi', 'Asha'], Trivia);
    let snap = ui('s1');
    const right = triviaRight(snap.rules!.trivia!.prompt!);
    let choices = [...document.querySelectorAll('.trivia-choice')].map((b) => b.textContent!);
    expect(choices).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: choices[right]! }));
    ui('s2');
    expect(screen.getByText('Tap your answer. Nobody sees it until everyone is in.')).toBeTruthy();
    choices = [...document.querySelectorAll('.trivia-choice')].map((b) => b.textContent!);
    fireEvent.click(screen.getByRole('button', { name: choices[(right + 1) % 4]! }));
    snap = ui('s1');
    expect(snap.rules!.trivia!.scores).toEqual({ s1: 1 });
    expect(screen.getByLabelText('The answer').textContent).toContain(`${choices[right]} ✓You`);
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    snap = ui('s1');
    expect(snap.rules!.trivia!.turn).toBe(2);
    cleanup();
    render(<TriviaStandings snap={snap} viewer="s1" />);
  });
});

describe('Bingo screen', () => {
  it('a 5×5 card with a free centre; the host sees 75 numbers and can check a Bingo', () => {
    const { ui } = game(bingo, ['Ravi', 'Asha'], Housie);
    ui('s2');
    const card = screen.getByRole('grid', { name: 'Your ticket' });
    expect(card.querySelectorAll('[role=gridcell]')).toHaveLength(25);
    expect(card.textContent).toContain('FREE');
    ui('s1');
    expect(screen.getByText('0 of 75 called')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'First Bingo' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Full house' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next number' }));
    expect(ui('s1').rules!.housie!.count).toBe(1);
  });
});

describe('Draw & Guess screen', () => {
  it('drawing steps fold into lines (clear empties, undo drops the last)', () => {
    const l = (x: number) => ({ kind: 'line' as const, pts: [x, x], color: 'ink' as const, width: 2 });
    expect(linesOf([l(1), l(2), { kind: 'undo' }, l(3)])).toEqual([l(1), l(3)]);
    expect(linesOf([l(1), { kind: 'clear' }, l(2)])).toEqual([l(2)]);
  });

  it('the drawer sees the word and the tools; others guess; the drawer marks the right guess', () => {
    const { ui } = game(drawGuessDef(1, 80), ['Ravi', 'Asha', 'Meera'], DrawGuess);
    ui('s2');
    expect(screen.getByText('Ravi draws next. Get ready to guess!')).toBeTruthy();
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    ui('s1');
    expect(screen.getByLabelText('Your word').textContent).toMatch(/^Draw: \w/);
    expect(screen.getByLabelText('Drawing tools')).toBeTruthy();
    ui('s2');
    expect(screen.queryByLabelText('Your word')).toBeNull();
    expect(screen.getByLabelText('The drawing')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your guess'), { target: { value: 'tiger' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guess' }));
    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'tiger is right' }));
    const snap = ui('s3');
    expect(snap.rules!.draw).toMatchObject({ drawer: 's2', scores: { s1: 1, s2: 1 }, last: { winner: 's2' } });
    expect(screen.getByLabelText('Last turn').textContent).toContain('Asha got it!');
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
    expect(screen.getByRole('button', { name: /You are\s*Civilian/ })).toBeTruthy();

    // The mafia kills the civilian, the doctor saves them, the police suspect the mafia.
    ui(maf!);
    fireEvent.click(screen.getByRole('button', { name: `Kill ${['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'][Number(civ!.slice(1)) - 1]}` }));
    ui(of('doctor')[0]!);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Save ${['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'][Number(civ!.slice(1)) - 1]}`) }));
    ui(of('police')[0]!);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Suspect ${['Ravi', 'Asha', 'Meera', 'Dev', 'Kim'][Number(maf!.slice(1)) - 1]}`) }));

    ui(civ!);
    expect(screen.getByText(/but a doctor saved you!/)).toBeTruthy();
    expect(screen.getByText('The police’s suspect was mafia.')).toBeTruthy();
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

describe('Most Likely To screen', () => {
  const voteFor = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Pick ${name}` }));
    fireEvent.click(screen.getByRole('button', { name: `Vote for ${name}` }));
  };

  it('vote (never yourself, secret until all are in), reveal, the host moves on, and the final standings', () => {
    const { ui } = game(mostLikelyToDef(3), ['Ravi', 'Asha', 'Meera'], MostLikelyTo);
    ui('s2');
    expect(screen.getByLabelText('Prompt').textContent).toMatch(/^Who is most likely to .+\?$/);
    expect(screen.queryByRole('button', { name: 'Pick You' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Vote' }) as HTMLButtonElement).disabled).toBe(true);
    voteFor('Meera');
    ui('s2');
    expect(screen.getByText(/You voted for Meera\. Waiting for [A-Z][a-z]+, [A-Z][a-z]+…/)).toBeTruthy();

    ui('s3');
    expect(screen.getByLabelText('voted')).toBeTruthy(); // Asha has voted…
    expect(screen.queryByText(/→/)).toBeNull(); // …but not for whom
    voteFor('Ravi');
    ui('s1');
    voteFor('Meera');

    ui('s2');
    expect(screen.getByText('Meera wins the round')).toBeTruthy();
    ui('s3');
    expect(screen.getByText('You win the round')).toBeTruthy();
    ui('s2');
    expect(screen.getByText(/You → Meera/)).toBeTruthy();
    expect(screen.getByText('Waiting for the host to move on…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next prompt' })).toBeNull();

    ui('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Next prompt' }));
    ui('s1');
    expect(screen.getByText('Round 2 of 3')).toBeTruthy();

    for (let round = 2; round <= 3; round++) {
      for (const [s, pick] of [['s1', 'Asha'], ['s2', 'Ravi'], ['s3', 'Asha']] as const) {
        ui(s);
        voteFor(pick);
      }
      ui('s1');
      fireEvent.click(screen.getByRole('button', { name: round === 3 ? 'Finish' : 'Next prompt' }));
    }
    const snap = ui('s3');
    expect(screen.getByText('Game over')).toBeTruthy();
    cleanup();
    render(<MostLikelyToStandings snap={snap} viewer="s3" />);
    expect([...document.querySelectorAll('.fb-standings li')].map((li) => li.textContent)).toEqual(['Asha 2', 'You 1']);
  });
});

describe('The Lobbyist screen', () => {
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('answer, your side (the same lines for the Lobbyist), vote, reveal, finish; and the same answers bring a new question', () => {
    const names = ['Ravi', 'Asha', 'Meera'];
    const { ui } = game(lobbyistDef(1), names, Lobbyist);
    const seats = ['s1', 's2', 's3'];
    for (const s of seats) (ui(s), tap('Yes'));
    ui('s2');
    expect(screen.getByText('Everyone said YES')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New question' })).toBeNull();
    ui('s1');
    tap('New question');

    ui('s1');
    expect(screen.getByText('Round 1 of 1')).toBeTruthy();
    tap('Yes');
    ui('s2');
    expect(screen.getAllByLabelText('answered')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('YES'); // who has answered, not what
    tap('No');
    ui('s3');
    tap('No');

    const shape = (el: Element): string => `${el.tagName}.${el.className}(${[...el.children].map(shape).join()})`;
    const screens = seats.map((s) => {
      ui(s);
      return { s, text: screen.getByLabelText('Your side').textContent!, shape: shape(document.querySelector('.st-body')!) };
    });
    const lob = screens.filter((x) => x.text.startsWith('You’re the Lobbyist'));
    expect(lob).toHaveLength(1);
    expect(lob[0]!.text).toBe(lob[0]!.s === 's1' ? 'You’re the LobbyistArgue for NOYou answered YESDon’t get caught' : 'You’re the LobbyistArgue for YESYou answered NODon’t get caught');
    expect(new Set(screens.map((x) => x.shape)).size).toBe(1);
    const lobSeat = lob[0]!.s;
    const lobName = names[seats.indexOf(lobSeat)]!;

    expect(screen.queryByRole('button', { name: 'Start the vote' })).toBeNull();
    ui('s1');
    tap('Start the vote');
    for (const s of seats) {
      ui(s);
      expect(screen.queryByText(/was the Lobbyist/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Pick You' })).toBeNull();
      const pick = s === lobSeat ? names[seats.findIndex((x) => x !== lobSeat)]! : lobName;
      tap(`Pick ${pick}`);
      tap(`Vote for ${pick}`);
    }
    ui(lobSeat);
    expect(screen.getByText('You were the Lobbyist')).toBeTruthy();
    ui(seats.find((s) => s !== lobSeat)!);
    expect(screen.getByText(`${lobName} was the Lobbyist`)).toBeTruthy();
    expect(screen.getByText('Caught')).toBeTruthy();
    expect(document.querySelectorAll('.lob-rows li')).toHaveLength(3);
    ui('s1');
    tap('Finish');
    const snap = ui('s1');
    cleanup();
    render(<LobbyistStandings snap={snap} viewer={lobSeat} />);
    expect([...document.querySelectorAll('.fb-standings li')].map((li) => li.textContent!.slice(-1))).toEqual(['1', '1', '0']);
  });
});

describe('Golf screen', () => {
  const sixUp = (seat: string) => screen.getByRole('region', { name: seat });
  const taps = () => screen.queryAllByRole('button', { name: /card \d|Stock|Discard pile/ }).map((b) => b.getAttribute('aria-label')!);

  it('says what to do and only what can be tapped is a button: two flips, take a card, place it', () => {
    const { ui } = game(golf, ['Ravi', 'Asha', 'Meera'], Golf);
    ui('s1');
    expect(screen.getByText('Tap any 2 of your cards to turn them up.')).toBeTruthy();
    expect(taps()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Your card ${n}: face down`));
    fireEvent.click(screen.getByRole('button', { name: 'Your card 1: face down' }));
    ui('s1');
    expect(screen.getByText('Tap 1 more card to turn it up.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Your card 5: face down' }));
    ui('s1');
    expect(screen.getByText('Waiting for Asha, Meera to turn up 2 cards…')).toBeTruthy();
    expect(taps()).toEqual([]);
    for (const s of ['s2', 's3']) for (const n of [1, 2]) (ui(s), fireEvent.click(screen.getByRole('button', { name: `Your card ${n}: face down` })));

    const snap = ui('s1');
    expect(screen.getByText('Your turn: take a card from the stock or the discard pile.')).toBeTruthy();
    expect(taps()).toHaveLength(2);
    expect(sixUp('Your cards').querySelector('strong')!.textContent).toBe(String(golfScore(snap.rules!.golf!.grids.s1!)));
    fireEvent.click(screen.getByRole('button', { name: /^Stock/ }));
    ui('s2');
    expect(screen.getByText(/^Ravi took .+ and is choosing where it goes…$/)).toBeTruthy();
    expect(taps()).toEqual([]);
    const card = ui('s1').rules!.golf!.drawn!.card;
    expect(taps()).toHaveLength(6); // the taken card can't go back
    fireEvent.click(screen.getByRole('button', { name: 'Your card 3: face down' }));
    const g = ui('s2').rules!.golf!;
    expect([g.grids.s1![2], g.turn]).toEqual([card, 's2']);
  });

  it('standings: lowest total first, with the cards', () => {
    const { ui } = game(golf, ['Ravi', 'Asha'], Golf);
    const snap = ui('s1');
    const up = (codes: string) => codes.split(' ').map((c) => `${c}#0`);
    const over = { ...snap, rules: { ...snap.rules!, golf: { ...snap.rules!.golf!, step: 'over' as const, grids: { s1: up('9S 8S 7S 6S 5S 4S'), s2: up('KS 2H AD KD 3C 4C') } } } };
    cleanup();
    render(<GolfStandings snap={over as typeof snap} viewer="s1" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Asha: K♠ 2♥ A♦ K♦ 3♣ 4♣ 6', 'You: 9♠ 8♠ 7♠ 6♠ 5♠ 4♠ 39']);
  });
});

describe('board games', () => {
  const button = (name: string | RegExp) => screen.getByRole('button', { name });
  const press = (name: string | RegExp) => fireEvent.click(button(name));

  it('Goose: only the turn player can throw; the throw moves their goose and names the next player', () => {
    const { ui } = game(gooseDef, ['Ravi', 'Asha'], Goose);
    ui('s2');
    expect(screen.getByText('Waiting for Ravi to throw…')).toBeTruthy();
    expect((button('Ravi throws next') as HTMLButtonElement).disabled).toBe(true);
    ui('s1');
    expect(screen.getByRole('img', { name: 'You, not on the board yet' })).toBeTruthy();
    press('Throw the dice');
    const at = ui('s1').rules!.goose!.pos.s1!;
    expect(at).toBeGreaterThan(2);
    expect(screen.getByRole('img', { name: `You, on ${at}` })).toBeTruthy();
    expect(screen.getByText('Waiting for Asha to throw…')).toBeTruthy();
  });

  it('Bagh Chal: goats tap an empty point; tigers tap a tiger, then a marked point; other taps say why not', () => {
    const { ui } = game(baghChalDef(), ['Ravi', 'Asha'], BaghChal);
    ui('s2');
    expect(screen.getByText('Waiting for Ravi to move in a goat…')).toBeTruthy();
    ui('s1');
    expect(screen.getByText('Tap an empty point for goat 1 of 20.')).toBeTruthy();
    press('Row 1, point 1: tiger');
    expect(screen.getByText('That is a tiger. You play the goats.')).toBeTruthy();
    press('Row 1, point 2: empty, move here');
    ui('s2');
    press('Row 3, point 3: empty');
    expect(screen.getByText('Tap one of your tigers first.')).toBeTruthy();
    press('Row 1, point 1: tiger');
    press('Row 3, point 3: empty');
    expect(screen.getByText('Too far: one step along a line, or a jump over one goat.')).toBeTruthy();
    press('Row 1, point 3: empty, eat a goat');
    const b = ui('s1').rules!.bagh!;
    expect(b).toMatchObject({ eaten: 1, last: { from: 0, to: 2, ate: 1 }, turn: 's1' });
    press('Row 2, point 2: empty, move here');
    ui('s2');
    ui('s1');
    press('Row 2, point 2: goat');
    expect(screen.getByText('Waiting for Asha to move a tiger…')).toBeTruthy();
  });

  it('Reversi: marked squares only for the turn player; a wrong square says why; a catch turns the disc', () => {
    const { ui } = game(reversiDef(), ['Ravi', 'Asha'], Reversi);
    ui('s2');
    expect(screen.getByText('Waiting for Ravi…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /you can play here/ })).toBeNull();
    ui('s1');
    expect(screen.getAllByRole('button', { name: /you can play here/ })).toHaveLength(4);
    press('Row 1, column 1: empty');
    expect(screen.getByText('A disc there would catch nothing. Tap a marked square.')).toBeTruthy();
    press('Row 3, column 4: you can play here');
    ui('s2');
    expect(button('Row 3, column 4: black, the latest disc')).toBeTruthy();
    expect(button('Row 4, column 4: black')).toBeTruthy();
    expect(screen.getByText('Your turn: tap a marked square to catch black discs.')).toBeTruthy();
  });

  it('The Mansion of Happiness: the turn player throws, the board says what a square does, the winner is named', () => {
    const { ui } = game(mansionDef, ['Ravi', 'Asha'], Mansion);
    ui('s2');
    expect(screen.getByText('Waiting for Ravi to throw…')).toBeTruthy();
    expect((button('Ravi throws next') as HTMLButtonElement).disabled).toBe(true);
    press('34, Cheat: what it does');
    expect(screen.getByRole('dialog').textContent).toContain('locked in the House of Correction, 30: miss 1 turn');
    press('Got it');
    let snap = ui('s1');
    press('Throw the die');
    snap = ui('s1');
    const thrown = snap.rules!.mansion!;
    expect(screen.getByText(`You threw ${thrown.last!.dice[0]} and are on ${thrown.pos.s1}.`)).toBeTruthy();
    expect(screen.getByText('Waiting for Asha to throw…')).toBeTruthy();
    expect(screen.getByRole('img', { name: `You, on ${thrown.pos.s1}` })).toBeTruthy();
    cleanup();
    render(<MansionStandings snap={{ ...snap, rules: { ...snap.rules!, mansion: { ...thrown, step: 'over', pos: { s1: 40, s2: 67 } } } }} viewer="s1" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Asha 67', 'You 40']);
  });

  it('Latrunculi: place one, let the app place the rest, then tap a soldier and a marked square', () => {
    const { ui } = game(latrunculiDef(), ['Ravi', 'Asha'], Latrunculi);
    ui('s2');
    expect(screen.getByText('Waiting for Ravi to place a soldier…')).toBeTruthy();
    expect((button('Row 1, column 1: empty') as HTMLButtonElement).disabled).toBe(true);
    ui('s1');
    press('Row 1, column 1: empty');
    ui('s2');
    press("Row 1, column 1: Ravi’s soldier");
    expect(screen.getByText('That square is taken. Tap an empty one.')).toBeTruthy();
    press('Place the rest for me');
    ui('s1');
    press('Place the rest for me');
    ui('s1');
    expect(screen.queryByRole('button', { name: 'Place the rest for me' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /: your soldier$/ })).toHaveLength(20);
    const man = screen.getAllByRole('button', { name: /: your soldier$/ }).find((b) => b.classList.contains('can'))!;
    fireEvent.click(man);
    expect(screen.getByText('Tap a marked square to move him there.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /he can go here$/ })[0]!);
    ui('s1');
    expect(screen.getByText('Waiting for Asha to move…')).toBeTruthy();
  });

  it('Kriegsspiel: tap a unit, tap a square, send; the other side only hears that orders are in; the battle is shown at the end', () => {
    const { ui } = game(kriegsspielDef, ['Ravi', 'Asha'], Kriegsspiel);
    ui('s1');
    expect(screen.getByText('Tap one of your units to give it an order.')).toBeTruthy();
    press(/^A11,.*your /);
    fireEvent.click(document.querySelector('button.kg-square.go')!);
    ui('s1');
    press(/^Send orders \(1 of 3\)/);
    ui('s1');
    expect(screen.getByText('Orders sent. Waiting for Asha…')).toBeTruthy();
    ui('s2');
    expect(document.querySelectorAll('.kg-piece')).toHaveLength(9);
    expect(screen.getByLabelText('orders sent')).toBeTruthy();
    press('Send no new orders');
    let snap = ui('s1');
    expect(screen.getByText('The umpire’s report')).toBeTruthy();
    for (let i = 0; i < 11; i++) for (const s of ['s1', 's2']) (ui(s), press('Send no new orders'));
    snap = ui('s1');
    cleanup();
    render(<KriegResult snap={snap} viewer="s1" />);
    expect(document.querySelectorAll('.kg-piece')).toHaveLength(18);
    press('Next');
    expect(screen.getByText(/^After turn 1 of 12/)).toBeTruthy();
  });

  it('Four in a Row: only the turn player can drop; a line wins the game', () => {
    const { ui } = game(fourDef(1), ['Ravi', 'Asha'], FourInARow);
    ui('s2');
    expect(screen.getByText('Waiting for Ravi…')).toBeTruthy();
    expect((button('Column 1: empty') as HTMLButtonElement).disabled).toBe(true);
    for (const [s, col] of [['s1', 1], ['s2', 2], ['s1', 1], ['s2', 2], ['s1', 1], ['s2', 2], ['s1', 1]] as const) (ui(s), press(new RegExp(`^Column ${col}:`)));
    const snap = ui('s1');
    expect(screen.getByText('You got four in a row and won the game!')).toBeTruthy();
    expect(button(/^Column 1: You, You, You, You from the bottom$/)).toBeTruthy();
    cleanup();
    render(<FourStandings snap={snap} viewer="s2" />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Ravi 1', 'You 0']);
  });

  it('Sea Battle: starts from a legal fleet, aims before it fires, and never shows the other fleet', () => {
    const { ui } = game(seaBattleDef(), ['Ravi', 'Asha'], SeaBattle);
    ui('s1');
    expect(document.querySelectorAll('.sb-cell.ship')).toHaveLength(17);
    press('Ready');
    ui('s1');
    expect(screen.getByText('Your ships are set. Waiting for Asha to place theirs…')).toBeTruthy();
    const snap = (ui('s2'), press('Ready'), ui('s1'));
    expect(Object.keys(snap.rules!.fleets!)).toEqual(['s1']);
    expect(screen.getByRole('group', { name: 'Asha’s sea' }).querySelectorAll('.ship')).toHaveLength(0);
    expect((button('Pick a square') as HTMLButtonElement).disabled).toBe(true);
    press('B7');
    press('Fire at B7');
    const { last } = ui('s2').rules!.battle!;
    expect(screen.getByText(last!.hits ? 'Ravi fired at B7: hit. They fire again.' : 'Ravi fired at B7: miss.')).toBeTruthy();
    expect(screen.getByText(last!.hits ? 'Ravi is taking aim…' : 'Your turn: pick a square on Ravi’s sea.')).toBeTruthy();
    cleanup();
    expect(render(<SeaBattleResult snap={snap} viewer="s1" />).container.textContent).toBe(''); // only once it's over
  });

  it('Who Is It?: the other player answers listed and typed questions, only you turn faces down, naming asks first', () => {
    const { ui } = game(whoIsItDef(), ['Ravi', 'Asha'], WhoIsIt);
    ui('s1');
    press('Do they wear glasses?');
    ui('s1');
    expect(screen.getByText('Waiting for Asha to answer…')).toBeTruthy();
    ui('s2');
    expect(screen.getByText('Do they wear glasses?')).toBeTruthy();
    press('Yes');
    ui('s1');
    expect(screen.getByText(/^You: Do they wear glasses\?/)).toBeTruthy();
    expect(document.querySelectorAll('.who-card.down')).toHaveLength(0);
    press('Asha');
    ui('s1');
    expect(document.querySelectorAll('.who-card.down')).toHaveLength(1);
    ui('s2');
    fireEvent.change(screen.getByLabelText('Your own yes/no question'), { target: { value: 'Would they sing karaoke?' } });
    press('Ask');
    ui('s1');
    expect(screen.getByText('Would they sing karaoke?')).toBeTruthy();
    press('No');
    const face = ui('s2').rules!.boards!.s2!.face;
    ui('s1');
    press('I know! Name them');
    const name = document.querySelectorAll('.who-card span')[face]!.textContent!;
    press(new RegExp(`^${name}`));
    press(`Yes, it’s ${name}`);
    ui('s2');
    expect(screen.getByText(`Ravi said ${name}: right! Ravi wins the game.`)).toBeTruthy();
  });

  it('Land Grab: tap a card, choose, end the turn; nobody else’s hand is on your phone', () => {
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as never; // as the newest browsers do
    const { ui } = game(landGrab, ['Ravi', 'Asha', 'Meera'], LandGrab);
    const snap = ui('s2');
    expect(Object.keys(snap.rules!.hands!)).toEqual(['s2']);
    expect(screen.getByText('Ravi’s turn, 3 plays left')).toBeTruthy();
    for (const b of screen.getByRole('list', { name: 'Your hand' }).querySelectorAll('button')) expect(b.disabled).toBe(true);
    ui('s1');
    const hand = [...screen.getByRole('list', { name: 'Your hand' }).querySelectorAll('button')];
    expect(hand).toHaveLength(7);
    const bankable = hand.find((b) => !/street|Counts as|worth \d\. (Old|Harbour|Garden|Market|Theatre|Sunside|Parkside|Skyline|Tram|City)/.test(b.querySelector('.land-card')!.getAttribute('aria-label')!))!;
    fireEvent.click(bankable);
    press(/^Bank it/);
    expect(ui('s1').rules!.land!.tables.s1!.bank).toHaveLength(1);
    expect(screen.getByText('Tap a card, 2 plays left')).toBeTruthy();
    const mat = (who: string) => screen.getByLabelText(`${who}’s table`);
    const [banked] = ui('s2').rules!.land!.tables.s1!.bank;
    expect(mat('Ravi').querySelector('.lg-bank .land-card')!.getAttribute('aria-label')).toContain(landFace(banked!).name); // open to everyone
    ui('s1');
    const street = [...screen.getByRole('list', { name: 'Your hand' }).querySelectorAll('button')].find((b) => /worth \d\. (Old|Harbour|Garden|Market|Theatre|Sunside|Parkside|Skyline|Tram|City)/.test(b.querySelector('.land-card')!.getAttribute('aria-label')!));
    if (street) {
      const face = street.querySelector('.land-card')!.getAttribute('aria-label')!;
      fireEvent.click(street);
      press('Put it down');
      ui('s2');
      expect(mat('Ravi').querySelector('.lg-set .land-card')!.getAttribute('aria-label')).toBe(face);
      ui('s1');
    }
    const had = ui('s1').rules!.land!.tables.s1!.bank.length;
    // Dragged: let go over the bank, the card is banked; the click after it is not a tap.
    const money = [...screen.getByRole('list', { name: 'Your hand' }).querySelectorAll('button')].find((b) => ['money', 'action', 'rent'].includes(landFace(b.closest('li')!.dataset.card!).kind));
    if (money) {
      const bank = screen.getByLabelText('Your table').querySelector('.lg-bank')!;
      document.elementFromPoint = () => bank;
      fireEvent.pointerDown(money, { button: 0, isPrimary: true, pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 300 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 10, clientY: 100 });
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 10, clientY: 100 });
      fireEvent.click(money, { detail: 1 });
      expect(ui('s1').rules!.land!.tables.s1!.bank).toHaveLength(had + 1);
      delete (document as Partial<Document>).elementFromPoint;
    }
    press(/^End turn/);
    expect(ui('s1').rules!.land!.turn).toBe('s2');
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });
});

it('German Whist: the strip shows trump and the cards left, then the score; standings count the last 13 tricks', () => {
  const { ui } = game(germanWhist, ['Ravi', 'Asha'], () => null);
  const snap = ui('s1');
  render(<WhistStrip snap={snap} viewer="s1" w={snap.rules!.whist!} />);
  expect(screen.getByRole('status').textContent).toMatch(/^Trump [♠♥♦♣]Cards to win: 26 leftTricks don’t count yet$/);
  cleanup();
  const whist = { stage: 'final' as const, won: { s1: 6, s2: 7 } };
  render(<WhistStrip snap={snap} viewer="s1" w={whist} />);
  expect(screen.getByRole('status').textContent).toContain('Tricks: You 6 · Asha 7');
  cleanup();
  render(<WhistStandings snap={{ ...snap, rules: { ...snap.rules!, whist } }} viewer="s1" />);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Asha 7 tricks', 'You 6 tricks']);
});
