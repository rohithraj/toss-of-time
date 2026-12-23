import { createTossStage } from './stage.js';
import { createCoin, makeGhosts, coinTextures } from './coin.js';
import { COINS } from './data/index.js';
import { sound, haptic } from './audio.js';
import { mountIndexSheet } from './indexSheet.js';
import { assetUrl } from './paths.js';
import './style.css';
import './bet.css';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const lowQ = params.get('q') === 'low';
const forceEdge = params.get('edge') === '1';

const ORD = (n) => `${n}${(n % 100 > 10 && n % 100 < 14) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
const centuryLabel = (def) => def.centuryLabel || `${ORD(def.century)} century`;

const WAGERS = [
  ['Masala Chai', 'Filter Coffee'],
  ['Mountains', 'The Sea'],
  ['Order Biryani', 'Cook Tonight'],
  ['Go Out', 'Stay In'],
  ['Early Morning', 'Late Night'],
  ['Old Classic', 'Something New'],
];
let wagerIdx = 0;

const sanitizeOpt = (s, fallback) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40) || fallback;

function setTint(def) {
  const t = def?.tint || '#F1EEE8';
  document.documentElement.style.setProperty('--tint', t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t);
}

let toastTimer = 0;
function toast(html, ms = 3600) {
  const el = $('toast');
  el.innerHTML = html;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
$('toast').addEventListener('click', () => $('toast').classList.remove('show'));

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- stage & coin prep ----------
const stage = createTossStage($('stage'), { lowQ, swapFx: 'glint' });
let currentDef = COINS.find((c) => c.start) || COINS[COINS.length - 1];
let nextDef = null;
let nextReady = false;
let lastResult = null;
let eraTimer = 0;

function cancelEra() {
  clearTimeout(eraTimer);
  eraTimer = 0;
  sound.stopEra(0.18);
}

function pickRandomCoin(exclude) {
  const pool = COINS.filter((c) => c !== exclude);
  return pool[Math.floor(Math.random() * pool.length)];
}

async function buildCoin(def) {
  const g = await createCoin(def, stage.renderer);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const gh = makeGhosts(g, 4);
  for (const t of coinTextures(g)) stage.renderer.initTexture(t);
  try {
    await stage.renderer.compileAsync(g, stage.camera, stage.scene);
    for (const x of gh) { x.visible = true; await stage.renderer.compileAsync(x, stage.camera, stage.scene); x.visible = false; }
  } catch { /* ignore */ }
  return { group: g, ghosts: gh, def };
}

async function prepareNextCoin() {
  nextReady = false;
  nextDef = pickRandomCoin(currentDef);
  const built = await buildCoin(nextDef);
  stage.setNextCoin(built.group, built.ghosts, built.def);
  nextReady = true;
}

function getOptions() {
  const h = sanitizeOpt($('opt-heads').value, 'Masala Chai');
  const t = sanitizeOpt($('opt-tails').value, 'Filter Coffee');
  return { h, t };
}

function syncUrl(h, t) {
  const u = new URL(location.href);
  u.searchParams.set('h', h);
  u.searchParams.set('t', t);
  history.replaceState(null, '', u.pathname + u.search);
}

async function tossBet(power = 1) {
  sound.unlock();
  if (stage.state.mode !== 'rest') return false;
  if (!nextReady) await prepareNextCoin();
  cancelEra();

  const { h, t } = getOptions();
  syncUrl(h, t);
  $('bet-panel').classList.add('hidden');
  $('bet-verdict').classList.remove('show');
  document.body.classList.add('in-flight');

  const ok = stage.toss({
    power,
    forceEdge,
    swapMidAir: true,
    onLaunch: (meta) => {
      sound.flick(meta?.metal);
      haptic(12);
    },
    onSwap: (meta) => {
      currentDef = meta;
      setTint(meta);
    },
    onCatch: ({ meta }) => {
      document.body.classList.remove('in-flight');
      sound.catch(meta?.metal);
      haptic([8, 30, 6]);
      eraTimer = setTimeout(() => {
        if (stage.state.mode === 'rest') sound.era(meta?.century);
      }, 240);
    },
    onLand: ({ meta, face, edge }) => {
      const coin = meta || currentDef;
      const sideLabel = edge ? 'On Its Edge' : face ? 'Tails' : 'Heads';
      const winner = edge ? 'A Truce — Fate Refused' : (face ? t : h);
      const yearHint = coin.dateOfIssue ? ` (${coin.dateOfIssue})` : '';
      lastResult = { h, t, face, edge, winner, sideLabel, coin };

      $('verdict-eyebrow').textContent = `${centuryLabel(coin)} · ${sideLabel}`;
      $('verdict-winner').textContent = winner;
      $('verdict-line').textContent = edge
        ? `One in 6,000 tosses lands upright. The ${coin.title}${yearHint} calls a draw.`
        : `Decreed by the ${coin.title}${yearHint}.`;
      $('verdict-coin-link').href = `../?coin=${coin.id}&view=detail`;
      $('bet-verdict').classList.add('show');
      prepareNextCoin();
    },
  });
  return ok;
}

// ---------- Royal Decree PNG card ----------
function loadImg(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapCentered(ctx, text, x, y, maxW, lineH) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let cy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineH;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, cy);
  return cy;
}

async function renderDecreeBlob(res = lastResult) {
  if (!res) return null;
  try { await document.fonts?.ready; } catch { /* ignore */ }
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F6F3EC');
  bg.addColorStop(1, '#ECE5D8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(168, 128, 48, 0.50)';
  ctx.lineWidth = 2;
  roundRect(ctx, 48, 48, W - 96, H - 96, 22);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(168, 128, 48, 0.24)';
  ctx.lineWidth = 1;
  roundRect(ctx, 64, 64, W - 128, H - 128, 16);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#9A7428';
  ctx.font = '500 20px "Inter", system-ui, sans-serif';
  ctx.fillText('ROYAL DECREE  ·  TOSS OF TIME', W / 2, 134);

  ctx.strokeStyle = 'rgba(168, 128, 48, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 44, 158);
  ctx.lineTo(W / 2 + 44, 158);
  ctx.stroke();

  const imgFile = res.face && !res.edge ? `${res.coin.id}_rev.webp` : `${res.coin.id}_obv.webp`;
  const img = await loadImg(assetUrl(`thumbs/${imgFile}`));
  const r = 160;
  const cx = W / 2;
  const cy = 370;
  if (img) {
    ctx.save();
    ctx.shadowColor = 'rgba(55, 38, 10, 0.24)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }

  ctx.fillStyle = '#7A756C';
  ctx.font = '500 18px "Inter", system-ui, sans-serif';
  ctx.fillText(`${centuryLabel(res.coin).toUpperCase()}  ·  ${res.sideLabel.toUpperCase()}`, W / 2, 608);

  ctx.fillStyle = '#1D1B18';
  ctx.font = '400 76px "Cormorant Garamond", Georgia, serif';
  const endY = wrapCentered(ctx, res.winner, W / 2, 694, W - 180, 82);

  ctx.fillStyle = '#4E4A43';
  ctx.font = 'italic 400 32px "Cormorant Garamond", Georgia, serif';
  const decreeNote = res.edge
    ? `On its edge: ${res.coin.title}`
    : `Decreed by the ${res.coin.title}`;
  wrapCentered(ctx, decreeNote, W / 2, endY + 62, W - 200, 40);

  // Wager comparison band
  ctx.strokeStyle = 'rgba(29, 27, 24, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(150, 960);
  ctx.lineTo(W - 150, 960);
  ctx.moveTo(150, 1118);
  ctx.lineTo(W - 150, 1118);
  ctx.moveTo(W / 2, 982);
  ctx.lineTo(W / 2, 1096);
  ctx.stroke();

  ctx.fillStyle = '#9A7428';
  ctx.font = '500 16px "Inter", system-ui, sans-serif';
  ctx.fillText('HEADS', W * 0.31, 1014);
  ctx.fillStyle = '#4E4A43';
  ctx.fillText('TAILS', W * 0.69, 1014);

  ctx.fillStyle = res.face === 0 && !res.edge ? '#1D1B18' : '#7A756C';
  ctx.font = `${res.face === 0 && !res.edge ? '500' : '400'} 30px "Cormorant Garamond", Georgia, serif`;
  wrapCentered(ctx, res.h, W * 0.31, 1066, 300, 34);

  ctx.fillStyle = res.face === 1 && !res.edge ? '#1D1B18' : '#7A756C';
  ctx.font = `${res.face === 1 && !res.edge ? '500' : '400'} 30px "Cormorant Garamond", Georgia, serif`;
  wrapCentered(ctx, res.t, W * 0.69, 1066, 300, 34);

  ctx.fillStyle = '#7A756C';
  ctx.font = '400 24px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Settle a bet across twenty-one centuries', W / 2, 1196);

  ctx.fillStyle = '#9A7428';
  ctx.font = '500 18px "Inter", system-ui, sans-serif';
  ctx.fillText('rohithraj.github.io/toss-of-time/bet/', W / 2, 1244);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

// ---------- UI wiring ----------
$('bet-inspire').addEventListener('click', () => {
  const [h, t] = WAGERS[wagerIdx % WAGERS.length];
  wagerIdx++;
  $('opt-heads').value = h;
  $('opt-tails').value = t;
  haptic(4);
});

$('bet-flick-pill').addEventListener('click', () => tossBet(1));
$('bet-reset').addEventListener('click', () => {
  cancelEra();
  $('bet-verdict').classList.remove('show');
  $('bet-panel').classList.remove('hidden');
  haptic(4);
});

$('bet-share').addEventListener('click', async () => {
  if (!lastResult) return;
  const challengeUrl = `${location.origin}${location.pathname}?h=${encodeURIComponent(lastResult.h)}&t=${encodeURIComponent(lastResult.t)}`;
  const blob = await renderDecreeBlob(lastResult);
  haptic(5);
  if (blob) {
    const file = new File([blob], 'royal-decree.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Royal Decree: ${lastResult.winner}`,
          text: `${lastResult.h} vs ${lastResult.t} — ${centuryLabel(lastResult.coin)} chose ${lastResult.winner}. Re-flip here:`,
          url: challengeUrl,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'royal-decree.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  try {
    await navigator.clipboard.writeText(challengeUrl);
    toast('<b>Decree saved &amp; link copied.</b> Challenge a friend to re-flip.', 3400);
  } catch {
    toast(`<b>Decree saved.</b> Share: ${escapeHtml(challengeUrl)}`, 4200);
  }
});

// Mute toggle
const savedMuted = (() => { try { return localStorage.getItem('tot-muted') === '1'; } catch { return false; } })();
if (savedMuted) {
  sound.muted = true;
  $('mute-btn').setAttribute('aria-pressed', 'true');
  $('mute-btn').setAttribute('aria-label', 'Unmute sound');
}
$('mute-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  sound.muted = !sound.muted;
  $('mute-btn').setAttribute('aria-pressed', String(sound.muted));
  $('mute-btn').setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound');
  try { localStorage.setItem('tot-muted', sound.muted ? '1' : '0'); } catch { /* ignore */ }
});

stage.bindStageInput({
  onPointerDown: () => sound.unlock(),
  onFlick: (power) => tossBet(power),
  onTapZone: () => tossBet(1),
  onTapCoin: () => tossBet(1),
});

const indexSheet = mountIndexSheet({
  active: 'bet',
  canOpen: () => stage.state.mode === 'rest',
  onOpen: () => cancelEra(),
});
window.addEventListener('pagehide', () => sound.stopEra(0.05));

async function boot() {
  const hParam = params.get('h');
  const tParam = params.get('t');
  if (hParam) $('opt-heads').value = sanitizeOpt(hParam, '');
  if (tParam) $('opt-tails').value = sanitizeOpt(tParam, '');

  const [first] = await Promise.all([buildCoin(currentDef), stage.ready]);
  stage.attachCoin(first.group, first.ghosts, first.def);
  setTint(currentDef);
  stage.fit();
  try { await stage.renderer.compileAsync(stage.scene, stage.camera); } catch { /* ignore */ }
  requestAnimationFrame(() => {
    $('loader').classList.add('done');
    document.body.classList.add('ready');
  });
  prepareNextCoin();
}

boot();

window.__bet = {
  stage,
  indexSheet,
  tossBet,
  renderDecreeBlob,
  setOptions(h, t) { $('opt-heads').value = h; $('opt-tails').value = t; },
  setManual(v) { stage.setManual(v); },
  stepFrame(dt) { stage.stepFrame(dt); },
  getLastResult() { return lastResult; },
};
