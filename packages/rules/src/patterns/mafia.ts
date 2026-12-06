import { type Event, type MafiaRole, type RulesIntent, type RulesView, type SeatId, parseTextCard } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { type PartyPattern, NO_CLOCK, type Allowed, type Pattern } from './contract';

// ---- mafia: secret roles → night (mafia kill, police suspect, doctors save) → day (everyone votes one out) → … until a side wins ----

/** The mafia pattern's one zone: its shuffle is the random role deal. */
const M = { deck: 'deck' };

type Mafia = NonNullable<RulesState['mafia']>;

const ROLE_ORDER: MafiaRole[] = ['mafia', 'police', 'doctor', 'civilian'];

function mafiaAllowed(rs: RulesState, seat: SeatId): Allowed[] {
  const m = rs.mafia!;
  if (m.step === 'over' || !m.alive.includes(seat)) return [];
  if (m.step === 'night' && (m.roles[seat] ?? 'civilian') === 'civilian') return [];
  return [{ type: 'target' }];
}

/** Role counts for `n` players: at least 1 mafia, fewer mafia than everyone else, the rest civilians. */
export function mafiaCounts(n: number, want: { mafia: number; police: number; doctor: number }): Mafia['counts'] {
  const mafia = Math.max(1, Math.min(want.mafia, Math.floor((n - 1) / 2)));
  const police = Math.max(0, Math.min(want.police, n - mafia));
  const doctor = Math.max(0, Math.min(want.doctor, n - mafia - police));
  return { mafia, police, doctor, civilian: n - mafia - police - doctor };
}

function startMafia(run: Run, p: Extract<Pattern, { pattern: 'mafia' }>) {
  const order = turnOrder(run.state);
  const counts = mafiaCounts(order.length, p);
  if (counts.mafia !== p.mafia || counts.police !== p.police || counts.doctor !== p.doctor)
    run.log.push(`roles adjusted for ${order.length} players: ${counts.mafia} mafia, ${counts.police} police, ${counts.doctor} doctor`);
  run.rs.phase = 'play';
  run.rs.mafia = {
    step: 'night', night: 1, counts, roles: {}, alive: order, picks: {}, votes: {}, revote: [], checks: {},
    lastNight: null, lastVote: null, dead: [], winner: null,
  };
  emit(run, { type: 'shuffle', zone: { zone: M.deck } }); // mafiaEvent deals the roles from it
}

/** Seats with the most votes. */
function topVoted(votes: Record<SeatId, SeatId>): SeatId[] {
  const n: Record<SeatId, number> = {};
  for (const t of Object.values(votes)) n[t] = (n[t] ?? 0) + 1;
  const max = Math.max(0, ...Object.values(n));
  return Object.keys(n).filter((s) => n[s] === max);
}

function mafiaOut(m: Mafia, seat: SeatId, how: Mafia['dead'][number]['how']) {
  m.alive = m.alive.filter((s) => s !== seat);
  m.dead.push({ seat, role: m.roles[seat] ?? 'civilian', how });
  for (const k of [m.picks, m.votes]) for (const [s, t] of Object.entries(k)) if (s === seat || t === seat) delete k[s];
}

/** No mafia left: the town wins. One or no one left besides the mafia: the mafia win. */
function mafiaWon(run: Run): boolean {
  const m = run.rs.mafia!;
  const mafia = m.alive.filter((s) => m.roles[s] === 'mafia').length;
  const winner = mafia === 0 ? 'town' : m.alive.length - mafia <= 1 ? 'mafia' : null;
  if (!winner) return false;
  Object.assign(m, { step: 'over', winner, picks: {}, votes: {} });
  run.rs.phase = 'over';
  run.rs.winners = run.rs.gameWinners = Object.keys(m.roles).filter((s) => (m.roles[s] === 'mafia') === (winner === 'mafia'));
  run.log.push(winner === 'town' ? 'every mafia member is out: the town wins' : 'the mafia have taken over: the mafia win');
  emit(run, { type: 'end' });
  return true;
}

/**
 * Every night role has picked. Each team (mafia, police, doctors) must land on one player: most picks, and a tied top
 * sends that team to pick again. Then the mafia's choice dies unless it is the doctors' choice; the police learn theirs.
 */
function mafiaNight(run: Run) {
  const m = run.rs.mafia!;
  if (m.step !== 'night' || !Object.keys(m.roles).length) return;
  const acting = m.alive.filter((s) => m.roles[s] !== 'civilian');
  if (!acting.every((s) => m.picks[s])) return;
  const by = (role: MafiaRole) => acting.filter((s) => m.roles[s] === role);
  const choice: Partial<Record<MafiaRole, SeatId>> = {};
  m.revote = [];
  for (const role of ['mafia', 'police', 'doctor'] as const) {
    const team = by(role);
    if (!team.length) continue;
    const top = topVoted(Object.fromEntries(team.map((s) => [s, m.picks[s]!])));
    if (top.length === 1) choice[role] = top[0];
    else {
      m.revote.push(role);
      for (const s of team) delete m.picks[s];
    }
  }
  if (m.revote.length) return;
  const attacked = choice.mafia ?? null;
  const saved = !!attacked && choice.doctor === attacked;
  const suspect = choice.police;
  if (suspect) for (const s of by('police')) (m.checks[s] ??= []).push({ seat: suspect, mafia: m.roles[suspect] === 'mafia' });
  m.lastNight = { attacked, saved, policeRight: suspect ? m.roles[suspect] === 'mafia' : null };
  Object.assign(m, { picks: {}, lastVote: null });
  if (attacked && !saved) mafiaOut(m, attacked, 'killed');
  if (mafiaWon(run)) return;
  m.step = 'day';
}

/** Everyone still in has voted: the most votes goes out, then night falls. A tied top: everyone votes again. */
function mafiaDay(run: Run) {
  const m = run.rs.mafia!;
  if (m.step !== 'day' || !m.alive.every((s) => m.votes[s])) return;
  const top = topVoted(m.votes);
  const out = top.length === 1 ? top[0]! : null;
  m.lastVote = { out, votes: m.votes };
  m.votes = {};
  if (!out) return;
  mafiaOut(m, out, 'voted');
  if (mafiaWon(run)) return;
  Object.assign(m, { step: 'night', night: m.night + 1, lastNight: null });
  run.rs.round = m.night;
}

function mafiaIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const m = run.rs.mafia!;
  if (ri.type !== 'target') return `you can't ${ri.type} in this game`;
  if (!m.alive.includes(ri.seat)) return 'pick a player who is still in';
  if (m.step === 'day') {
    if (ri.seat === seat) return "you can't vote for yourself";
    m.votes[seat] = ri.seat;
    mafiaDay(run);
    return null;
  }
  const role = m.roles[seat];
  if (role === 'mafia' && m.roles[ri.seat] === 'mafia') return 'pick someone who is not mafia';
  if (role === 'police' && ri.seat === seat) return 'suspect someone else';
  m.picks[seat] = ri.seat;
  mafiaNight(run);
  return null;
}

function mafiaEvent(run: Run, e: Event) {
  const m = run.rs.mafia!;
  if (e.kind === 'shuffled' && e.zone.zone === M.deck && !Object.keys(m.roles).length) {
    // The crypto shuffle's order of answer cards A0…A(n-1) is a uniformly random seating of the roles.
    const order = turnOrder(run.state);
    const perm = e.cards.map((c) => parseTextCard(c.id)).filter((t) => t?.kind === 'A' && t.n < order.length).map((t) => t!.n);
    const roles = ROLE_ORDER.flatMap((r) => Array<MafiaRole>(m.counts[r]).fill(r));
    perm.forEach((seatAt, i) => (m.roles[order[seatAt]!] = roles[i] ?? 'civilian'));
  }
  if (e.kind === 'seatRemoved' && m.step !== 'over' && m.alive.includes(e.seat)) {
    mafiaOut(m, e.seat, 'left');
    if (mafiaWon(run)) return;
    mafiaNight(run);
    mafiaDay(run);
  }
}

/** Public part, plus each seat's own secret (the engine sends every phone only its own). */
function mafiaView({ roles, picks, votes, revote, checks, ...m }: Mafia): Pick<RulesView, 'mafia' | 'secret'> {
  const secret: NonNullable<RulesView['secret']> = {};
  for (const [s, role] of Object.entries(roles)) {
    const team = role === 'civilian' ? [] : Object.keys(roles).filter((x) => x !== s && roles[x] === role);
    const mine = m.step === 'night' ? Object.fromEntries([s, ...team].filter((x) => picks[x]).map((x) => [x, picks[x]!])) : votes[s] ? { [s]: votes[s] } : {};
    secret[s] = { role, team, picks: mine, checks: checks[s] ?? [], revote: revote.includes(role) };
  }
  return {
    mafia: { ...m, voted: m.step === 'day' ? Object.keys(votes) : [], roles: m.step === 'over' ? roles : null },
    secret,
  };
}

export const mafia: PartyPattern<'mafia'> = {
  name: 'mafia',
  zones: [M.deck],
  owns: (rs) => !!rs.mafia,
  moveHint: 'use the buttons',
  start: startMafia,
  allowed: (_state, rs, seat) => mafiaAllowed(rs, seat),
  event: mafiaEvent,
  intent: mafiaIntent,
  view: (rs) => mafiaView(rs.mafia!),
  deadline: () => NO_CLOCK,
  timeout: () => {},
};
