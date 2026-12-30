import { AGREEMENT, AgreementSign, IMAGE_MAX_BYTES } from '@cardtable/schema';
import { accessToken, isSignedIn, signOutLocal } from '../auth/auth';
import { userApi } from '../lobby/api';
import { SERVER_URL } from '../net/ws';

type Method = Parameters<typeof userApi>[0];
/** A signed-in call about one cafe. The routes are listed in packages/schema/src/cafe.ts. */
export const cafeApi = <T>(cafeId: string, method: Method, path: string, body?: unknown) => userApi<T>(method, `/partner/api/${cafeId}${path}`, body);

export const imageUrl = (id: string | null) => (id ? `${SERVER_URL}/cafes/api/images/${id}` : null);

/** The session ran out half way: signing in in another tab keeps what is typed here. */
export const SIGNED_OUT = 'You have been signed out, so nothing was saved.';
export const errorText = (e: unknown) => (!isSignedIn() ? SIGNED_OUT : e instanceof Error ? e.message : String(e));

/** An invite waits on the phone while its reader signs in: the link that confirms an email address comes back to /signin with nothing else. */
const INVITE = 'cardtable.invite';
export const pendingInvite = () => localStorage.getItem(INVITE);
export const keepInvite = (token: string) => localStorage.setItem(INVITE, token);
/** The agreement, signed before there was an account to sign it with: it waits beside the invite. */
const SIGNED = 'cardtable.agreed';
export const keepSigned = (s: AgreementSign) => localStorage.setItem(SIGNED, JSON.stringify(s));
export const pendingSigned = (): AgreementSign | null => {
  try {
    const s = AgreementSign.safeParse(JSON.parse(localStorage.getItem(SIGNED) ?? 'null'));
    return s.success && s.data.version === AGREEMENT.version ? s.data : null;
  } catch {
    return null;
  }
};
export const dropInvite = () => [INVITE, SIGNED].forEach((k) => localStorage.removeItem(k));

/** What a "join our Wi-Fi" QR holds, for a phone's own camera. An empty password is an open network. */
export function wifiQr({ name, password }: { name: string; password: string }) {
  const safe = (s: string) => s.replace(/[\\;,:"]/g, '\\$&');
  return password ? `WIFI:T:WPA;S:${safe(name)};P:${safe(password)};;` : `WIFI:T:nopass;S:${safe(name)};;`;
}

/** Coordinates as maps show them: `12.9716, 77.5946` or `12.9716° N, 77.5946° E`. Null when they are anything else. */
export function parsePlace(text: string): { lat: number; lng: number } | null {
  const m = /^\s*\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?\s*$/i.exec(text);
  if (!m) return null;
  const lat = Number(m[1]) * (/s/i.test(m[2] ?? '') ? -1 : 1);
  const lng = Number(m[3]) * (/w/i.test(m[4] ?? '') ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This browser could not read that picture. Try another one.'))), type, quality));

/** A chosen photo made small enough to send: at most `side` pixels, then lower quality, then smaller, until it is 300 KB. */
export async function shrinkImage(file: Blob, side: number): Promise<Blob> {
  const img = new Image();
  const src = URL.createObjectURL(file);
  try {
    img.src = src;
    await img.decode().catch(() => {
      throw new Error('That file is not a picture this browser can read. Try a JPEG or PNG.');
    });
    for (let fit = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)); ; fit *= 0.75) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * fit));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * fit));
      const g = canvas.getContext('2d')!;
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Asked for WebP, some iPhones answer with a PNG. One that fits is kept: a logo may be see-through.
      const first = await toBlob(canvas, 'image/webp', 0.85);
      if (first.size <= IMAGE_MAX_BYTES) return first;
      const type = first.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      if (type === 'image/jpeg') {
        // JPEG has no see-through: white behind it, not black.
        g.globalCompositeOperation = 'destination-over';
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, canvas.width, canvas.height);
      }
      for (const quality of [0.8, 0.65, 0.5]) {
        const b = await toBlob(canvas, type, quality);
        if (b.size <= IMAGE_MAX_BYTES) return b;
      }
    }
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Shrinks and sends a picture; answers its id. (userApi sends JSON, and this is the picture's own bytes.) */
export async function uploadImage(cafeId: string, kind: 'logo' | 'promo', file: Blob): Promise<string> {
  const body = await shrinkImage(file, kind === 'logo' ? 512 : 1280);
  const res = await fetch(`${SERVER_URL}/partner/api/${cafeId}/images?kind=${kind}`, { method: 'POST', headers: { 'Content-Type': body.type, Authorization: `Bearer ${(await accessToken()) ?? ''}` }, body }).catch(() => null);
  if (!res) throw new Error('Could not reach the server.');
  const r = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (res.status === 401) signOutLocal();
  if (!res.ok || !r.id) throw new Error(r.error ?? `server error ${res.status}`);
  return r.id;
}
