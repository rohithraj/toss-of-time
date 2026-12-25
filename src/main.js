import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCoin, disposeCoin, makeGhosts, disposeGhosts, coinTextures } from './coin.js';
import { sound, haptic } from './audio.js';
import { COINS } from './data/index.js';
import { POCKET_PRESETS, evaluatePocket } from './data/pocket.js';
import { mountIndexSheet } from './indexSheet.js';
import { loadStats, saveStats, recordToss, getEdgeHall, formatLedgerWhisper } from './stats.js';
import { openEdgeCertificateModal } from './edgeCert.js';
import { ROOT } from './paths.js';
import './style.css';

/* ------------------------------------------------------------------ *
 *  Toss of Time
 *  One coin, one hand, twenty-one centuries.
 * ------------------------------------------------------------------ */

// optional data (tolerate it being absent while content is being written)
const annMods = import.meta.glob('./data/annotations.json', { eager: true });
const ANN = Object.values(annMods)[0]?.default || {};

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);
const lowQ = params.get('q') === 'low';
const SWAP_FX = ['real', 'glint', 'ripple'].includes(params.get('swap')) ? params.get('swap') : 'glint';
const FORCE_EDGE = params.get('edge') === '1';
const BASE = ROOT;

// ---------- persistence (sanitized against malformed localStorage) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const validIds = new Set(COINS.map((c) => c.id));
const stats = loadStats();
const rawSeen = store.get('tot-seen', []);
const collected = new Set(Array.isArray(rawSeen) ? rawSeen.filter((id) => validIds.has(id)) : []);
let shuffle = params.get('shuffle') === '1';

// ---------- renderer / scene (adaptive for all phones & browsers) ----------
const lowMem = (navigator.deviceMemory || 8) <= 2 || (navigator.hardwareConcurrency || 8) <= 2;
const isPhone = window.innerWidth < 768;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowQ && !lowMem, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(lowQ ? 1 : Math.min(window.devicePixelRatio || 1, lowMem ? 1.5 : 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !lowQ && !lowMem;
renderer.shadowMap.type = THREE.PCFShadowMap;

canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); contextLost = true; }, false);
canvas.addEventListener('webglcontextrestored', () => { contextLost = false; lastT = 0; renderer.render(scene, camera); }, false);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new RoomEnvironment();
scene.environment = pmrem.fromScene(envScene, 0.035).texture;
envScene.dispose();
pmrem.dispose();
scene.environmentIntensity = 0.95;

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

const key = new THREE.DirectionalLight(0xfff6ea, 1.55);
key.position.set(-2.4, 4.2, 4.0);
key.castShadow = true;
const shadowRes = isPhone || lowMem ? 1024 : 2048;
key.shadow.mapSize.set(shadowRes, shadowRes);
key.shadow.camera.left = -2.5; key.shadow.camera.right = 2.5;
key.shadow.camera.top = 2.5; key.shadow.camera.bottom = -4.5;
key.shadow.camera.near = 0.5; key.shadow.camera.far = 14;
key.shadow.radius = 5;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key);
scene.add(key.target);
const rimLight = new THREE.DirectionalLight(0xe9f0ff, 0.6);
rimLight.position.set(3, 1.5, -2);
scene.add(rimLight);
const fillLight = new THREE.DirectionalLight(0xf8f2e8, 0.35);
fillLight.position.set(2.2, -1.8, 3.2);
scene.add(fillLight);

// ---------- layout (world units: coin diameter = 1) ----------
const layout = { halfH: 2.6, halfW: 1.2, restY: -1.6, detailY: 1.6, detailScale: 0.8, wpp: 0.01, heroCy: 200, heroR: 80 };

function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dW = 1.16 / (t * camera.aspect);
  const dH = 2.55 / t;
  const d = Math.max(dW, dH);
  camera.position.set(0, 0, d);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  layout.halfH = d * t;
  layout.halfW = layout.halfH * camera.aspect;
  layout.wpp = (2 * layout.halfH) / h;
  layout.restY = -layout.halfH + 1.08;
  // detail hero: coin ~42% of the width (capped), leaving gutters for the callouts
  const safeT = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t-px')) || 0;
  const r = Math.min(w * 0.21, 148, h * 0.165);
  layout.heroR = r;
  layout.heroCy = safeT + 70 + r + 36;
  layout.detailScale = (2 * r) * layout.wpp;
  layout.detailY = layout.halfH - layout.heroCy * layout.wpp;
  $('detail-spacer').style.height = `${layout.heroCy + r + 44}px`;
  const halo = $('hero-halo');
  if (halo) {
    halo.style.top = `${layout.heroCy}px`;
    halo.style.width = halo.style.height = `${Math.round(r * 2.5)}px`;
  }
  // Place coin info at the optical center between the 21-coin dock and the coin's top rim
  const dockBottom = $('dock').getBoundingClientRect().bottom || 130;
  const coinTop = toScreen(0, layout.restY + 0.34, 0.25).y;
  const span = Math.max(160, coinTop - dockBottom);
  $('caption').style.top = `${Math.round(dockBottom + span * 0.56)}px`;
  const epi = $('epigraph');
  if (epi) epi.style.top = `${Math.round(dockBottom + Math.max(14, span * 0.11))}px`;
  if (hand) placeHand();
  buildDock();
}

const _v = new THREE.Vector3();
function toScreen(x, y, z) {
  _v.set(x, y, z).project(camera);
  return { x: ((_v.x + 1) / 2) * window.innerWidth, y: ((1 - _v.y) / 2) * window.innerHeight };
}

// ---------- the coin ----------
const pivot = new THREE.Group();   // the visible coin's transform
scene.add(pivot);
let coin = null, ghosts = [];      // current coin + its motion-blur ghosts
let current = null;                // coin definition on screen
let next = null;                   // { def, group, ghosts, ready }

function attachCoin(group, gh, def) {
  if (coin) { pivot.remove(coin); disposeCoin(coin); }
  for (const g of ghosts) scene.remove(g);
  disposeGhosts(ghosts);
  coin = group; ghosts = gh; current = def;
  coin.visible = true;
  pivot.add(coin);
  for (const g of ghosts) scene.add(g);
}

async function buildCoin(def) {
  const g = await createCoin(def, renderer);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  const gh = makeGhosts(g, 4);
  // upload textures + compile programs now, so the first frame it is seen costs nothing
  for (const t of coinTextures(g)) renderer.initTexture(t);
  try {
    await renderer.compileAsync(g, camera, scene);
    for (const x of gh) { x.visible = true; await renderer.compileAsync(x, camera, scene); x.visible = false; }
  } catch { /* compileAsync unsupported: fine */ }
  return { def, group: g, ghosts: gh, ready: true };
}

// ---------- the hand ----------
let hand = null, thumb = null, handInfo = null;
const handGroup = new THREE.Group();
scene.add(handGroup);
const restLocal = new THREE.Object3D(); // coinRest in hand space
const handOrigin = { value: new THREE.Vector3() };

// white Carrara marble: polished, faintly translucent, with soft grey veining
const marble = new THREE.MeshPhysicalMaterial({
  color: 0xefece6, roughness: 0.30, metalness: 0,
  clearcoat: 0.55, clearcoatRoughness: 0.16,
  sheen: 0.35, sheenColor: new THREE.Color(0xfff5e8), sheenRoughness: 0.5,
  envMapIntensity: 0.58,
});
marble.onBeforeCompile = (sh) => {
  sh.uniforms.uOrigin = handOrigin;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vMPos;\nuniform vec3 uOrigin;')
    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvMPos = (modelMatrix * vec4(transformed, 1.0)).xyz - uOrigin;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vMPos;
float mh(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float mn(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mh(i), mh(i + vec3(1,0,0)), f.x), mix(mh(i + vec3(0,1,0)), mh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(mh(i + vec3(0,0,1)), mh(i + vec3(1,0,1)), f.x), mix(mh(i + vec3(0,1,1)), mh(i + vec3(1,1,1)), f.x), f.y), f.z); }
float mf(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * mn(p); p *= 2.03; a *= 0.5; } return s; }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 p = vMPos * 2.1;
    float turb = mf(p * 1.15);
    float cloud = smoothstep(0.32, 0.78, mf(p * 0.65 + 3.1));
    float w1 = abs(sin(p.x * 1.5 + p.y * 0.85 - p.z * 0.55 + turb * 6.2));
    float w2 = abs(sin(p.y * 2.7 - p.x * 0.7 - p.z * 1.1 + mf(p * 2.4 + 7.0) * 6.8));
    float vein = (1.0 - smoothstep(0.0, 0.095, w1)) * 0.42 + (1.0 - smoothstep(0.0, 0.038, w2)) * 0.24;
    vec3 coolGrey = vec3(0.34, 0.36, 0.40);
    vec3 warmVein = vec3(0.28, 0.29, 0.32);
    diffuseColor.rgb = mix(diffuseColor.rgb, coolGrey, cloud * 0.14);
    diffuseColor.rgb = mix(diffuseColor.rgb, warmVein, clamp(vein, 0.0, 0.58));
    diffuseColor.rgb *= 0.96 + 0.05 * mf(p * 6.5);
  }`);
};

const HAND_SCALE = 1.38;
// Coin bottom sits at h = -0.03 along coin normal n = (0, sin 60°, cos 60°).
// Scaling `hand` around [0,0,0] moves contact to -0.03 * HAND_SCALE; shifting along +n restores flush contact.
const HAND_CONTACT_SHIFT = 0.03 * (HAND_SCALE - 1);

async function loadHand() {
  try {
    const gltf = await new GLTFLoader().loadAsync(`${BASE}models/hand.glb`);
    hand = gltf.scene;
    hand.traverse((o) => {
      if (o.isMesh) {
        o.material = marble;
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    thumb = hand.getObjectByName('thumb');
    const cr = hand.getObjectByName('coinRest');
    try { handInfo = await (await fetch(`${BASE}models/hand.json`)).json(); } catch { handInfo = null; }
    if (cr) {
      cr.updateWorldMatrix(true, false);
      // coinRest relative to the hand root
      const m = new THREE.Matrix4().copy(hand.matrixWorld).invert().multiply(cr.matrixWorld);
      m.decompose(restLocal.position, restLocal.quaternion, new THREE.Vector3());
    } else if (handInfo?.coinRest) {
      restLocal.position.fromArray(handInfo.coinRest.position);
      restLocal.quaternion.fromArray(handInfo.coinRest.quaternion);
    }
    if (thumb) thumb.userData.base = thumb.quaternion.clone();
    hand.scale.setScalar(HAND_SCALE);
    hand.position.set(0, HAND_CONTACT_SHIFT * 0.8660254, HAND_CONTACT_SHIFT * 0.5);
    handGroup.add(hand);
    placeHand();
  } catch (e) {
    console.warn('hand model unavailable', e);
    hand = null;
    restLocal.quaternion.setFromEuler(new THREE.Euler(-1.05, 0, 0));
  }
}

const handBase = new THREE.Vector3();
function placeHand() { handBase.set(0.0, layout.restY, 0.25); }

// ---------- math helpers ----------
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const qx = (a, q = new THREE.Quaternion()) => q.setFromAxisAngle(X, a);
const qy = (a, q = new THREE.Quaternion()) => q.setFromAxisAngle(Y, a);
const qz = (a, q = new THREE.Quaternion()) => q.setFromAxisAngle(Z, a);
const ease = (u) => u * u * (3 - 2 * u);
function damp(x, v, target, k, c, dt) {
  const a = -k * (x - target) - c * v;
  v += a * dt;
  x += v * dt;
  return [x, v];
}

// world pose of the coin resting in the hand (face 0 = heads/obverse up, 1 = tails/reverse up)
const _m = new THREE.Matrix4(), _s = new THREE.Vector3();
function restPose(outPos, outQuat) {
  handGroup.updateMatrixWorld(true);
  restLocal.updateMatrix();
  _m.multiplyMatrices(handGroup.matrixWorld, restLocal.matrix);
  _m.decompose(outPos, outQuat, _s);
}
const restTilt = () => new THREE.Euler().setFromQuaternion(restLocal.quaternion, 'XYZ').x;

function landedPose(outPos, outQuat, face, edge) {
  restPose(outPos, outQuat);
  if (edge) {
    // standing on its rim, facing the viewer
    outQuat.multiply(qx(-restTilt()));
    outPos.y += 0.44;
    outPos.z += 0.04;
  } else if (face) {
    outQuat.multiply(qy(Math.PI));
  }
}

// ---------- state ----------
const S = {
  mode: 'loading',   // rest | windup | flight | detail | gallery
  t: 0,
  f: null,
  face: 0, edge: false,
  wob: 0, wobVel: 0,               // catch wobble
  handY: 0, handVel: 0,            // hand give
  detailBlend: 0,
  dYaw: 0, dYawVel: 0, dFace: 0, dragging: false,
  intro: 0,                        // coin turning into view (from the gallery)
  scrollPx: 0,
  calloutA: 0,
  detailFrom: 'home',
};

// ---------- coin order ----------
const byId = (id) => COINS.find((c) => c.id === id);
let shuffleBag = [];
function pickNext(from) {
  if (shuffle) {
    if (!shuffleBag.length) shuffleBag = COINS.filter((c) => c !== from).sort(() => Math.random() - 0.5);
    let d = shuffleBag.pop();
    if (d === from) d = shuffleBag.pop() || COINS.find((c) => c !== from);
    return d;
  }
  // present -> past: 21, 20, ... 1, then back to the present
  const i = COINS.indexOf(from);
  return COINS[(i - 1 + COINS.length) % COINS.length];
}

let prepToken = 0;
let pendingToss = null;
async function prepareNext(def) {
  const d = def || pickNext(current);
  if (next && next.def === d) return next;
  const tok = ++prepToken;
  if (next?.group) { disposeCoin(next.group); disposeGhosts(next.ghosts); }
  next = { def: d, ready: false };
  updateHint();
  const built = await buildCoin(d);
  if (tok !== prepToken) { disposeCoin(built.group); disposeGhosts(built.ghosts); return null; }
  next = built;
  if (pendingToss) { const p = pendingToss; pendingToss = null; toss(p); }
  return next;
}

// ---------- tossing ----------
const restPos = new THREE.Vector3(), restQuat = new THREE.Quaternion();
const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion();

let sessionTosses = 0;
let eraTimer = 0;

function cancelEraSound() {
  clearTimeout(eraTimer);
  eraTimer = 0;
  sound.stopEra(0.18);
}

function toss(power = 1) {
  sound.unlock();
  if (S.mode !== 'rest' || S.detailBlend > 0.05) return;
  if (!next?.ready) { pendingToss = power; return; }
  cancelEraSound();
  S.mode = 'windup';
  S.t = 0;
  S.power = THREE.MathUtils.clamp(power, 0.88, 1.12);
  sessionTosses++;
  document.body.classList.remove('pre-toss');
  document.body.classList.add('in-flight');
  thumbT = 0;
  hideCaption();
  hideHint();
  hideToast();
  canvas.setAttribute('aria-label', 'The coin is in the air');
}

const WINDUP = 0.085;
function launch() {
  S.mode = 'flight';
  S.t = 0;
  landedPose(curPos, curQuat, S.face, S.edge);
  restPose(restPos, restQuat);
  const edge = FORCE_EDGE || Math.random() < 1 / 6000;
  const face = Math.random() < 0.5 ? 0 : 1;   // a true coin: heads or tails, 50/50
  const g = 17.5;
  const apexY = Math.min(layout.halfH - 1.18, restPos.y + 3.35 * S.power);
  const v0 = Math.sqrt(2 * g * (apexY - curPos.y));
  const T = (2 * v0) / g;
  const revs = Math.max(4, Math.round(5.4 * T));
  // start continuously from whatever pose the coin is resting in (heads, tails, or edge)
  const theta0 = S.edge ? -restTilt() : S.face ? -Math.PI : 0;
  const phi0 = S.edge ? 0 : S.face ? Math.PI : 0;
  const phi1 = face && !edge ? Math.PI : 0;
  let theta1 = -revs * Math.PI * 2;
  if (edge) theta1 -= restTilt();            // rest * qx(-tilt) faces the viewer
  else if (face) theta1 -= Math.PI;
  S.f = {
    p0: curPos.clone(), q0: restQuat.clone(), g, v0, T, theta0, theta1, phi0, phi1, face, edge,
    driftX: (Math.random() - 0.5) * 0.22, swapped: false, prevDot: null,
    precess: (Math.random() - 0.5) * 0.45, tau: 0, swapTau: Infinity,
  };
  sound.flick(current?.metal);
  haptic(12);
  S.handVel -= 1.1; // recoil
}

// thumb: wind-up, snap, damped return
let thumbT = -1;
function updateThumb(dt) {
  if (!thumb || thumbT < 0) return;
  thumbT += dt;
  const axis = handInfo?.thumb?.flickAxis ? new THREE.Vector3(...handInfo.thumb.flickAxis).normalize() : X;
  const ang = handInfo?.thumb?.flickAngle ?? 0.52;
  let a;
  if (thumbT < WINDUP) a = -0.22 * ease(thumbT / WINDUP);
  else if (thumbT < WINDUP + 0.06) a = -0.22 + 1.22 * Math.sin(((thumbT - WINDUP) / 0.06) * Math.PI / 2);
  else {
    const u = thumbT - WINDUP - 0.06;
    a = Math.exp(-u * 6.5) * Math.cos(u * 8.5);
    if (u > 1.4) { a = 0; thumbT = -1; }
  }
  thumb.quaternion.copy(thumb.userData.base).multiply(tmpQ.setFromAxisAngle(axis, ang * a));
}

// sub-frame pose of the coin in flight at simulated time tau
const _p = new THREE.Vector3();
function flightPose(f, tau, outPos, outQuat) {
  const u = Math.min(1, tau / f.T);
  restPose(restPos, restQuat);  // the hand moves; land exactly where it is now
  const y = f.p0.y + f.v0 * tau - 0.5 * f.g * tau * tau;
  const arc = Math.sin(u * Math.PI);
  outPos.set(f.p0.x + f.driftX * arc, y, f.p0.z + arc * 0.75);
  // blend the very end onto the live rest point (hand dip)
  const k = Math.pow(u, 6);
  outPos.x += (restPos.x - f.p0.x) * k;
  outPos.y += (restPos.y - f.p0.y) * k;
  outPos.z += (restPos.z - f.p0.z) * k;
  if (f.edge) { outPos.y += 0.44 * k; outPos.z += 0.04 * k; }
  // constant spin (a real flick), with a whisper of precession mid-air
  const theta = f.theta0 + (f.theta1 - f.theta0) * u;
  const phi = f.phi0 + (f.phi1 - f.phi0) * ease(u);
  const prec = f.precess * arc;
  outQuat.copy(restQuat).multiply(qz(prec, tmpQ2)).multiply(qx(theta, tmpQ)).multiply(qz(phi, tmpQ2));
}

// ---------- FX at the moment of the swap ----------
function starTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,250,235,1)');
  grd.addColorStop(0.12, 'rgba(246,214,140,0.9)');
  grd.addColorStop(0.4, 'rgba(214,170,80,0.18)');
  grd.addColorStop(1, 'rgba(214,170,80,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[128, 5], [5, 128]]) {
    const lg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    lg.addColorStop(0, 'rgba(255,240,200,0.95)');
    lg.addColorStop(1, 'rgba(230,180,90,0)');
    g.fillStyle = lg;
    g.fillRect(64 - w / 2, 64 - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTexture(), transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
glint.renderOrder = 10;
glint.visible = false;
scene.add(glint);

const ring = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 }, uW: { value: 0.05 }, uColor: { value: new THREE.Color(0xc9a45c) } },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uA, uW; uniform vec3 uColor;
      void main(){ float d = length(vUv - 0.5) * 2.0;
        float r = exp(-pow((d - 0.86) / uW, 2.0)) + 0.45 * exp(-pow((d - 0.7) / (uW * 2.2), 2.0));
        float glow = (1.0 - smoothstep(0.0, 0.9, d)) * 0.10;
        gl_FragColor = vec4(uColor, (r + glow) * uA); }`,
  })
);
ring.renderOrder = 9;
ring.visible = false;
scene.add(ring);

let fxT = -1;
const fxAt = new THREE.Vector3();
function triggerSwapFx(at) {
  fxAt.copy(at);
  fxT = 0;
}
function updateFx(dt) {
  const glow = (m, k) => coin?.traverse((o) => {
    if (o.isMesh && o.material.emissive) { o.material.emissive.setRGB(1, 0.86, 0.62).multiplyScalar(k); }
  });
  if (fxT < 0) return;
  fxT += dt;
  if (SWAP_FX === 'glint') {
    const u = fxT / 0.42;
    const a = u < 0.25 ? ease(u / 0.25) : 1 - ease(Math.min(1, (u - 0.25) / 0.75));
    glint.visible = u < 1;
    glint.material.opacity = a;
    glint.material.rotation = 0.2 + fxT * 1.4;
    glint.position.copy(pivot.position).add(_p.set(0.34, 0.14, 0.3));
    glint.scale.setScalar(0.28 + 0.64 * a);
    glow(coin, 0.24 * a);
    if (u >= 1) { fxT = -1; glow(coin, 0); }
  } else if (SWAP_FX === 'ripple') {
    const u = fxT / 0.92;
    const a = (1 - ease(Math.min(1, u))) * Math.min(1, u * 8);
    ring.visible = u < 1;
    ring.position.copy(fxAt);
    ring.quaternion.copy(camera.quaternion);
    ring.scale.setScalar(1.0 + 3.2 * (1 - Math.pow(1 - Math.min(1, u), 3)));
    ring.material.uniforms.uA.value = 0.58 * a;
    ring.material.uniforms.uW.value = 0.032 + 0.038 * u;
    glow(coin, 0.42 * Math.max(0, 1 - u * 2.5));
    if (u >= 1) { fxT = -1; glow(coin, 0); }
  } else {
    fxT = -1;
  }
}

// ---------- per-frame ----------
let lastT = 0, elapsed = 0, contextLost = false, slowFrames = 0, steppedDown = false, manualLoop = false;
document.addEventListener('visibilitychange', () => { if (!document.hidden) lastT = 0; });

function tick(dtRaw) {
  elapsed += dtRaw;
  const steps = 4;
  for (let i = 0; i < steps; i++) step(dtRaw / steps);
  updateThumb(dtRaw);
  updateFx(dtRaw);
  updateGhosts(dtRaw);
  if (S.mode === 'detail' || S.detailBlend > 0.01) updateCallouts(dtRaw);
  if (S.mode === 'gallery' && performance.now() - galleryAt > 700) return;
  renderer.render(scene, camera);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (manualLoop || document.hidden || contextLost) return;
  const deltaMs = lastT ? now - lastT : 16.67;
  const dtRaw = Math.min(deltaMs / 1000, 1 / 20);
  lastT = now;
  // Adaptive safeguard: if a weak mobile GPU stays under ~30fps, lower DPR & shadow cost automatically
  if (!lowQ && !steppedDown && S.mode === 'flight') {
    if (deltaMs > 34) {
      if (++slowFrames >= 18) {
        steppedDown = true;
        renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1.25));
        renderer.shadowMap.enabled = false;
      }
    } else {
      slowFrames = Math.max(0, slowFrames - 1);
    }
  }
  tick(dtRaw);
}

const curPos = new THREE.Vector3(), curQuat = new THREE.Quaternion();
const heroPos = new THREE.Vector3(), heroQuat = new THREE.Quaternion();

function step(dt) {
  S.t += dt;
  // hand: a soft spring for recoil and catch, and a breath of life at rest
  [S.handY, S.handVel] = damp(S.handY, S.handVel, 0, 140, 13, dt);
  const breath = reduceMotion ? 0 : Math.sin(elapsed * 1.1) * 0.006;
  const eb = ease(S.detailBlend);
  handGroup.position.set(handBase.x, handBase.y + S.handY + breath - eb * 2.4, handBase.z);
  handOrigin.value.copy(handGroup.position);

  if (S.mode === 'windup') {
    landedPose(curPos, curQuat, S.face, S.edge);
    pivot.position.copy(curPos);
    pivot.quaternion.copy(curQuat);
    S.handVel -= dt * 9; // the hand loads, ever so slightly
    if (S.t >= WINDUP) launch();
    return;
  }
  if (S.mode === 'flight') { flightStep(dt); return; }

  // rest / detail / gallery: blend between the coin in the hand and the hero position
  const target = S.mode === 'detail' || S.mode === 'gallery' ? 1 : 0;
  const rate = target ? 3.6 : 4.2;
  S.detailBlend += (target - S.detailBlend) * Math.min(1, dt * rate);
  if (Math.abs(target - S.detailBlend) < 0.0005) S.detailBlend = target;
  const b = ease(S.detailBlend);

  // catch wobble
  [S.wob, S.wobVel] = damp(S.wob, S.wobVel, 0, 420, 9, dt);
  landedPose(curPos, curQuat, S.face, S.edge);
  if (S.wob) curQuat.multiply(qx(S.wob, tmpQ));
  if (S.edge) curQuat.multiply(qy(Math.sin(elapsed * 2.2) * 0.04, tmpQ));

  // detail: yaw spring toward the chosen face (obverse 0 / reverse PI)
  if (!S.dragging) [S.dYaw, S.dYawVel] = damp(S.dYaw, S.dYawVel, S.dFace * Math.PI, 60, 11, dt);
  S.intro += (1 - S.intro) * Math.min(1, dt * 3.2);
  heroPos.set(0, layout.detailY + S.scrollPx * layout.wpp, 0);
  heroQuat.copy(qy(S.dYaw - (1 - S.intro) * 1.25)).multiply(qx(reduceMotion ? 0 : Math.sin(elapsed * 0.8) * 0.025, tmpQ));

  pivot.position.lerpVectors(curPos, heroPos, b);
  pivot.position.z += Math.sin(b * Math.PI) * 0.6; // lifts toward you on the way up
  pivot.quaternion.slerpQuaternions(curQuat, heroQuat, b);
  pivot.scale.setScalar(1 + (layout.detailScale - 1) * b);

  // in detail view, rake the key light across the relief and tame bright metals so engraving pops
  const pale = current && ['steel', 'nickel', 'silver'].includes(current.metal);
  key.position.set(-2.4 - 1.45 * b, 4.2 - 1.15 * b, 4.0 - 1.85 * b);
  renderer.toneMappingExposure = 1.05 - (pale ? 0.14 : 0.05) * b;
  scene.environmentIntensity = 0.95 - (pale ? 0.18 : 0.07) * b;
}

function flightStep(dt) {
  const f = S.f;
  // a touch of hang-time at the apex (not in the pure-realism variant)
  const warp = SWAP_FX === 'real' ? 0 : SWAP_FX === 'ripple' ? 0.3 : 0.2;
  const rate = 1 - warp * Math.exp(-Math.pow((f.tau - f.T / 2) / 0.16, 2));
  f.tau += dt * rate;
  const tau = Math.min(f.tau, f.T);
  flightPose(f, tau, curPos, curQuat);
  pivot.position.copy(curPos);
  pivot.quaternion.copy(curQuat);
  pivot.scale.setScalar(1);

  // swap at the instant the coin turns edge-on near the apex: one face leaves, another arrives
  const n = _p.copy(Z).applyQuaternion(curQuat);
  const toCam = _v.copy(camera.position).sub(curPos).normalize();
  const dot = n.dot(toCam);
  if (!f.swapped && tau > f.T * 0.4 && f.prevDot !== null && (dot === 0 || Math.sign(dot) !== Math.sign(f.prevDot))) {
    f.swapped = true;
    f.swapTau = tau;
    swapCoin();
    triggerSwapFx(curPos);
  }
  f.prevDot = dot;

  if (f.tau >= f.T) land();
}

let oldCoin = null; // the coin that left, kept until landing so its ghosts can finish
function swapCoin() {
  oldCoin = { group: coin, ghosts };
  pivot.remove(coin);
  coin = next.group; ghosts = next.ghosts; current = next.def;
  coin.visible = true;
  pivot.add(coin);
  for (const g of ghosts) scene.add(g);
  next = null;
  setTint(current);
}

function land() {
  const f = S.f;
  if (!f.swapped) { f.swapped = true; swapCoin(); }
  S.face = f.face; S.edge = f.edge;
  S.mode = 'rest';
  S.t = 0;
  document.body.classList.remove('in-flight');
  S.wob = 0; S.wobVel = f.edge ? 2.5 : 5.5;
  S.handVel -= 1.9;  // the hand gives with the catch
  sound.catch(current?.metal);
  haptic([8, 30, 6]);
  clearTimeout(eraTimer);
  const landedCentury = current?.century;
  eraTimer = setTimeout(() => {
    if (S.mode === 'rest') sound.era(landedCentury);
  }, 260);
  if (oldCoin) {
    for (const g of oldCoin.ghosts) scene.remove(g);
    disposeCoin(oldCoin.group);
    disposeGhosts(oldCoin.ghosts);
    oldCoin = null;
  }
  setTimeout(onLanded, 380);
}

// motion blur: ghosts sit a few milliseconds behind the coin, sharing its path
function updateGhosts() {
  const all = [...ghosts, ...(oldCoin ? oldCoin.ghosts : [])];
  for (const g of all) g.visible = false;
  if (S.mode !== 'flight' || lowQ) return;
  const f = S.f;
  const fadeIn = Math.min(1, f.tau / 0.06), fadeOut = Math.min(1, (f.T - f.tau) / 0.05);
  const k = Math.max(0, Math.min(fadeIn, fadeOut));
  const shutter = 1 / 180;
  const ops = [0.30, 0.19, 0.11, 0.05];
  for (let i = 0; i < ops.length; i++) {
    const tau = Math.max(0, f.tau - (i + 1) * shutter);
    const set = oldCoin && tau < f.swapTau ? oldCoin.ghosts : ghosts;
    const g = set[i];
    if (!g) continue;
    flightPose(f, tau, g.position, g.quaternion);
    g.visible = k > 0.01;
    g.traverse((o) => { if (o.isMesh) o.material.opacity = ops[i] * k; });
  }
}

// ---------- caption / hint / toast ----------
const ORD = (n) => `${n}${(n % 100 > 10 && n % 100 < 14) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`;
function centuryLabel(def) { return def.centuryLabel || `${ORD(def.century)} century`; }
const faceWord = () => (S.edge ? 'On its edge' : S.face ? 'Tails' : 'Heads');

function showCaption() {
  const d = current;
  $('cap-deva').textContent = d.centuryNumeralDevanagari || '';
  $('cap-label').textContent = centuryLabel(d);
  $('cap-face').textContent = sessionTosses ? faceWord() : '';
  $('cap-title').textContent = d.title;
  $('cap-sub').textContent = [d.dynasty, d.ruler].filter(Boolean).join(' · ');
  $('caption').classList.toggle('edge', S.edge);
  const claimBtn = $('edge-claim-btn');
  if (claimBtn) claimBtn.hidden = !(S.edge && sessionTosses > 0);
  $('caption').classList.add('show');
}
function hideCaption() { $('caption').classList.remove('show'); }
$('edge-claim-btn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!current) return;
  openEdgeCertificateModal(current, {
    centuryLabel: centuryLabel(current),
    onSaved: () => updateGalleryLedger(),
  });
});

function updateHint() {
  if (!next?.def) return;
  $('hint-next').textContent = `${centuryLabel(next.def)}`;
}
function showHint() {
  if (sessionTosses !== 1 || S.mode !== 'rest') { hideHint(); return; }
  updateHint();
  $('hint').classList.add('show');
}
function hideHint() { $('hint').classList.remove('show'); }
$('hint').addEventListener('click', (e) => {
  e.stopPropagation();
  if (S.mode === 'rest') toss(1);
});

let toastTimer = 0;
function toast(html, ms = 6500) {
  const el = $('toast');
  el.innerHTML = html;
  el.classList.add('show');
  document.body.classList.add('has-toast');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { $('toast').classList.remove('show'); document.body.classList.remove('has-toast'); }
$('toast').addEventListener('click', hideToast);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtText(s) {
  return escapeHtml(s).replace(/₹/g, '<span class="rupee">₹</span>');
}

function buildUrl(coinId, view) {
  const u = new URL(location.href);
  if (coinId) u.searchParams.set('coin', coinId); else u.searchParams.delete('coin');
  if (view === 'detail') u.searchParams.set('view', 'detail'); else u.searchParams.delete('view');
  return u.pathname + (u.search ? u.search : '');
}

function setTint(def) {
  const t = def?.tint || '#F1EEE8';
  document.documentElement.style.setProperty('--tint', t);
  document.querySelector('meta[name="theme-color"]').setAttribute('content', t);
}

function onLanded() {
  // tally + probability trivia
  const side = recordToss(stats, { face: S.face, edge: S.edge });
  collected.add(current.id);
  store.set('tot-seen', [...collected]);
  updateDock();
  history.replaceState({ v: 'home', coin: current.id }, '', buildUrl(current.id));
  if (S.edge) {
    toast(`<b>It landed on its edge.</b> A coin does this about once in 6,000 tosses (Murray &amp; Teare, 1993). Claim your Edge Certificate below.`, 10000);
  } else if (stats.tosses >= 10 && !stats.diaconis) {
    stats.diaconis = true;
    saveStats(stats);
    toast(`<b>Ten tosses: ${stats.heads} heads, ${stats.tails} tails.</b> A real flipped coin isn't quite fair: it lands on the side it started on about 51% of the time (Diaconis, Stanford, 2007; confirmed by 350,757 flips in 2023).`, 11000);
  } else if (stats.streak >= 4 && side < 2) {
    toast(`<b>${stats.streak} ${side ? 'tails' : 'heads'} in a row.</b> The odds of that streak: 1 in ${(2 ** stats.streak).toLocaleString()}. The next toss is still 50/50.`);
  }
  showCaption();
  showHint();
  canvas.setAttribute('aria-label', `${current.title}, ${centuryLabel(current)}, ${faceWord()}. Tap the coin to read about it, or flick up to toss again.`);
  prepareNext();
}

// ---------- time-travel pocket ----------
let pocketAmount = 500;
let pocketInit = false;
function renderPocket(coin = current) {
  const out = $('pocket-out');
  if (!out || !coin) return;
  const r = evaluatePocket(coin, pocketAmount);
  const refsHtml = r.crossRefs?.length
    ? `<div class="pocket-refs">${r.crossRefs.map((x) => `<div class="pocket-ref-row"><strong>${escapeHtml(x.era)}</strong><span>${fmtText(x.text)}</span></div>`).join('')}</div>`
    : '';
  out.innerHTML = `
    <p class="pocket-headline">${fmtText(r.headline)}</p>
    <p class="pocket-detail">${fmtText(r.detail)}</p>
    ${refsHtml}
    <p class="pocket-basis">${escapeHtml(r.basis)}</p>
    <p class="pocket-foot">${fmtText(r.footnote)}</p>
  `;
  const presets = $('pocket-presets');
  if (presets) {
    for (const b of presets.querySelectorAll('.pocket-pill')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.amount) === Math.round(pocketAmount)));
    }
  }
}
function ensurePocketUI() {
  if (pocketInit) return;
  const presets = $('pocket-presets');
  const input = $('pocket-amount');
  if (!presets || !input) return;
  pocketInit = true;
  presets.innerHTML = POCKET_PRESETS.map(
    (p) => `<button type="button" class="pocket-pill" data-amount="${p.amount}" aria-pressed="${p.amount === pocketAmount}" title="${escapeHtml(p.hint)}">${fmtText(p.label)}</button>`
  ).join('');
  presets.addEventListener('click', (e) => {
    const b = e.target.closest('.pocket-pill');
    if (!b) return;
    pocketAmount = Number(b.dataset.amount) || 500;
    input.value = String(pocketAmount);
    haptic(4);
    renderPocket();
  });
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v) && v >= 1) {
      pocketAmount = Math.min(100000000, v);
      renderPocket();
    }
  });
}

// ---------- detail ----------
const STORY_TITLES = { era: 'The era', significance: 'Why it matters', howToRead: 'How to read it', inUse: 'In circulation' };
const STRIKE_LABEL = { 'struck-rough': 'Hand-struck', plain: 'Plain edge', milled: 'Milled', 'security-edge': 'Security' };

function openDetail(opts = {}) {
  cancelEraSound();
  const d = current;
  S.detailFrom = opts.from || 'home';
  const detailUrl = buildUrl(d.id, 'detail');
  if (opts.replace) history.replaceState({ v: 'detail', coin: d.id }, '', detailUrl);
  else if (history.state?.v !== 'detail') history.pushState({ v: 'detail', coin: d.id }, '', detailUrl);
  const a = ANN[d.id] || {};
  $('d-deva').textContent = d.centuryDevanagari || '';
  $('d-label').textContent = centuryLabel(d);
  $('d-title').innerHTML = fmtText(d.title);
  $('d-ruler').textContent = [d.ruler, d.reign].filter(Boolean).join(', ');
  const g = a.glance || {};
  const rows = [
    ['Who', g.who || d.ruler],
    ['When', g.when || d.dateOfIssue],
    ['Why it matters', g.why],
    ['What it bought', g.bought],
  ].filter(([, v]) => v);
  $('d-glance').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${fmtText(v)}</dd></div>`).join('');
  ensurePocketUI();
  const pocketEl = $('d-pocket');
  if (pocketEl) pocketEl.open = false;
  renderPocket(d);
  const dyk = a.didYouKnow || '';
  $('d-dyk').hidden = !dyk;
  $('d-dyk-text').innerHTML = fmtText(dyk);
  const p = d.paragraphs || {};
  const sections = Object.keys(STORY_TITLES)
    .filter((k) => p[k])
    .map((k) => `<section><h3>${STORY_TITLES[k]}</h3><p>${fmtText(p[k])}</p></section>`).join('');
  $('d-story').hidden = !sections;
  $('d-story').open = false;
  $('d-story-body').innerHTML = sections;
  const specs = [
    ['Metal', cap(d.metal ?? '—')],
    ['Strike', STRIKE_LABEL[d.edge] || 'Hand-struck'],
    ['Diameter', d.diameterMm ? `${d.diameterMm} mm` : '—'],
    ['Weight', d.weightG ? `${d.weightG} g` : '—'],
  ];
  $('d-specs').innerHTML = specs.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('');
  $('d-collected').innerHTML = `<span>Collected ${collected.size} of 21</span><i>${COINS.map((c) => `<b class="${collected.has(c.id) ? 'on' : ''}${c === d ? ' now' : ''}"></b>`).join('')}</i>`;
  $('d-credit').textContent = d.credit || '';
  S.dFace = opts.from === 'gallery' ? 0 : (S.edge ? 0 : S.face);
  S.dYaw = S.dFace * Math.PI; S.dYawVel = 0;
  S.intro = opts.from === 'gallery' ? 0 : 1;
  if (opts.from === 'gallery') S.detailBlend = 1;
  buildCallouts();
  syncFaceToggle();
  $('detail-scroll').scrollTop = 0;
  S.scrollPx = 0;
  $('detail').classList.add('open');
  $('detail').setAttribute('aria-hidden', 'false');
  document.body.classList.add('in-detail');
  hideCaption();
  hideHint();
  hideToast();
  S.mode = 'detail';
  sound.tap();
  haptic(5);
}
function cap(s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }

function closeDetailUI() {
  if (S.mode !== 'detail') return;
  $('detail').classList.remove('open');
  $('detail').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('in-detail');
  S.calloutA = 0;
  $('callouts').style.opacity = 0;
  if (S.detailFrom === 'gallery') {
    S.mode = 'gallery';
    showGalleryUI();
    return;
  }
  S.mode = 'rest';
  // return the coin to the hand showing whichever face the reader left up
  if (!S.edge) S.face = S.dFace;
  setTimeout(() => { if (S.mode === 'rest') { showCaption(); showHint(); } }, 650);
}
$('detail-close').addEventListener('click', (e) => {
  e.stopPropagation();
  if (history.state?.v === 'detail' && !S.deepDetail) history.back();
  else {
    S.deepDetail = false;
    history.replaceState({ v: 'home', coin: current?.id }, '', buildUrl(current?.id));
    closeDetailUI();
  }
});

// shareable coin link
$('share-btn').addEventListener('click', async (e) => {
  e.stopPropagation();
  const d = current;
  if (!d) return;
  const su = new URL(buildUrl(d.id, 'detail'), location.origin);
  su.searchParams.delete('q');
  su.searchParams.delete('edge');
  const shareUrl = su.href;
  const title = `${d.title} (${centuryLabel(d)}) — Toss of Time`;
  const text = `${d.title}, ${centuryLabel(d)}. Toss a coin to travel back in time through 21 centuries of Indian history.`;
  haptic(5);
  if (navigator.share) {
    try { await navigator.share({ title, text, url: shareUrl }); return; } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(shareUrl);
    toast(`<b>Link copied.</b> Share the ${escapeHtml(centuryLabel(d))} coin directly.`, 2800);
  } catch {
    toast(`<b>Share link:</b> ${escapeHtml(shareUrl)}`, 4500);
  }
});

// face toggle
function syncFaceToggle() {
  for (const b of $('face-toggle').children) b.setAttribute('aria-pressed', String(+b.dataset.face === S.dFace));
}
$('face-toggle').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  setDetailFace(+b.dataset.face);
});
function setDetailFace(face) {
  if (face === S.dFace) return;
  // turn the short way round to the other face
  S.dFace = face;
  const target = face * Math.PI;
  S.dYaw = target + ((S.dYaw - target + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  S.dYawVel = face ? -2 : 2;
  syncFaceToggle();
  buildCallouts();
  haptic(4);
}

// ---------- annotated coin ("read the coin") ----------
let calloutItems = [];
function buildCallouts() {
  const pts = (ANN[current.id] || {})[S.dFace ? 'rev' : 'obv'] || [];
  const box = $('callout-labels');
  box.innerHTML = '';
  $('callout-svg').innerHTML = '';

  // Assign each callout a PERMANENT left (-1) or right (+1) side once so labels never flicker
  const sides = new Array(pts.length).fill(0);
  let nLeft = 0, nRight = 0;
  const centerIdx = [];
  pts.forEach((p, i) => {
    if (p.x < 0.45) { sides[i] = -1; nLeft++; }
    else if (p.x > 0.55) { sides[i] = 1; nRight++; }
    else centerIdx.push(i);
  });
  // Balance near-center points (e.g. x=0.50) neatly between left and right, top to bottom
  centerIdx.sort((a, b) => pts[a].y - pts[b].y);
  for (const i of centerIdx) {
    if (nLeft < nRight) { sides[i] = -1; nLeft++; }
    else { sides[i] = 1; nRight++; }
  }

  calloutItems = pts.map((p, i) => {
    const el = document.createElement('div');
    el.className = 'callout';
    el.innerHTML = `<b>${fmtText(p.label)}</b>${p.note ? `<span>${fmtText(p.note)}</span>` : ''}`;
    el.style.transitionDelay = `${0.06 * i}s`;
    box.appendChild(el);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', '2.8');
    $('callout-svg').append(line, dot);
    return { p, side: sides[i], el, line, dot };
  });
  S.calloutA = 0;
}

const _cv = new THREE.Vector3();
function updateCallouts(dt) {
  const settled = S.mode === 'detail' && S.detailBlend > 0.97 && !S.dragging && S.intro > 0.97 &&
    Math.abs(S.dYaw - S.dFace * Math.PI) < 0.03;
  S.calloutA += ((settled ? 1 : 0) - S.calloutA) * Math.min(1, dt * (settled ? 5 : 14));
  const box = $('callouts');
  box.style.opacity = S.calloutA.toFixed(3);
  box.classList.toggle('on', settled);
  if (!calloutItems.length || !coin || S.calloutA < 0.01) return;
  pivot.updateMatrixWorld(true);
  const half = (coin.userData.thickness || 0.06) / 2;
  const W = window.innerWidth;
  const c = toScreen(pivot.position.x, pivot.position.y, pivot.position.z);
  const r = layout.heroR;
  const pts = calloutItems.map((it) => {
    const { x, y } = it.p;
    if (S.dFace) _cv.set(0.5 - x, 0.5 - y, -half); else _cv.set(x - 0.5, 0.5 - y, half);
    _cv.applyMatrix4(coin.matrixWorld).project(camera);
    return { it, sx: ((_cv.x + 1) / 2) * window.innerWidth, sy: ((1 - _cv.y) / 2) * window.innerHeight };
  });
  // two static columns of labels, kept apart vertically inside 12px screen margins
  const margin = 12;
  for (const side of [-1, 1]) {
    const lx = side < 0 ? c.x - r - 10 : c.x + r + 10;
    const ex = side < 0 ? lx - 4 : lx + 4;
    const gutter = Math.max(56, side < 0 ? ex - 5 - margin : W - margin - (ex + 5));
    const col = pts.filter((q) => q.it.side === side).sort((a, b) => a.it.p.y - b.it.p.y);
    // stack labels by their real height so notes never collide
    let prevBottom = -1e9;
    for (const q of col) q.it.el.style.width = `${gutter}px`;
    for (const q of col) {
      q.h = q.it.el.offsetHeight || 30;
      q.ly = Math.max(q.sy, prevBottom + 16);
      prevBottom = q.ly - 8 + q.h;
    }
    // pull the column back up if it ran too low
    const last = col[col.length - 1];
    const over = last ? last.ly - 8 + last.h - (c.y + r + 30) : 0;
    if (over > 0) for (const q of col) q.ly -= over;
    for (const q of col) {
      q.it.line.setAttribute('points', `${q.sx.toFixed(1)},${q.sy.toFixed(1)} ${lx.toFixed(1)},${q.ly.toFixed(1)} ${ex.toFixed(1)},${q.ly.toFixed(1)}`);
      q.it.dot.setAttribute('cx', q.sx.toFixed(1));
      q.it.dot.setAttribute('cy', q.sy.toFixed(1));
      const el = q.it.el;
      el.style.width = `${gutter}px`;
      el.style.textAlign = side < 0 ? 'right' : 'left';
      el.style.transform = `translate(${(side < 0 ? margin : ex + 5).toFixed(1)}px, ${(q.ly - 8).toFixed(1)}px)`;
    }
  }
}

// drag on the hero to turn the coin over
let spDrag = null;
$('detail-spacer').addEventListener('pointerdown', (e) => {
  if (S.mode !== 'detail') return;
  spDrag = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastT: performance.now(), horiz: false, t0: performance.now() };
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
    const k = (Math.PI / (window.innerWidth * 0.55));
    S.dYaw += dx * k;
    S.dYawVel = (dx * k) / dts;
    spDrag.lastX = e.clientX;
    spDrag.lastT = now;
  }
});
const endSpDrag = (e) => {
  if (spDrag?.horiz) {
    S.dragging = false;
    // carry the swipe: land on the face it is heading to
    const proj = S.dYaw + THREE.MathUtils.clamp(S.dYawVel, -12, 12) * 0.12;
    const k = Math.round(proj / Math.PI);
    const face = ((k % 2) + 2) % 2;
    const target = k * Math.PI;
    S.dFace = face;
    // keep yaw continuous but make the spring target this face
    S.dYaw -= target - face * Math.PI;
    syncFaceToggle();
    buildCallouts();
    haptic(4);
  } else if (spDrag && e && Math.hypot(e.clientX - spDrag.x, e.clientY - spDrag.y) < 8 && performance.now() - spDrag.t0 < 300) {
    // a tap on the coin flips it
    const c = toScreen(pivot.position.x, pivot.position.y, pivot.position.z);
    if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < layout.heroR * 1.05) setDetailFace(1 - S.dFace);
  }
  spDrag = null;
};
$('detail-spacer').addEventListener('pointerup', endSpDrag);
$('detail-spacer').addEventListener('pointercancel', () => endSpDrag());
$('detail-scroll').addEventListener('scroll', () => { S.scrollPx = $('detail-scroll').scrollTop; }, { passive: true });

// ---------- gallery ----------
let galleryAt = 0;
let home = null; // the coin in the hand when the gallery opened
function updateGalleryLedger() {
  const ledgerEl = $('gallery-ledger');
  if (ledgerEl) ledgerEl.textContent = formatLedgerWhisper(stats);
  const engEl = $('gallery-engraving');
  if (engEl) {
    const hall = getEdgeHall();
    const latest = hall.find((x) => x.engraving);
    if (latest) {
      engEl.textContent = `Latest edge engraving: “${latest.engraving}”`;
      engEl.hidden = false;
    } else {
      engEl.hidden = true;
    }
  }
}

function buildGallery() {
  $('gallery-grid').innerHTML = COINS.map((c, i) => {
    const got = collected.has(c.id);
    return `
    <button class="g-cell${got ? ' got' : ''}" data-id="${c.id}" style="--i:${i}">
      <img src="${BASE}thumbs/${c.id}_obv.webp" alt="" loading="lazy" decoding="async" />
      <span class="g-cent">${escapeHtml(centuryLabel(c))}</span>
      <span class="g-title">${escapeHtml(c.title)}</span>
      ${got ? '<i class="g-got" aria-label="collected"></i>' : ''}
    </button>`;
  }).join('');
  $('gallery-count').textContent = `${collected.size} of 21 collected`;
  updateGalleryLedger();
}
function openGallery() {
  if (S.mode !== 'rest' || S.detailBlend > 0.05) return;
  cancelEraSound();
  history.pushState({ v: 'gallery' }, '', buildUrl(current?.id));
  home = { def: current, face: S.face, edge: S.edge };
  buildGallery();
  S.mode = 'gallery';
  S.detailBlend = 0;
  showGalleryUI();
  hideCaption(); hideHint(); hideToast();
  sound.tap();
}
function showGalleryUI() {
  galleryAt = performance.now();
  $('gallery').classList.add('open');
  $('gallery').setAttribute('aria-hidden', 'false');
  document.body.classList.add('in-gallery');
}
function hideGalleryUI() {
  $('gallery').classList.remove('open');
  $('gallery').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('in-gallery');
}
async function closeGalleryUI() {
  if (S.mode !== 'gallery') return;
  // put the coin that was in the hand back before the gallery fades away
  if (home && current !== home.def) {
    const built = await buildCoin(home.def);
    attachCoin(built.group, built.ghosts, home.def);
    setTint(home.def);
  }
  if (home) { S.face = home.face; S.edge = home.edge; }
  S.detailBlend = 0;
  S.mode = 'rest';
  galleryAt = performance.now();
  renderer.render(scene, camera);
  hideGalleryUI();
  setTimeout(() => { if (S.mode === 'rest') { showCaption(); showHint(); } }, 450);
  if (!shuffle && (!next || next.def !== pickNext(current))) prepareNext();
}
$('gallery-grid').addEventListener('click', async (e) => {
  const b = e.target.closest('.g-cell');
  if (!b) return;
  const def = byId(b.dataset.id);
  sound.tap();
  if (def !== current) {
    const built = await buildCoin(def);
    attachCoin(built.group, built.ghosts, def);
  }
  setTint(def);
  hideGalleryUI();
  S.edge = false;
  galleryAt = performance.now() + 1e9; // keep rendering
  openDetail({ from: 'gallery' });
});
$('gallery-close').addEventListener('click', () => history.back());

// ---------- history: the back gesture closes views instead of leaving ----------
window.addEventListener('popstate', (e) => {
  const v = e.state?.v || 'home';
  if (S.mode === 'detail' && v !== 'detail') closeDetailUI();
  if (S.mode === 'gallery' && v === 'home') closeGalleryUI();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (S.mode === 'detail' || S.mode === 'gallery')) history.back();
  if ((e.key === ' ' || e.key === 'Enter') && S.mode === 'rest' && document.activeElement === document.body) {
    e.preventDefault();
    toss();
  }
});

// ---------- the century dock ----------
const DOCK_GAP = 2.5;
let dockItems = [];
function buildDock() {
  const dock = $('dock');
  if (!dock.children.length) {
    dock.innerHTML = COINS.map((c) => `<span class="d-item" data-id="${c.id}"><img src="${BASE}thumbs/${c.id}_dock.webp" alt="" draggable="false" /></span>`).join('');
    dockItems = [...dock.children];
  }
  const W = window.innerWidth;
  const base = Math.max(11, Math.min(18, (Math.min(W, 560) - 28) / 21 - DOCK_GAP));
  dock.style.setProperty('--d', `${base}px`);
  layoutDock(null);
  updateDock();
}
function updateDock() {
  for (const el of dockItems) {
    el.classList.toggle('seen', collected.has(el.dataset.id));
    el.classList.toggle('now', !!current && el.dataset.id === current.id);
  }
}
// macOS-Dock magnification under the finger
function layoutDock(px) {
  const base = parseFloat($('dock').style.getPropertyValue('--d')) || 12;
  const gap = DOCK_GAP;
  const pitch = base + gap;
  const n = dockItems.length;
  const rest = n * pitch - gap;
  const scales = dockItems.map((_, i) => {
    if (px == null) return 1;
    const cx = i * pitch + base / 2 - rest / 2;
    const d = (cx - px) / pitch;
    return 1 + 2.5 * Math.exp(-(d * d) / 4.2);
  });
  const widths = scales.map((s) => base * s);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (n - 1);
  // keep the item under the finger under the finger
  let x = -total / 2;
  if (px != null) {
    const f = THREE.MathUtils.clamp((px + rest / 2) / rest, 0, 1);
    x = px - f * total;
  }
  const centers = [];
  dockItems.forEach((el, i) => {
    const center = x + widths[i] / 2;
    centers.push(center);
    el.style.transform = `translateX(${center.toFixed(2)}px) scale(${scales[i].toFixed(3)})`;
    el.style.zIndex = px == null ? '' : String(Math.round(scales[i] * 10));
    x += widths[i] + gap;
  });
  return { scales, centers };
}
let dockDrag = null;
function dockIndexAt(px) {
  const base = parseFloat($('dock').style.getPropertyValue('--d')) || 12;
  const pitch = base + DOCK_GAP;
  const rest = dockItems.length * pitch - DOCK_GAP;
  return THREE.MathUtils.clamp(Math.floor((px + rest / 2) / pitch), 0, dockItems.length - 1);
}
function applyDockScrub(px, idxOverride = null) {
  const { centers } = layoutDock(px);
  const i = idxOverride == null ? dockIndexAt(px) : THREE.MathUtils.clamp(idxOverride, 0, dockItems.length - 1);
  if (!dockDrag) dockDrag = { i: -1 };
  const label = $('dock-label');
  if (i !== dockDrag.i) {
    dockDrag.i = i;
    haptic(4);
    const c = COINS[i];
    label.innerHTML = `
      <img class="dl-coin" src="${BASE}thumbs/${c.id}_obv.webp" alt="" />
      <span class="dl-meta">
        <span class="dl-cent">${escapeHtml(centuryLabel(c))}</span>
        <strong class="dl-title">${escapeHtml(c.title)}</strong>
      </span>
    `;
    for (const [j, el] of dockItems.entries()) el.classList.toggle('hover', j === i);
  }
  const halfW = Math.min(label.offsetWidth || 240, window.innerWidth - 28) / 2;
  const maxShift = Math.max(0, window.innerWidth / 2 - 14 - halfW);
  const shift = THREE.MathUtils.clamp(centers[i] ?? px, -maxShift, maxShift);
  label.style.setProperty('--dx', `${shift.toFixed(1)}px`);
}
function dockMove(e) {
  const r = $('dock').getBoundingClientRect();
  const px = e.clientX - (r.left + r.width / 2);
  applyDockScrub(px);
}
$('dock').addEventListener('pointerdown', (e) => {
  if (S.mode !== 'rest') return;
  sound.unlock();
  dockDrag = { i: -1 };
  $('dock').setPointerCapture(e.pointerId);
  $('dock').classList.add('active');
  $('dock-label').classList.add('show');
  document.body.classList.add('dock-scrubbing');
  dockMove(e);
});
$('dock').addEventListener('pointermove', (e) => { if (dockDrag) dockMove(e); });
const dockEnd = (commit) => {
  if (!dockDrag) return;
  const i = dockDrag.i;
  dockDrag = null;
  $('dock').classList.remove('active');
  $('dock-label').classList.remove('show');
  document.body.classList.remove('dock-scrubbing');
  for (const el of dockItems) el.classList.remove('hover');
  layoutDock(null);
  if (commit && i >= 0 && COINS[i] !== current && S.mode === 'rest') {
    // travel there: the hand tosses straight into that century
    pendingToss = null;
    prepareNext(COINS[i]).then((n) => { if (n) toss(1); });
    hideCaption();
  }
};
$('dock').addEventListener('pointerup', () => dockEnd(true));
$('dock').addEventListener('pointercancel', () => dockEnd(false));

function scrubDock(index) {
  if (!dockItems.length) buildDock();
  const i = THREE.MathUtils.clamp(Math.round(index), 0, dockItems.length - 1);
  const base = parseFloat($('dock').style.getPropertyValue('--d')) || 12;
  const pitch = base + DOCK_GAP;
  const rest = dockItems.length * pitch - DOCK_GAP;
  const px = i * pitch + base / 2 - rest / 2;
  dockDrag = { i: -1 };
  $('dock').classList.add('active');
  $('dock-label').classList.add('show');
  document.body.classList.add('dock-scrubbing');
  applyDockScrub(px, i);
}

// ---------- mute ----------

$('mute-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  sound.muted = !sound.muted;
  $('mute-btn').setAttribute('aria-pressed', String(sound.muted));
  $('mute-btn').setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound');
  store.set('tot-muted', sound.muted ? 1 : 0);
});
if (store.get('tot-muted', 0) === 1) {
  sound.muted = true;
  $('mute-btn').setAttribute('aria-pressed', 'true');
}

// ---------- input on the stage: flick up to toss, tap the coin to read ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = null;

function onCoin(e) {
  if (!coin) return false;
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  if (ray.intersectObject(coin, true).length) return true;
  const c = toScreen(pivot.position.x, pivot.position.y, pivot.position.z);
  const rpx = 0.5 / layout.wpp;
  return Math.abs(e.clientX - c.x) < rpx * 0.95 && Math.abs(e.clientY - c.y) < rpx * 0.6;
}
function inHandZone(e) {
  const v = toScreen(0, layout.restY + 0.4, 0);
  return e.clientY > v.y;
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (S.mode !== 'rest') return;
  down = { x: e.clientX, y: e.clientY, t: performance.now(), coin: onCoin(e), zone: inHandZone(e) };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const d = down;
  down = null;
  if (S.mode !== 'rest') return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  const dt = Math.max(1, performance.now() - d.t);
  const moved = Math.hypot(dx, dy);
  if ((d.coin || d.zone) && dy < -26 && Math.abs(dy) > Math.abs(dx) * 0.8) {
    // a flick: a faster flick throws a little higher
    toss(0.92 + Math.min(0.2, (-dy / dt) * 0.08));
  } else if (moved < 10 && dt < 450) {
    if (d.coin) openDetail();
    else if (d.zone) toss(1);
  }
});
canvas.addEventListener('pointercancel', () => { down = null; });
$('caption').addEventListener('click', (e) => {
  if (S.mode !== 'rest') return;
  e.stopPropagation();
  if (document.body.classList.contains('pre-toss')) toss(1);
  else openDetail();
});

// ---------- boot ----------
async function boot() {
  fit();
  window.addEventListener('resize', fit);
  const rawCoin = params.get('coin');
  const normCoin = rawCoin ? String(parseInt(rawCoin, 10)).padStart(2, '0') : null;
  const deepDef = normCoin ? byId(normCoin) : null;
  const startDef = deepDef || COINS.find((c) => c.start) || COINS[COINS.length - 1];
  const deepView = params.get('view') === 'detail';
  const deepGallery = params.get('view') === 'gallery';
  const [first] = await Promise.all([buildCoin(startDef), loadHand()]);
  attachCoin(first.group, first.ghosts, startDef);
  collected.add(startDef.id);
  store.set('tot-seen', [...collected]);
  setTint(startDef);
  fit();
  S.mode = 'rest';
  history.replaceState({ v: deepView ? 'detail' : 'home', coin: startDef.id }, '');
  try { await renderer.compileAsync(scene, camera); } catch { /* ignore */ }
  requestAnimationFrame(() => {
    $('loader').classList.add('done');
    document.body.classList.add('ready');
  });
  requestAnimationFrame(frame);
  if (deepView) {
    S.deepDetail = true;
    S.detailBlend = 1;
    openDetail({ replace: true });
    prepareNext();
  } else if (deepGallery) {
    openGallery();
    prepareNext();
  } else {
    setTimeout(() => { showCaption(); showHint(); }, 420);
    prepareNext();
  }
}

const indexSheet = mountIndexSheet({
  active: 'toss',
  canOpen: () => S.mode === 'rest',
  onOpen: () => cancelEraSound(),
  onOpenGallery: () => openGallery(),
});
window.addEventListener('pagehide', () => sound.stopEra(0.05));

boot();

// debug hooks for automated visual checks
async function showCoin(id, mode = 'rest', face = 0) {
  const def = byId(id);
  if (!def) return;
  const built = await buildCoin(def);
  attachCoin(built.group, built.ghosts, def);
  setTint(def);
  S.face = face; S.edge = false;
  S.mode = 'rest';
  S.detailBlend = 0;
  if (mode === 'detail') { openDetail(); S.detailBlend = 1; S.dFace = face; S.dYaw = face * Math.PI; buildCallouts(); syncFaceToggle(); }
  else showCaption();
  next = null;
  prepareNext();
}
window.__tot = {
  S, COINS, toss, openDetail, showCoin, openGallery, prepareNext, setDetailFace, layout, indexSheet,
  scrubDock,
  endDock: (commit = false) => dockEnd(commit),
  setManual(v) { manualLoop = !!v; lastT = 0; },
  stepFrame(dt = 1 / 30) { tick(dt); },
  get current() { return current; },
  get next() { return next; },
  get sessionTosses() { return sessionTosses; },
};
