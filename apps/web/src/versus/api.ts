import type { VersusCreate, VersusSummary, VersusView } from '@cardtable/schema';
import { SERVER_URL } from '../net/ws';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${SERVER_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new Error('Could not reach the server. Check your connection and try again.');
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `server error ${res.status}`);
  return json;
}

export const createChallenge = (input: VersusCreate) => post<{ code: string }>('/challenges', input);
export const viewChallenge = (code: string, player: string) => post<VersusView>(`/challenges/${code}`, { player });
export const submitResult = (code: string, player: string, name: string, result: VersusSummary) => post<VersusView>(`/challenges/${code}/result`, { player, name, result });
