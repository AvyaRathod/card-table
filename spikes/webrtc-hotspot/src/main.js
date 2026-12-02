import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { encode, decode, candidatesIn, describeCandidate } from './sdp.js';

const $ = (id) => document.getElementById(id);
const MAX_PEERS = 8;
const RTC_CONFIG = { iceServers: [] }; // no STUN/TURN: hotspot has no internet
const GATHER_TIMEOUT_MS = 8000;

let role = null; // 'host' | 'player'
let me = '?';
let nextId = 1;
/** id -> { pc, dc, rtts: number[], sent, recv, pair } */
const peers = new Map();

// ---------- log / env ----------
const t0 = performance.now();
function log(msg) {
  const line = `[${((performance.now() - t0) / 1000).toFixed(1)}s] ${msg}`;
  $('log').textContent += line + '\n';
  $('log').scrollTop = 1e9;
  console.log(line);
}
const status = (msg) => ($('status').textContent = msg);

const env = [
  navigator.userAgent,
  `secureContext=${window.isSecureContext}`,
  `CompressionStream=${'CompressionStream' in window}`,
  `online=${navigator.onLine}`,
].join(' | ');
$('env').textContent = env;
log(`ENV ${env}`);
addEventListener('online', () => log('browser says ONLINE'));
addEventListener('offline', () => log('browser says OFFLINE'));

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker
    .register('sw.js')
    .then(() => log('service worker registered (page reloads offline)'))
    .catch((e) => log(`service worker NOT registered: ${e.message} (offline reload will not work)`));
}

// ---------- role ----------
function pickRole(r) {
  role = r;
  me = r === 'host' ? 'host' : 'player';
  $('pick').classList.add('hide');
  $('handshake').classList.remove('hide');
  $(r === 'host' ? 'hostCtl' : 'playerCtl').classList.remove('hide');
  log(`ROLE ${r}`);
  // Host screen must stay on (iOS suspends background pages).
  navigator.wakeLock?.request('screen').then(
    () => log('wake lock on'),
    (e) => log(`wake lock unavailable: ${e.message}`),
  );
}
$('beHost').onclick = () => pickRole('host');
$('bePlayer').onclick = () => pickRole('player');

// ---------- peer connection ----------
function newPeer(id) {
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const peer = { pc, dc: null, rtts: [], sent: 0, recv: 0, pair: '' };
  peers.set(id, peer);
  pc.onicecandidate = (e) => {
    if (!e.candidate) return log(`#${id} local ICE gathering done`);
    if (!e.candidate.candidate) return;
    const c = describeCandidate(e.candidate.candidate);
    log(`#${id} LOCAL cand ${c.type} ${c.protocol} ${c.address}:${c.port}${c.mdns ? ' (mDNS)' : ' (raw IP)'}`);
  };
  pc.onconnectionstatechange = async () => {
    log(`#${id} connection ${pc.connectionState}`);
    if (pc.connectionState === 'connected') {
      peer.pair = await selectedPair(pc);
      log(`#${id} SELECTED PAIR ${peer.pair}`);
    }
    render();
  };
  pc.oniceconnectionstatechange = () => {
    log(`#${id} ice ${pc.iceConnectionState}`);
    render();
  };
  pc.onicegatheringstatechange = () => log(`#${id} gathering ${pc.iceGatheringState}`);
  pc.ondatachannel = (e) => wire(id, e.channel);
  render();
  return peer;
}

function gathered(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      log(`WARN gathering not complete after ${GATHER_TIMEOUT_MS}ms, using candidates so far`);
      resolve();
    }, GATHER_TIMEOUT_MS);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

async function selectedPair(pc) {
  const stats = await pc.getStats();
  let pair;
  stats.forEach((s) => {
    if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId);
  });
  // Firefox has no transport.selectedCandidatePairId
  if (!pair) stats.forEach((s) => s.type === 'candidate-pair' && s.selected && (pair = s));
  if (!pair) stats.forEach((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded' && (pair = s));
  if (!pair) return 'unknown';
  const f = (c) => (c ? `${c.candidateType} ${c.protocol} ${c.address ?? c.ip ?? '?'}` : '?');
  return `${f(stats.get(pair.localCandidateId))} <-> ${f(stats.get(pair.remoteCandidateId))}`;
}

function logRemoteCandidates(id, sdp) {
  const cands = candidatesIn(sdp);
  if (!cands.length) log(`#${id} WARN remote sent ZERO candidates`);
  for (const c of cands) log(`#${id} REMOTE cand ${c.type} ${c.protocol} ${c.address}:${c.port}${c.mdns ? ' (mDNS)' : ' (raw IP)'}`);
}

// ---------- handshake ----------
async function hostAddPeer() {
  if (peers.size >= MAX_PEERS) return status(`${MAX_PEERS} players max`);
  const id = nextId++;
  const { pc } = newPeer(id);
  wire(id, pc.createDataChannel('game'));
  await pc.setLocalDescription(await pc.createOffer());
  status(`Gathering ICE for player #${id}...`);
  await gathered(pc);
  await showCode(await encode('O', id, pc.localDescription.sdp), `Offer for player #${id}: player scans this`);
}

async function handleCode(code) {
  let msg;
  try {
    msg = await decode(code);
  } catch (e) {
    return status(e.message);
  }
  log(`got ${msg.kind === 'O' ? 'offer' : 'answer'} for #${msg.id} (${code.length} chars)`);
  try {
    if (role === 'player') {
      if (msg.kind !== 'O') return status("That's an answer code; scan the HOST's offer");
      if (peers.size) return status('Already joined; reload the page to join again');
      me = `p${msg.id}`;
      const { pc } = newPeer(msg.id);
      logRemoteCandidates(msg.id, msg.sdp);
      await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      status('Gathering ICE...');
      await gathered(pc);
      await showCode(await encode('A', msg.id, pc.localDescription.sdp), `Answer from player #${msg.id}: host scans this`);
    } else {
      if (msg.kind !== 'A') return status("That's an offer code; scan a PLAYER's answer");
      const peer = peers.get(msg.id);
      if (!peer || peer.pc.signalingState !== 'have-local-offer') return status(`No pending offer for player #${msg.id}`);
      logRemoteCandidates(msg.id, msg.sdp);
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
      hideCode();
      status(`Answer applied for #${msg.id}; connecting...`);
    }
  } catch (e) {
    log(`ERROR applying code: ${e.name} ${e.message}`);
    status(`Error: ${e.message}`);
  }
}

async function showCode(code, label) {
  $('out').value = code;
  const canvas = $('qr');
  const info = `${code.length} chars`;
  try {
    const version = QRCode.create(code, { errorCorrectionLevel: 'L' }).version;
    await QRCode.toCanvas(canvas, code, { errorCorrectionLevel: 'L', margin: 3, scale: 6 });
    canvas.classList.remove('hide');
    $('qrInfo').innerHTML = `${info}, QR version ${version}` + (version > 20 ? ' <span class="warn">(dense: if it will not scan, use copy/paste)</span>' : '');
    log(`QR shown: ${info}, version ${version}`);
  } catch (e) {
    canvas.classList.add('hide');
    $('qrInfo').innerHTML = `<span class="warn">${info}: too big for a QR, use copy/paste below</span>`;
    log(`QR failed (${info}): ${e.message}`);
  }
  status(label);
}
function hideCode() {
  $('qr').classList.add('hide');
  $('qrInfo').textContent = '';
}

// ---------- QR scanning ----------
let stopScan = null;
async function scan() {
  stopScan?.();
  const video = $('video');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  } catch (e) {
    log(`camera failed: ${e.name} ${e.message} (secureContext=${window.isSecureContext}); use copy/paste`);
    return status('Camera unavailable: use the manual fallback');
  }
  video.srcObject = stream;
  video.classList.remove('hide');
  $('stopScan').classList.remove('hide');
  await video.play();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const stop = () => {
    stream.getTracks().forEach((t) => t.stop());
    video.classList.add('hide');
    $('stopScan').classList.add('hide');
    stopScan = null;
  };
  stopScan = stop;
  const tick = () => {
    if (stopScan !== stop) return;
    if (video.readyState >= 2 && video.videoWidth) {
      const k = Math.min(1, 800 / video.videoWidth); // jsQR is slow on full-res frames
      canvas.width = video.videoWidth * k;
      canvas.height = video.videoHeight * k;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const r = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
      if (r?.data) {
        stop();
        handleCode(r.data);
        return;
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
}

$('addPeer').onclick = hostAddPeer;
$('scanAnswer').onclick = scan;
$('scanOffer').onclick = scan;
$('stopScan').onclick = () => stopScan?.();
$('apply').onclick = () => handleCode($('in').value);
$('copy').onclick = () => copy($('out').value);
$('copyLog').onclick = () => copy($('log').textContent);

function copy(text) {
  navigator.clipboard?.writeText(text).then(
    () => status('Copied'),
    () => status('Copy failed: select the text manually'),
  );
}

// ---------- data channel ----------
function wire(id, dc) {
  const peer = peers.get(id);
  peer.dc = dc;
  dc.onopen = () => {
    log(`#${id} DATA CHANNEL OPEN`);
    $('live').classList.remove('hide');
    render();
  };
  dc.onclose = () => {
    log(`#${id} data channel closed`);
    render();
  };
  dc.onerror = (e) => log(`#${id} data channel error ${e.error?.message ?? ''}`);
  dc.onmessage = (e) => {
    peer.recv++;
    const m = JSON.parse(e.data);
    if (m.t === 'ping') send(id, { t: 'pong', ts: m.ts });
    else if (m.t === 'pong') peer.rtts.push(performance.now() - m.ts);
    else if (m.t === 'chat') {
      addChat(m.from, m.text);
      if (role === 'host') for (const other of peers.keys()) if (other !== id) send(other, m); // star relay
    }
    render();
  };
}

function send(id, obj) {
  const peer = peers.get(id);
  if (peer?.dc?.readyState !== 'open') return;
  peer.dc.send(JSON.stringify(obj));
  peer.sent++;
}

setInterval(() => {
  for (const id of peers.keys()) send(id, { t: 'ping', ts: performance.now() });
}, 2000);

function addChat(from, text) {
  const div = document.createElement('div');
  div.textContent = `${from}: ${text}`;
  $('chat').append(div);
  $('chat').scrollTop = 1e9;
}

function sendChat() {
  const text = $('msg').value.trim();
  if (!text) return;
  const m = { t: 'chat', from: me, text };
  for (const id of peers.keys()) send(id, m);
  addChat(`${me} (me)`, text);
  $('msg').value = '';
}
$('send').onclick = sendChat;
$('msg').onkeydown = (e) => e.key === 'Enter' && sendChat();

// ---------- peer table ----------
let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    $('peers').innerHTML = '';
    for (const [id, p] of peers) {
      const last = p.rtts.at(-1);
      const avg = p.rtts.length ? p.rtts.reduce((a, b) => a + b, 0) / p.rtts.length : undefined;
      const tr = document.createElement('tr');
      for (const v of [
        `#${id}`,
        `${p.pc.connectionState} / ${p.pc.iceConnectionState} / ${p.dc?.readyState ?? '-'}`,
        `${last?.toFixed(0) ?? '-'} / ${avg?.toFixed(0) ?? '-'} (n=${p.rtts.length})`,
        `${p.sent} / ${p.recv}`,
        p.pair,
      ]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.append(td);
      }
      $('peers').append(tr);
    }
  });
}

// Test hook for the e2e script.
window.__spike = { peers, handleCode };
