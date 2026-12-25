import { createTossStage } from './stage.js';
import { makeGhosts, coinTextures } from './coin.js';
import { METALS, EMBLEMS, normalizeMintOpts, createCustomCoin, renderMintedCoinShareBlob } from './customCoin.js';
import { sound, haptic } from './audio.js';
import { mountIndexSheet } from './indexSheet.js';
import './style.css';
import './mint.css';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const lowQ = params.get('q') === 'low';
const forceEdge = params.get('edge') === '1';

const stage = createTossStage($('stage'), { lowQ, swapFx: 'none' });

let opts = normalizeMintOpts({
  name: params.get('n') || '',
  motto: params.get('s') || '',
  metal: params.get('m') || 'gold',
  emblem: params.get('e') || 'lion',
  edge: params.get('k') || 'struck',
});

let stageMode = params.has('n') || params.has('s') || params.has('m') || params.has('e'); // shared link opens straight onto the clean hand stage
let tossCount = 0;
let rebuildTimer = 0;

function setTint(tint) {
  document.documentElement.style.setProperty('--tint', tint || '#F0E9DA');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tint || '#F0E9DA');
}

let toastTimer = 0;
function toast(html, ms = 3400) {
  const el = $('toast');
  el.innerHTML = html;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
$('toast').addEventListener('click', () => $('toast').classList.remove('show'));

function shareUrl() {
  const u = new URL(location.origin + location.pathname);
  if (opts.name) u.searchParams.set('n', opts.name);
  if (opts.motto) u.searchParams.set('s', opts.motto);
  u.searchParams.set('m', opts.metal);
  u.searchParams.set('e', opts.emblem);
  u.searchParams.set('k', opts.edge);
  return u.href;
}

function syncCaption(resultLabel = '') {
  const metal = METALS[opts.metal];
  const strikeWord = opts.edge === 'milled' ? 'Milled edge' : 'Hand-struck';
  $('mc-eyebrow').textContent = `${metal.label} · ${strikeWord}${resultLabel ? ` · ${resultLabel}` : ''}`;
  $('mc-title').textContent = opts.name || 'Your Coin';
  $('mc-sub').textContent = opts.motto;
  $('mc-sub').hidden = !opts.motto;
  $('mc-prompt-text').textContent = tossCount > 0 ? 'Tap coin to inspect both sides' : 'Flick up to toss';
}

function syncControls() {
  $('mint-name').value = opts.name;
  $('mint-motto').value = opts.motto;
  $('mint-metal-label').textContent = METALS[opts.metal].label;
  for (const b of $('mint-metals').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.metal === opts.metal));
  }
  for (const b of $('mint-emblems').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.emblem === opts.emblem));
  }
  for (const b of $('mint-edge').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.edge === opts.edge));
  }
  $('mint-panel').classList.toggle('hidden', stageMode);
  $('mint-caption').classList.toggle('show', stageMode);
  syncCaption();
}

function buildAndAttach({ playSound = false } = {}) {
  const built = createCustomCoin(opts, stage.renderer);
  const gh = makeGhosts(built.group, 4);
  for (const t of coinTextures(built.group)) stage.renderer.initTexture(t);
  stage.attachCoin(built.group, gh, built.group.userData, { disposeTextures: true });
  setTint(built.metal.tint);
  if (playSound) sound.tap();
  return built;
}

function scheduleRebuild() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    if (stage.state.mode === 'rest') buildAndAttach({ playSound: true });
    syncCaption();
  }, 120);
}

function tossCustom(power = 1) {
  sound.unlock();
  if (stage.state.mode !== 'rest') return false;
  stageMode = true;
  $('mint-panel').classList.add('hidden');
  $('mint-caption').classList.remove('show');
  document.body.classList.add('in-flight');
  history.replaceState(null, '', new URL(shareUrl()).pathname + new URL(shareUrl()).search);

  return stage.toss({
    power,
    forceEdge,
    swapMidAir: false,
    onLaunch: () => {
      sound.flick(opts.metal);
      haptic(12);
    },
    onCatch: () => {
      document.body.classList.remove('in-flight');
      sound.catch(opts.metal);
      haptic([8, 30, 6]);
    },
    onLand: ({ face, edge }) => {
      tossCount++;
      const label = edge ? 'On its edge' : face ? 'Tails' : 'Heads';
      syncCaption(label);
      $('mint-caption').classList.add('show');
      if (edge) toast('<b>It landed on its edge.</b> A 1-in-6,000 strike.', 4500);
    },
  });
}

function openInspect() {
  if (stage.state.mode !== 'rest') return;
  sound.tap();
  haptic(5);
  try { history.pushState({ v: 'inspect' }, '', location.href); } catch { /* ignore */ }
  stage.setInspect(true);
  document.body.classList.add('in-inspect');
  $('mint-inspect-bar').classList.add('show');
  $('mint-inspect-bar').setAttribute('aria-hidden', 'false');
  syncFaceToggle(stage.state.dFace);
}

function closeInspectUI() {
  if (stage.state.mode !== 'inspect') return;
  stage.setInspect(false);
  document.body.classList.remove('in-inspect');
  $('mint-inspect-bar').classList.remove('show');
  $('mint-inspect-bar').setAttribute('aria-hidden', 'true');
  syncCaption();
}

function syncFaceToggle(face) {
  for (const b of $('mint-face-toggle').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.face) === face));
  }
}

function getMintSharePayload() {
  const mintUrl = `${location.origin}${location.pathname}`;
  const proclamation = opts.name
    ? `This is my rule, my kingdom, and my coin. Bow to the realm of ${opts.name} — strike your own at The Royal Mint:`
    : 'This is my rule, my kingdom, and my coin. Strike your own at The Royal Mint:';
  const shareCaption = `${proclamation}\n${mintUrl}`;
  const shareTitle = opts.name
    ? `${opts.name} — My Rule, My Kingdom, My Coin`
    : 'My Rule, My Kingdom, My Coin — The Royal Mint';
  return { mintUrl, proclamation, shareCaption, shareTitle };
}

async function handleShare() {
  const { mintUrl, proclamation, shareCaption, shareTitle } = getMintSharePayload();
  haptic(5);

  const fileSlug = (opts.name || 'royal-mint').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'royal-mint';
  const fileName = `toss-of-time-${fileSlug}.png`;

  const blob = await renderMintedCoinShareBlob(opts);
  if (blob) {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        // Do NOT pass `url` alongside `text` containing `mintUrl`: Android/WhatsApp appends `url`, duplicating the link.
        await navigator.share({
          files: [file],
          title: shareTitle,
          text: shareCaption,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 4000);
  } else if (navigator.share) {
    try {
      await navigator.share({ title: shareTitle, text: proclamation, url: mintUrl });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  try {
    await navigator.clipboard.writeText(shareCaption);
    toast('<b>Coin image saved &amp; proclamation copied.</b> Share it with your subjects.', 3600);
  } catch {
    toast(`<b>Coin image saved.</b> Share: ${mintUrl}`, 4500);
  }
}

// ---------- populate swatches & emblems ----------
$('mint-metals').innerHTML = Object.values(METALS).map((m) => `
  <button type="button" class="metal-swatch" data-metal="${m.id}" aria-label="${m.label}" title="${m.label}" aria-pressed="${m.id === opts.metal}" style="background: radial-gradient(circle at 35% 30%, #fff6df 0%, ${m.swatch} 48%, #4d3e24 100%);"></button>
`).join('');

$('mint-emblems').innerHTML = EMBLEMS.map((e) => `
  <button type="button" class="emblem-btn" data-emblem="${e.id}" aria-pressed="${e.id === opts.emblem}">${e.label}</button>
`).join('');

// ---------- event wiring ----------
$('mint-name').addEventListener('input', (e) => {
  opts = normalizeMintOpts({ ...opts, name: e.target.value });
  scheduleRebuild();
});
$('mint-motto').addEventListener('input', (e) => {
  opts = normalizeMintOpts({ ...opts, motto: e.target.value });
  scheduleRebuild();
});
$('mint-metals').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-metal]');
  if (!b) return;
  opts = normalizeMintOpts({ ...opts, metal: b.dataset.metal });
  syncControls();
  haptic(4);
  buildAndAttach({ playSound: true });
});
$('mint-emblems').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-emblem]');
  if (!b) return;
  opts = normalizeMintOpts({ ...opts, emblem: b.dataset.emblem });
  syncControls();
  haptic(4);
  buildAndAttach({ playSound: true });
});
$('mint-edge').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-edge]');
  if (!b) return;
  opts = normalizeMintOpts({ ...opts, edge: b.dataset.edge });
  syncControls();
  haptic(4);
  buildAndAttach({ playSound: true });
});

$('mint-toss-btn').addEventListener('click', () => tossCustom(1));
$('mint-share-btn').addEventListener('click', handleShare);
$('mint-cap-share').addEventListener('click', handleShare);
$('mint-edit-btn').addEventListener('click', () => {
  stageMode = false;
  syncControls();
  haptic(4);
});

$('mint-face-toggle').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-face]');
  if (!b) return;
  const f = Number(b.dataset.face);
  stage.setInspectFace(f);
  syncFaceToggle(f);
  haptic(4);
});
$('mint-inspect-close').addEventListener('click', () => {
  if (history.state?.v === 'inspect') history.back();
  else closeInspectUI();
});
window.addEventListener('popstate', () => {
  if (stage.state.mode === 'inspect') closeInspectUI();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stage.state.mode === 'inspect') {
    if (history.state?.v === 'inspect') history.back();
    else closeInspectUI();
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
  onFlick: (power) => tossCustom(power),
  onTapZone: () => tossCustom(1),
  onTapCoin: () => openInspect(),
  onInspectFace: (f) => syncFaceToggle(f),
});

const indexSheet = mountIndexSheet({
  active: 'mint',
  canOpen: () => stage.state.mode === 'rest',
});

async function boot() {
  syncControls();
  await stage.ready;
  buildAndAttach({ playSound: false });
  stage.fit();
  try { await stage.renderer.compileAsync(stage.scene, stage.camera); } catch { /* ignore */ }
  requestAnimationFrame(() => {
    $('loader').classList.add('done');
    document.body.classList.add('ready');
  });
}

boot();

window.__mint = {
  stage,
  indexSheet,
  getState: () => ({ opts, stageMode, tossCount }),
  setForm(nextOpts) {
    opts = normalizeMintOpts({ ...opts, ...nextOpts });
    syncControls();
    buildAndAttach({ playSound: false });
  },
  collapseAndToss: () => tossCustom(1),
  openInspect,
  setInspectFace: (f) => { stage.setInspectFace(f); syncFaceToggle(f); },
  renderShareBlob: () => renderMintedCoinShareBlob(opts),
  getSharePayload: getMintSharePayload,
  setManual(v) { stage.setManual(v); },
  stepFrame(dt) { stage.stepFrame(dt); },
};
