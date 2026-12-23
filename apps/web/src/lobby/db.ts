import Dexie, { type EntityTable } from 'dexie';

/** This phone's seat in one room. `token` is absent while a join request waits for the GM. */
export interface SeatRecord {
  code: string;
  name: string;
  token?: string;
  /** Template id of the game, when this phone knows it (the GM's), for the lobby's how-to-play. */
  game?: string;
}

// shortcut: lastSeq/snapshot are not persisted (phones keep nothing that matters, PRD): a cold load asks for a full snapshot (hello lastSeq 0) and in-memory reconnects resume from the transport's lastSeq; persist both together if cold-load bandwidth matters.
export const db = new Dexie('cardtable') as Dexie & { seats: EntityTable<SeatRecord, 'code'> };
db.version(1).stores({ seats: 'code' });

/** Shown when the browser won't keep the seat (private mode, full or damaged storage): a room can't work without it. */
export const NO_STORAGE = 'This browser is not letting Card Table save your seat. Turn off private browsing or free some space, then try again.';

export const getSeat = (code: string) => db.seats.get(code);
export const saveSeat = (rec: SeatRecord) => db.seats.put(rec);
export const forgetSeat = (code: string) => db.seats.delete(code);
