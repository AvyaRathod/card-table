import { SERVER_URL } from '../net/ws';

/** The site's other addresses. They show the same pages, so each sends people on to the real one. */
const OTHERS = ['www.unseriousgames.app', 'cardtable.playcardtable.workers.dev'];

/** What the script does: where to go instead, or null. A room stays where it is: the phone's seat is remembered under the address it joined at. */
export function movedTo(at: Pick<Location, 'hostname' | 'pathname' | 'search' | 'hash'>, others: readonly string[], home: string): string | null {
  return others.includes(at.hostname) && !home.endsWith('//' + at.hostname) && !/^\/(room|night)(\/|$)/.test(at.pathname) ? home + at.pathname + at.search + at.hash : null;
}

/** First thing on every page. Keeps the part after #: a table's QR code carries its key there. */
export function Moved() {
  return <script dangerouslySetInnerHTML={{ __html: `{let to=(${movedTo.toString()})(location,${JSON.stringify(OTHERS)},${JSON.stringify(SERVER_URL)});if(to)location.replace(to)}` }} />;
}
