import type { Sql, TransactionSql } from 'postgres';
import { type Fail, isFail } from './content';

// Small pieces the partner cafe modules share.

export const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
export const reply = (r: object, status = 200) => (isFail(r) ? Response.json({ error: r.error }, { status: r.status }) : Response.json(r, { status }));
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const bodyOf = async (req: Request): Promise<unknown> => {
  try {
    // Postgres text can't hold a NUL.
    return JSON.parse(await req.text(), (_, v: unknown) => (typeof v === 'string' ? v.replaceAll('\0', '') : v));
  } catch {
    return null;
  }
};
/** What is wrong with a body, naming the field. */
export const problem = (e: { issues: { path: PropertyKey[]; message: string }[] }): Fail => {
  const i = e.issues[0]!;
  return fail(400, i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message);
};

/** 128 random bits as 22 characters: a table's QR token, an invite. */
export const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** SHA-256 hex: what the database keeps of a secret token. */
export const hashOf = async (token: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Runs `work` in a transaction, one at a time for each cafe: for rules about all of a cafe's rows, like "at least one admin". */
export const locked = <T>(sql: Sql, cafeId: string, work: (tx: TransactionSql) => Promise<T>): Promise<T> =>
  sql.begin(async (tx) => {
    await tx`SELECT 1 FROM cafes WHERE id = ${cafeId}::uuid FOR NO KEY UPDATE`;
    return work(tx);
  }) as Promise<T>;

/** The result, or null when it would make a second of something there can be only one of. */
export const orClash = <T>(work: Promise<T>): Promise<T | null> =>
  work.catch((e: { code?: string }) => {
    if (e.code === '23505') return null; // unique_violation
    throw e;
  });
