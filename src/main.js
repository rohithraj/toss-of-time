import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCoin, disposeCoin } from './coin.js';
import { sound, haptic } from './audio.js';
import { COINS } from './data/index.js';
import './style.css';

/* ------------------------------------------------------------------ *
 *  Toss of Time
 *  One coin, one hand, twenty-one centuries.
 * ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer / scene ----------
const lowQ = new URLSearchParams(location.search).get('q') === 'low';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowQ, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(lowQ ? 1 : Math.min(window.devicePixelRatio, 2.5));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !lowQ;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new RoomEnvironment();
scene.environment = pmrem.fromScene(envScene, 0.035).texture;
scene.environmentIntensity = 0.95;

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

const key = new THREE.DirectionalLight(0xfff6ea, 1.5);
key.position.set(-2.4, 4.2, 4.0);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -2.5; key.shadow.camera.right = 2.5;
key.shadow.camera.top = 2.5; key.shadow.camera.bottom = -4;
key.shadow.camera.near = 0.5; key.shadow.camera.far = 14;
key.shadow.radius = 6;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key);
const rimLight = new THREE.DirectionalLight(0xe9f0ff, 0.55);
rimLight.position.set(3, 1.5, -2);
scene.add(rimLight);
const fillLight = new THREE.DirectionalLight(0xf8f2e8, 0.35);
fillLight.position.set(2.2, -1.8, 3.2);
scene.add(fillLight);

// ---------- layout (world units: coin diameter = 1) ----------
const layout = { halfH: 2.6, halfW: 1.2, presentY: 0.42, restY: -1.6, detailY: 1.6, detailScale: 0.78 };

function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // keep the coin ~44% of the width on phones, and never let the scene get taller than ~5.4 units
  const dW = 1.16 / (t * camera.aspect);
  const dH = 2.55 / t;
  const d = Math.max(dW, dH);
  camera.position.set(0, 0, d);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  layout.halfH = d * t;
  layout.halfW = layout.halfH * camera.aspect;
  layout.restY = -layout.halfH + 1.18;
  layout.presentY = Math.min(0.55, layout.halfH * 0.16);
  layout.detailY = layout.halfH - 1.02;
  // place the caption just below the presented coin
  const v = new THREE.Vector3(0, layout.presentY - 0.68, 0).project(camera);
  $('caption').style.top = `${((1 - v.y) / 2) * 100}%`;
  const vh = new THREE.Vector3(0, layout.restY + 0.95, 0).project(camera);
  $('hint').style.top = `${((1 - vh.y) / 2) * 100}%`;
  // detail: spacer leaves room for the coin at the top
  const vd = new THREE.Vector3(0, layout.detailY - 0.62, 0).project(camera);
  $('detail-spacer').style.height = `${((1 - vd.y) / 2) * 100}vh`;
  if (hand) placeHand();
  shadow.position.y = layout.presentY - 0.82;
}

// ---------- contact shadow (soft, height-aware) ----------
function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.35, 'rgba(0,0,0,0.28)');
  grd.addColorStop(0.7, 'rgba(0,0,0,0.07)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const shadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, opacity: 0 })
);
shadow.rotation.x = -Math.PI / 2;
shadow.renderOrder = -1;
scene.add(shadow);

// ---------- the coin ----------
const pivot = new THREE.Group();   // position + orientation driven by the animation
scene.add(pivot);
let coin = null;
let current = null;   // coin definition on screen

// ---------- the hand ----------
let hand = null, thumb = null, handInfo = null;
const handGroup = new THREE.Group();
scene.add(handGroup);
const clay = new THREE.MeshStandardMaterial({ color: 0xdcd4c8, roughness: 0.9, metalness: 0, envMapIntensity: 0.58 });
const restLocal = new THREE.Object3D(); // coinRest in hand space

async function loadHand() {
  try {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/hand.glb`);
    hand = gltf.scene;
    hand.traverse((o) => {
      if (o.isMesh) {
        o.material = clay;
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    thumb = hand.getObjectByName('thumb');
    const cr = hand.getObjectByName('coinRest');
    try { handInfo = await (await fetch(`${import.meta.env.BASE_URL}models/hand.json`)).json(); } catch { handInfo = null; }
    if (cr) {
      restLocal.position.copy(cr.position);
      restLocal.quaternion.copy(cr.quaternion);
    }
    if (thumb) thumb.userData.base = thumb.quaternion.clone();
    handGroup.add(hand);
    placeHand();
  } catch (e) {
    console.warn('hand model unavailable', e);
    hand = null;
  }
}

function placeHand() {
  // the coin's rest point sits at layout.restY; the hand hangs below it
  handGroup.position.set(0.05, layout.restY, 0.25);
}

// rest pose of the coin in world space
const _m = new THREE.Matrix4();
function restPose(outPos, outQuat) {
  handGroup.updateMatrixWorld(true);
  if (hand) {
    restLocal.updateMatrix();
    _m.multiplyMatrices(handGroup.matrixWorld, restLocal.matrix);
    const s = new THREE.Vector3();
    _m.decompose(outPos, outQuat, s);
  } else {
    outPos.set(0.05, layout.restY, 0.25);
    outQuat.setFromEuler(new THREE.Euler(-1.05, 0, 0));
  }
}

// ---------- animation state ----------
const S = {
  mode: 'loading', // rest | returning | flight | presented | detail
  t: 0,
  // flight parameters
  f: null,
  // presented interaction
  flip: 0, flipVel: 0, yaw: 0, yawVel: 0, dragging: false,
  // spring helpers
  scale: 1, scaleVel: 0,
  y: 0, yVel: 0,
  shownFace: 0, // 0 obverse, 1 reverse
  detailBlend: 0,
};

const tmpQ = new THREE.Quaternion();
const qx = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
const qy = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
const qz = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
const restPos = new THREE.Vector3();
const restQuat = new THREE.Quaternion();

// ---------- coin order: random, no repeats until all 21 are seen ----------
const seen = new Set();
function pickNext() {
  const pool = COINS.filter((c) => c !== current && !seen.has(c.id));
  const list = pool.length ? pool : COINS.filter((c) => c !== current);
  if (!pool.length) seen.clear();
  return list[Math.floor(Math.random() * list.length)];
}
let nextCoin = null;   // preloaded THREE.Group for the next toss
let nextDef = null;

async function prepareNext() {
  nextDef = pickNext();
  const g = await createCoin(nextDef, renderer);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  if (nextDef === nextDefPending()) nextCoin = g;
  return g;
}
function nextDefPending() { return nextDef; }

function setCoin(group, def) {
  if (coin) {
    pivot.remove(coin);
    disposeCoin(coin);
  }
  coin = group;
  current = def;
  pivot.add(coin);
}

// ---------- tossing ----------
function startToss() {
  if (!nextCoin) return; // still loading
  S.mode = 'flight';
  S.t = 0;
  restPose(restPos, restQuat);
  const landReverse = Math.random() < 0.38; // obverse more often: the "face" is the story
  // flip angle convention: q = qx(theta). Rest orientation is approx qx(restTheta).
  const restEuler = new THREE.Euler().setFromQuaternion(restQuat, 'XYZ');
  const theta0 = restEuler.x;
  const residual = restQuat.clone().multiply(qx(-theta0)); // leftover yaw/roll of the rest pose
  const turns = 5 + Math.floor(Math.random() * 3);
  // spin forward (top edge away from the viewer at launch); medal alignment keeps reverse upright via yaw = PI
  const theta1 = -turns * Math.PI * 2;
  const yawTarget = landReverse ? Math.PI : 0;
  const g = 19;
  const apexY = Math.min(layout.halfH - 0.75, layout.presentY + 2.1);
  const v0 = Math.sqrt(2 * g * (apexY - restPos.y));
  const tUp = v0 / g;
  const tDown = Math.sqrt(2 * (apexY - layout.presentY) / g);
  S.f = {
    p0: restPos.clone(), theta0, theta1, yawTarget, residual, g, v0, tUp, tCatch: tUp + tDown,
    tSpin: tUp + tDown + 0.5, apexY, swapped: false, caught: false,
    yawAmp: (Math.random() - 0.5) * 0.9, rollAmp: (Math.random() - 0.5) * 0.35,
    driftX: (Math.random() - 0.5) * 0.25, landReverse,
  };
  S.shownFace = landReverse ? 1 : 0;
  flickThumb();
  sound.flick(current?.metal);
  haptic(12);
  hideCaption();
  $('hint').classList.add('gone');
  canvas.setAttribute('aria-label', 'The coin is in the air');
}

function returnToHand(then) {
  S.mode = 'returning';
  S.t = 0;
  restPose(restPos, restQuat);
  S.ret = { p0: pivot.position.clone(), q0: pivot.quaternion.clone(), s0: pivot.scale.x, then };
  hideCaption();
}

// thumb flick
let thumbT = -1;
function flickThumb() { thumbT = 0; }
function updateThumb(dt) {
  if (!thumb || thumbT < 0) return;
  thumbT += dt;
  const axis = handInfo?.thumb?.flickAxis ? new THREE.Vector3(...handInfo.thumb.flickAxis).normalize() : new THREE.Vector3(1, 0, 0);
  const ang = handInfo?.thumb?.flickAngle ?? 0.6;
  // fast snap out (70 ms), then a slower damped return
  let a;
  if (thumbT < 0.07) a = Math.sin((thumbT / 0.07) * Math.PI / 2);
  else {
    const u = thumbT - 0.07;
    a = Math.exp(-u * 7) * Math.cos(u * 9);
    if (u > 1.2) { a = 0; thumbT = -1; }
  }
  thumb.quaternion.copy(thumb.userData.base).multiply(new THREE.Quaternion().setFromAxisAngle(axis, ang * a));
  // the whole hand gives a little with the flick
  handGroup.position.y = layout.restY - 0.05 * Math.max(0, a);
}

// ---------- per-frame ----------
const clock = new THREE.Clock();
let elapsed = 0;

function damp(x, v, target, k, c, dt) {
  // critically/under-damped spring, semi-implicit Euler
  const a = -k * (x - target) - c * v;
  v += a * dt;
  x += v * dt;
  return [x, v];
}

function frame() {
  const dtRaw = Math.min(clock.getDelta(), 1 / 20);
  elapsed += dtRaw;
  const steps = 4;
  const dt = dtRaw / steps;
  for (let i = 0; i < steps; i++) step(dt);
  updateThumb(dtRaw);
  updateShadow();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function step(dt) {
  S.t += dt;
  if (S.mode === 'rest') {
    restPose(restPos, restQuat);
    pivot.position.copy(restPos);
    pivot.quaternion.copy(restQuat);
    pivot.scale.setScalar(1);
  } else if (S.mode === 'returning') {
    const r = S.ret;
    const u = Math.min(1, S.t / 0.55);
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    restPose(restPos, restQuat);
    pivot.position.lerpVectors(r.p0, restPos, e);
    pivot.position.y += Math.sin(u * Math.PI) * 0.35; // small arc
    pivot.quaternion.slerpQuaternions(r.q0, restQuat, e);
    pivot.scale.setScalar(r.s0 + (1 - r.s0) * e);
    if (u >= 1) {
      S.mode = 'rest';
      sound.settle();
      haptic(6);
      setTimeout(() => r.then?.(), 140);
    }
  } else if (S.mode === 'flight') {
    flightStep(dt);
  } else if (S.mode === 'presented' || S.mode === 'detail') {
    presentedStep(dt);
  }
}

function flightStep(dt) {
  const f = S.f;
  const t = S.t;
  // --- vertical: ballistic until the catch, then a soft magnetic spring
  let y;
  if (t < f.tCatch) {
    y = f.p0.y + f.v0 * t - 0.5 * f.g * t * t;
    S.y = y;
    S.yVel = f.v0 - f.g * t;
  } else {
    if (!f.caught) {
      f.caught = true;
      S.yVel *= 0.32;
      sound.catch(nextDef?.metal || current?.metal);
      haptic([8, 30, 6]);
    }
    [S.y, S.yVel] = damp(S.y, S.yVel, layout.presentY, 70, 9.5, dt);
    y = S.y;
  }
  // --- horizontal / depth: ease from the hand to centre stage, coming toward the viewer at the apex
  const u = Math.min(1, t / f.tCatch);
  const eu = 1 - Math.pow(1 - u, 3);
  const x = f.p0.x * (1 - eu) + Math.sin(u * Math.PI) * f.driftX;
  const z = f.p0.z * (1 - eu) + Math.sin(u * Math.PI) * 0.55;
  pivot.position.set(x, y, z);

  // --- spin: strong at launch, decaying; lands exactly upright on obverse or reverse
  const us = Math.min(1, t / f.tSpin);
  const s = 1 - Math.pow(1 - us, 2.6);
  const theta = f.theta0 + (f.theta1 - f.theta0) * s;
  // precession wobble (a real flipped coin's axis wanders)
  const wob = Math.exp(-t * 1.4);
  const yawBase = f.yawTarget * (1 - Math.pow(1 - us, 2.2));
  const yaw = yawBase + f.yawAmp * Math.sin(t * 7.3) * wob;
  const roll = f.rollAmp * Math.sin(t * 5.1 + 0.7) * wob;
  const residual = new THREE.Quaternion().slerpQuaternions(f.residual, new THREE.Quaternion(), Math.min(1, t / 0.5));
  pivot.quaternion.copy(qy(yaw)).multiply(qz(roll)).multiply(residual).multiply(qx(theta));
  pivot.scale.setScalar(1);

  // --- swap the coin while it is edge-on near the apex, where nothing can be read
  if (!f.swapped && t > f.tUp * 0.6 && Math.abs(Math.cos(theta)) < 0.3) {
    f.swapped = true;
    seen.add(nextDef.id);
    setCoin(nextCoin, nextDef);
    nextCoin = null;
    updateProgress();
  }

  if (t >= f.tSpin && Math.abs(S.yVel) < 0.05 && Math.abs(S.y - layout.presentY) < 0.01) {
    S.mode = 'presented';
    S.flip = 0;
    S.flipVel = 0;
    S.yaw = f.yawTarget;
    S.yawVel = 0;
    onLanded();
  }
}

function presentedStep(dt) {
  const inDetail = S.mode === 'detail';
  S.detailBlend += ((inDetail ? 1 : 0) - S.detailBlend) * Math.min(1, dt * 5.5);
  const b = S.detailBlend;
  const eb = b * b * (3 - 2 * b);

  if (!S.dragging) {
    // flip springs back flat; yaw snaps to nearest upright face (obverse 0 or reverse PI)
    const nearestFlip = Math.round(S.flip / (Math.PI * 2)) * Math.PI * 2;
    [S.flip, S.flipVel] = damp(S.flip, S.flipVel, nearestFlip, 38, 7.5, dt);
    if (inDetail) {
      S.yawVel += (0.42 - S.yawVel) * Math.min(1, dt * 2);
      S.yaw += S.yawVel * dt;
    } else {
      const home = Math.round(S.yaw / Math.PI) * Math.PI;
      [S.yaw, S.yawVel] = damp(S.yaw, S.yawVel, home, 30, 6.5, dt);
    }
    S.shownFace = Math.abs(Math.round(S.yaw / Math.PI)) % 2;
  }
  const bob = reduceMotion ? 0 : Math.sin(elapsed * 1.15) * 0.018 * (1 - eb);
  const sway = reduceMotion ? 0 : Math.sin(elapsed * 0.7) * 0.07 * (1 - eb);
  const y = layout.presentY + (layout.detailY - layout.presentY) * eb + bob;
  pivot.position.set(0, y, 0);
  pivot.quaternion.copy(qy(S.yaw + sway)).multiply(qx(S.flip + Math.sin(elapsed * 0.9) * 0.04 * (1 - eb)));
  pivot.scale.setScalar(1 + (layout.detailScale - 1) * eb);
  handGroup.position.y = layout.restY - eb * 2.2;
}

function updateShadow() {
  // shadow lives under the presented position; fades with height and when in the hand / detail
  const h = Math.max(0, pivot.position.y - (layout.presentY - 0.82));
  let k = 0;
  if (S.mode === 'presented') k = 1;
  else if (S.mode === 'flight') k = S.f && S.t > S.f.tUp ? Math.min(1, (S.t - S.f.tUp) / (S.f.tCatch - S.f.tUp)) : 0;
  else if (S.mode === 'detail') k = 1 - S.detailBlend;
  const tilt = Math.abs(new THREE.Vector3(0, 0, 1).applyQuaternion(pivot.quaternion).y);
  const sc = 0.6 + h * 0.35;
  shadow.scale.set(sc * 1.25, sc * (0.34 + tilt * 0.4), 1);
  shadow.position.x = pivot.position.x * 0.9;
  shadow.material.opacity = k * Math.max(0, 0.75 - (h - 0.82) * 0.25);
}

// ---------- caption / detail UI ----------
function centuryLabel(def) { return def.centuryLabel || `${def.century}th century`; }

function showCaption() {
  const d = current;
  $('cap-deva').textContent = d.centuryNumeralDevanagari || '';
  $('cap-label').textContent = centuryLabel(d);
  $('cap-title').textContent = d.title;
  $('cap-sub').innerHTML = `${escapeHtml(d.dynasty || '')}${d.ruler ? ' · ' + escapeHtml(d.ruler) : ''}<span class="caption-tap">Tap coin for story</span>`;
  $('caption').classList.add('show');
}
function hideCaption() { $('caption').classList.remove('show'); }

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function setTint(def) {
  const t = def?.tint || '#F1EEE8';
  document.documentElement.style.setProperty('--tint', t);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', t);
  const c = new THREE.Color(t);
  // sculptural plaster hand stays distinct while taking a subtle whisper of the era's tone
  clay.color.set(0xdad2c6).lerp(c, 0.35);
}

function onLanded() {
  setTint(current);
  showCaption();
  canvas.setAttribute('aria-label', `${current.title}, ${centuryLabel(current)}. Tap the coin to read about it.`);
  prepareNext();
}

const SECTION_TITLES = { era: 'The era', significance: 'Why it matters', howToRead: 'How to read it', inUse: 'In circulation' };

function openDetail() {
  const d = current;
  $('d-deva').textContent = d.centuryDevanagari || '';
  $('d-label').textContent = centuryLabel(d);
  $('d-title').textContent = d.title;
  $('d-ruler').textContent = [d.ruler, d.reign].filter(Boolean).join(', ');
  const specs = [
    ['Metal', d.metal],
    ['Issued', d.dateOfIssue],
    ['Diameter', d.diameterMm ? `${d.diameterMm} mm` : '—'],
    ['Weight', d.weightG ? `${d.weightG} g` : '—'],
  ];
  $('d-specs').innerHTML = specs.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(cap(v ?? '—'))}</dd></div>`).join('');
  const p = d.paragraphs || {};
  $('d-sections').innerHTML = Object.keys(SECTION_TITLES)
    .filter((k) => p[k])
    .map((k) => `<section><h3>${SECTION_TITLES[k]}</h3><p>${escapeHtml(p[k])}</p></section>`).join('');
  $('d-faces').innerHTML = `${d.obverse ? `<b>Obverse.</b> ${escapeHtml(d.obverse)}<br>` : ''}${d.reverse ? `<b>Reverse.</b> ${escapeHtml(d.reverse)}` : ''}`;
  $('d-credit').textContent = d.credit || '';
  $('detail-scroll').scrollTop = 0;
  $('detail').classList.add('open');
  $('detail').setAttribute('aria-hidden', 'false');
  document.body.classList.add('in-detail');
  hideCaption();
  S.mode = 'detail';
  S.yawVel = 0.42;
  sound.tap();
  haptic(5);
}
function cap(s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }

function closeDetail() {
  $('detail').classList.remove('open');
  $('detail').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('in-detail');
  S.mode = 'presented';
  S.yawVel = 0;
  setTimeout(() => { if (S.mode === 'presented') showCaption(); }, 450);
}
$('detail-close').addEventListener('click', (e) => { e.stopPropagation(); closeDetail(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.mode === 'detail') closeDetail();
  if ((e.key === ' ' || e.key === 'Enter') && (S.mode === 'rest' || S.mode === 'presented')) {
    e.preventDefault();
    toss();
  }
});

// progress dots
function buildProgress() {
  $('progress').innerHTML = COINS.map((c) => `<i data-id="${c.id}"></i>`).join('');
}
function updateProgress() {
  for (const i of $('progress').children) {
    i.classList.toggle('seen', seen.has(i.dataset.id));
    i.classList.toggle('now', current && i.dataset.id === current.id);
  }
}

// mute
$('mute-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  sound.muted = !sound.muted;
  $('mute-btn').setAttribute('aria-pressed', String(sound.muted));
  $('mute-btn').setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound');
  try { localStorage.setItem('tot-muted', sound.muted ? '1' : '0'); } catch { /* private mode */ }
});
try {
  if (localStorage.getItem('tot-muted') === '1') {
    sound.muted = true;
    $('mute-btn').setAttribute('aria-pressed', 'true');
  }
} catch { /* ignore */ }

// ---------- input ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;

function hit(obj, e) {
  if (!obj) return false;
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObject(obj, true).length > 0;
}
function inHandZone(e) {
  const v = new THREE.Vector3(0, layout.restY + 0.55, 0).project(camera);
  const yTop = ((1 - v.y) / 2) * window.innerHeight;
  return e.clientY > yTop || hit(handGroup, e);
}

function toss() {
  sound.unlock();
  if (S.mode === 'rest') startToss();
  else if (S.mode === 'presented') returnToHand(() => startToss());
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  down = { x: e.clientX, y: e.clientY, t: performance.now(), lastX: e.clientX, lastY: e.clientY, lastT: performance.now(), onCoin: false };
  if ((S.mode === 'presented' || S.mode === 'detail') && hit(pivot, e)) {
    down.onCoin = true;
    S.dragging = true;
    S.flipVel = 0; S.yawVel = 0;
    canvas.setPointerCapture(e.pointerId);
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!down || !down.onCoin) return;
  const now = performance.now();
  const dx = e.clientX - down.lastX, dy = e.clientY - down.lastY;
  const dts = Math.max(1, now - down.lastT) / 1000;
  const k = 4.2 / window.innerWidth * 1.2;
  S.yaw += dx * k * 1.6;
  S.flip += dy * k * 1.6;
  S.yawVel = (dx * k * 1.6) / dts;
  S.flipVel = (dy * k * 1.6) / dts;
  down.lastX = e.clientX; down.lastY = e.clientY; down.lastT = now;
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 320;
  const wasCoin = down.onCoin;
  S.dragging = false;
  // let a flick carry on, clamped
  S.flipVel = THREE.MathUtils.clamp(S.flipVel, -28, 28);
  S.yawVel = THREE.MathUtils.clamp(S.yawVel, -28, 28);
  if (Math.abs(S.flipVel) > 6) haptic(6);
  down = null;
  if (moved < 8 && quick) {
    if (wasCoin && S.mode === 'presented') openDetail();
    else if (S.mode === 'detail') { /* taps on the coin in detail do nothing */ }
    else if (S.mode === 'rest' || (S.mode === 'presented' && inHandZone(e))) toss();
  }
});
canvas.addEventListener('pointercancel', () => { S.dragging = false; down = null; });

// Allow tapping the caption under the presented coin to open details
$('caption').addEventListener('click', (e) => {
  if (S.mode === 'presented') {
    e.stopPropagation();
    openDetail();
  }
});

// Allow spinning the 3D coin horizontally in detail view without blocking vertical scroll
let spDrag = null;
$('detail-spacer').addEventListener('pointerdown', (e) => {
  if (S.mode !== 'detail') return;
  spDrag = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastT: performance.now(), horiz: false };
});
$('detail-spacer').addEventListener('pointermove', (e) => {
  if (!spDrag || S.mode !== 'detail') return;
  const dx = e.clientX - spDrag.lastX;
  if (!spDrag.horiz && Math.abs(e.clientX - spDrag.x) > 10 && Math.abs(e.clientX - spDrag.x) > Math.abs(e.clientY - spDrag.y)) {
    spDrag.horiz = true;
    S.dragging = true;
  }
  if (spDrag.horiz) {
    const now = performance.now();
    const dts = Math.max(1, now - spDrag.lastT) / 1000;
    const k = (4.2 / window.innerWidth) * 1.8;
    S.yaw += dx * k;
    S.yawVel = (dx * k) / dts;
    spDrag.lastX = e.clientX;
    spDrag.lastT = now;
  }
});
const endSpDrag = () => {
  if (spDrag?.horiz) {
    S.dragging = false;
    S.yawVel = THREE.MathUtils.clamp(S.yawVel, -20, 20);
  }
  spDrag = null;
};
$('detail-spacer').addEventListener('pointerup', endSpDrag);
$('detail-spacer').addEventListener('pointercancel', endSpDrag);

// ---------- boot ----------
async function boot() {
  buildProgress();
  fit();
  window.addEventListener('resize', fit);
  const startDef = COINS.find((c) => c.start) || COINS[0];
  const [first] = await Promise.all([createCoin(startDef, renderer), loadHand()]);
  first.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  setCoin(first, startDef);
  seen.add(startDef.id);
  updateProgress();
  setTint(startDef);
  fit();
  S.mode = 'rest';
  prepareNext();
  renderer.compile(scene, camera);
  requestAnimationFrame(() => $('loader').classList.add('done'));
  frame();
}
boot();

async function showCoin(id, mode = 'presented', face = 0) {
  const def = COINS.find((c) => c.id === id);
  if (!def) return;
  const g = await createCoin(def, renderer);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  setCoin(g, def);
  seen.add(def.id);
  updateProgress();
  setTint(def);
  S.mode = mode;
  S.flip = 0; S.flipVel = 0;
  S.yaw = face ? Math.PI : 0; S.yawVel = 0;
  S.detailBlend = mode === 'detail' ? 1 : 0;
  $('hint').classList.toggle('gone', mode !== 'rest');
  if (mode === 'presented') showCaption(); else hideCaption();
  if (mode === 'detail') openDetail();
}

// debug hooks for automated visual checks
window.__tot = { S, COINS, toss, openDetail, closeDetail, showCoin, get current() { return current; } };
