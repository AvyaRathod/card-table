// SDP <-> compact QR payload. Payload = base64url(deflate-raw("<O|A><peerId>\n<stripped sdp>")).

// Lines a data-channel-only offer/answer actually needs; everything else is dropped.
const KEEP = /^(v=|o=|s=|t=|m=|c=|a=(group|ice-ufrag|ice-pwd|fingerprint|setup|mid|sctp-port|candidate):?)/;

export function stripSdp(sdp) {
  return (
    sdp
      .split(/\r?\n/)
      .filter((l) => KEEP.test(l))
      // TCP "active" candidates on port 9 can never be connected to; pure QR bloat.
      .filter((l) => !/^a=candidate:\S+ \d+ tcp \d+ \S+ 9 typ/i.test(l))
      // Chrome/Safari append generation/ufrag/network-id/network-cost; optional per RFC 8839.
      .map((l) => (l.startsWith('a=candidate') ? l.replace(/ (generation|ufrag|network-id|network-cost) .*$/, '') : l))
      .join('\r\n') + '\r\n'
  );
}

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

const toB64url = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** kind: 'O' (offer) or 'A' (answer); id: host-assigned peer number. */
export async function encode(kind, id, sdp) {
  const raw = new TextEncoder().encode(`${kind}${id}\n${stripSdp(sdp)}`);
  return toB64url(await pipe(raw, new CompressionStream('deflate-raw')));
}

export async function decode(payload) {
  let text;
  try {
    text = new TextDecoder().decode(await pipe(fromB64url(payload.trim()), new DecompressionStream('deflate-raw')));
  } catch {
    throw new Error('Not a valid connection code');
  }
  const m = /^([OA])(\d+)\n(v=0[\s\S]*)$/.exec(text);
  if (!m) throw new Error('Not a valid connection code');
  return { kind: m[1], id: Number(m[2]), sdp: m[3] };
}

/** Candidate lines -> {type, address, protocol, mdns} for the diagnostics log. */
export function candidatesIn(sdp) {
  return sdp
    .split(/\r?\n/)
    .filter((l) => l.startsWith('a=candidate'))
    .map((l) => describeCandidate(l.slice(2)));
}

export function describeCandidate(c) {
  const p = c.split(' ');
  const address = p[4];
  return { protocol: p[2].toLowerCase(), address, port: p[5], type: p[7], mdns: address.endsWith('.local') };
}
