// Two tabs (host + N players) connect via the copy/paste path, exchange pings and a relayed chat.
// Run: pnpm e2e   (builds, serves dist over http://localhost, drives headless Chromium)
import { preview } from 'vite';
import { chromium } from 'playwright';

process.env.HTTPS = '0';
const PLAYERS = Number(process.env.PLAYERS ?? 2);
const server = await preview({ preview: { port: 4179, strictPort: true } });
const url = 'http://localhost:4179/';
// NO_MDNS=1 exposes raw local IPs instead of .local names (isolates mDNS as the failure cause).
const browser = await chromium.launch({ args: process.env.NO_MDNS ? ['--disable-features=WebRtcHideLocalIpsWithMdns'] : [] });
try {
  const ctx = await browser.newContext();
  const host = await ctx.newPage();
  await host.goto(url);
  await host.click('#beHost');
  await host.click('summary');

  const players = [];
  for (let i = 1; i <= PLAYERS; i++) {
    const p = await ctx.newPage();
    await p.goto(url);
    await p.click('#bePlayer');
    await p.click('summary');
    await host.click('#addPeer');
    await host.waitForFunction(() => document.getElementById('out').value);
    const offer = await host.inputValue('#out');
    await p.fill('#in', offer);
    await p.click('#apply');
    await p.waitForFunction(() => document.getElementById('out').value);
    const answer = await p.inputValue('#out');
    await host.fill('#in', answer);
    await host.click('#apply');
    console.log(`player ${i}: offer ${offer.length} chars, answer ${answer.length} chars`);
    console.log(`  host qr: ${await host.textContent('#qrInfo')} | player qr: ${await p.textContent('#qrInfo')}`);
    await host.evaluate(() => (document.getElementById('out').value = ''));
    players.push(p);
  }

  const allOpen = () => [...window.__spike.peers.values()].every((x) => x.dc?.readyState === 'open' && x.rtts.length > 0);
  await host.waitForFunction(allOpen, null, { timeout: 15000 });
  for (const p of players) await p.waitForFunction(allOpen, null, { timeout: 15000 });

  await players[0].fill('#msg', 'hello from p1');
  await players[0].click('#send');
  for (const pg of [host, ...players.slice(1)]) await pg.waitForFunction(() => document.getElementById('chat').textContent.includes('hello from p1'));

  console.log('host peers:', await host.evaluate(() => [...document.querySelectorAll('#peers tr')].map((r) => r.textContent).join('\n')));
  console.log('host log (candidates):\n' + (await host.textContent('#log')).split('\n').filter((l) => /cand|PAIR/.test(l)).join('\n'));
  console.log(`PASS: host + ${PLAYERS} players connected, ping RTT measured, chat relayed`);
} catch (e) {
  for (const pg of browser.contexts()[0]?.pages() ?? []) console.log('--- page log ---\n' + (await pg.textContent('#log')));
  throw e;
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
