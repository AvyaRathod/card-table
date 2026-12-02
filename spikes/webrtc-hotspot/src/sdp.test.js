import { describe, expect, it } from 'vitest';
import { candidatesIn, decode, encode, stripSdp } from './sdp.js';

// Shape of a real Chrome data-channel offer on a phone hotspot: IPv4 + IPv6 mDNS host candidates
// plus the useless TCP active ones.
const CHROME_OFFER = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:3442447574 1 udp 2122260223 884abab7-ad64-45be-b243-09e56035a195.local 51043 typ host generation 0 network-id 1 network-cost 10',
  'a=candidate:1925237284 1 udp 2122197247 5c86ecfb-faeb-4cb8-8086-c2abd8d3cbe3.local 51044 typ host generation 0 network-id 2 network-cost 10',
  'a=candidate:2278213830 1 tcp 1518280447 884abab7-ad64-45be-b243-09e56035a195.local 9 typ host tcptype active generation 0 network-id 1 network-cost 10',
  'a=candidate:3659542932 1 tcp 1518217471 5c86ecfb-faeb-4cb8-8086-c2abd8d3cbe3.local 9 typ host tcptype active generation 0 network-id 2 network-cost 10',
  'a=ice-ufrag:Xq3b',
  'a=ice-pwd:hY7nW2kV0b4Jk1Rr5pQe8sZt',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 6B:8B:F0:65:5F:78:E2:51:3B:AC:6F:F3:3F:46:1B:35:DC:B8:5F:64:1A:24:C2:43:F0:A1:58:D0:A1:2C:19:08',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  '',
].join('\r\n');

describe('sdp codec', () => {
  it('round-trips kind, id and the stripped SDP', async () => {
    const code = await encode('O', 7, CHROME_OFFER);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/); // base64url, QR/URL safe
    const back = await decode(code);
    expect(back).toEqual({ kind: 'O', id: 7, sdp: stripSdp(CHROME_OFFER) });
  });

  it('keeps what ICE/DTLS/SCTP need and drops the rest', () => {
    const s = stripSdp(CHROME_OFFER);
    for (const k of ['a=ice-ufrag:', 'a=ice-pwd:', 'a=fingerprint:', 'a=setup:', 'a=mid:', 'a=sctp-port:', 'm=application', 'a=group:BUNDLE']) {
      expect(s).toContain(k);
    }
    expect(s).not.toMatch(/extmap|msid-semantic|ice-options|max-message-size|generation|network-cost| tcp /);
    expect(candidatesIn(s)).toEqual([
      { protocol: 'udp', address: '884abab7-ad64-45be-b243-09e56035a195.local', port: '51043', type: 'host', mdns: true },
      { protocol: 'udp', address: '5c86ecfb-faeb-4cb8-8086-c2abd8d3cbe3.local', port: '51044', type: 'host', mdns: true },
    ]);
  });

  it('fits a low-density QR', async () => {
    const code = await encode('A', 8, CHROME_OFFER);
    console.log(`typical offer: raw ${CHROME_OFFER.length} B, stripped ${stripSdp(CHROME_OFFER).length} B, QR payload ${code.length} chars`);
    expect(code.length).toBeLessThan(600); // QR v15-16 at ECC L
  });

  it('rejects garbage', async () => {
    await expect(decode('hello')).rejects.toThrow('Not a valid connection code');
    await expect(decode('')).rejects.toThrow('Not a valid connection code');
  });
});
