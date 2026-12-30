import { z } from 'zod';
import { PhoneAuth } from './floor';

// A partner cafe's loyalty programme, on the phones at its tables. Each call is POST /tables/api/loyalty/<name>, as the phone:
//   code   {number}      → {testCode?}: sends a 6-digit code. 429 {error, waitSeconds}
//   verify {code, name?} → {ok} | {needName: true}: the number is new here and no name came along; the code still counts
//   share  {how}         → {ok}: for the whole table, by any member at it
//   forget {}            → {ok}: out of the programme; the number, the name and the points are deleted
// Whether a number is a member already is only said to somebody who has shown that it is theirs.

/** `split`: evenly among the members at the table. `random`: all of it to one of them. */
export const LoyaltyShare = z.enum(['split', 'random']);
export type LoyaltyShare = z.infer<typeof LoyaltyShare>;
export const LoyaltyCode = PhoneAuth.extend({ number: z.string().trim().min(1).max(30) });
export const LoyaltyVerify = PhoneAuth.extend({ code: z.string().regex(/^\d{6}$/), name: z.string().trim().min(1).max(40).optional() });
export const LoyaltyShareBy = PhoneAuth.extend({ how: LoyaltyShare });

/** What a phone at the table sees; null = this cafe has no programme. `me`: signed in on this phone, with the points from before this stay. */
export type LoyaltyView = { me: { name: string; points: number } | null; members: number; share: LoyaltyShare; spend: number; currency: string };
/** Told with a paid bill to a phone that is signed in. `mine` null = staff entered no amount. `drawn`: who got all of it; how much that
 *  was is left out, as it gives away the bill at a cafe that keeps amounts off phones. */
export type LoyaltyGain = { mine: number | null; drawn: string | null };

/** The points of a bill, for each of `n` people: whole points, the odd ones to the first. */
export function sharePoints(amount: number | null, spend: number, n: number): number[] {
  const total = Math.floor((amount ?? 0) / spend);
  return Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));
}
