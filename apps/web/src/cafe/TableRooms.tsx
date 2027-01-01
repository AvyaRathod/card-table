'use client';
import { goToRoom, useTable } from './seat';
import { useAsk } from './TableBar';

/**
 * The rooms at this phone's table: which one it is in, the others to join, and a new one for part of the group. All of
 * them count towards the table's one game night. `inRoom`: shown inside the room, which says itself where you are.
 */
export function TableRooms({ inRoom = false }: { inRoom?: boolean }) {
  const { table } = useTable();
  const { busy, error, ask } = useAsk();
  if (!table?.rooms.length) return null;
  const mine = table.rooms.find((r) => r.code === table.roomCode);
  const others = table.rooms.filter((r) => r !== mine);
  const canSplit = !mine || mine.people.length > 1;
  if (inRoom && !others.length && !canSplit) return null;
  const go = (to: string) => ask(() => goToRoom(false, to))();
  const leave = () => confirm(`Leave ${mine!.game}? The others play on without you, and you can’t come back until it ends.`) && go('none');
  const listed = others.length ? table.rooms : inRoom || !mine ? [] : [mine];
  return (
    <section className="table-rooms ph-no-capture" aria-label="Rooms at your table">
      {others.length > 0 && <h2>Rooms at your table</h2>}
      {listed.length > 0 && (
        <ul>
          {listed.map((r) => (
            <li key={r.code}>
              <span>
                <strong>{r === mine && !others.length ? `You’re in ${r.host}’s room` : `${r.host}’s room`}</strong>
                <small>
                  {r.people.join(', ')} · {r.game ? `playing ${r.game}` : 'in the lobby'}
                </small>
              </span>
              {r !== mine ? (
                r.game ? <em>Game on</em> : !mine?.game && <button type="button" className="btn" disabled={busy} aria-label={`Join ${r.host}’s room`} onClick={() => go(r.code)}>
                  Join
                </button>
              ) : (
                others.length > 0 && <em>You’re here</em>
              )}
            </li>
          ))}
        </ul>
      )}
      {mine?.game ? (
        <>
          <button type="button" className="btn" disabled={busy} onClick={leave}>
            Leave game
          </button>
          <small>You can go to another room once this game has ended, or if you leave it.</small>
        </>
      ) : (
        others.some((r) => r.game) && <small>You can join a room once its game has ended.</small>
      )}
      {canSplit && !mine?.game && (
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => go('new')}>
            Start another room
          </button>
          <small>For when some of you want a different game. Wins still count for the whole table.</small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
