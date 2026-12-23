import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { disposeCoin, disposeGhosts } from './coin.js';
import { assetUrl } from './paths.js';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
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

function makeMarbleMaterial(handOrigin) {
  const marble = new THREE.MeshPhysicalMaterial({
    color: 0xefece6,
    roughness: 0.30,
    metalness: 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xfff5e8),
    sheenRoughness: 0.5,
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
  return marble;
}

function disposeGroup(group, includeTextures) {
  if (!group) return;
  if (includeTextures && Array.isArray(group.userData?.customTextures)) {
    for (const tex of group.userData.customTextures) {
      try { tex.dispose(); } catch { /* ignore */ }
    }
    group.userData.customTextures = [];
  }
  disposeCoin(group);
}

/**
 * Reusable marble hand + coin toss stage used by /bet/ and /mint/.
 */
export function createTossStage(canvas, opts = {}) {
  const lowQ = !!opts.lowQ;
  const swapFx = opts.swapFx || 'glint';
  const restYOffset = opts.restYOffset ?? 1.08;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lowMem = (navigator.deviceMemory || 8) <= 2 || (navigator.hardwareConcurrency || 8) <= 2;
  const isPhone = window.innerWidth < 768;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !lowQ && !lowMem,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(lowQ ? 1 : Math.min(window.devicePixelRatio || 1, lowMem ? 1.5 : 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !lowQ && !lowMem;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  let contextLost = false;
  let disposed = false;
  let rafId = 0;
  let lastT = 0;
  let elapsed = 0;
  let manualLoop = false;
  let slowFrames = 0;
  let steppedDown = false;

  const onContextLost = (e) => { e.preventDefault(); contextLost = true; };
  const onContextRestored = () => { contextLost = false; lastT = 0; renderer.render(scene, camera); };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envTex = pmrem.fromScene(envScene, 0.035).texture;
  scene.environment = envTex;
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

  const layout = { halfH: 2.6, halfW: 1.2, restY: -1.6, inspectY: 0.45, inspectScale: 1.4, wpp: 0.01, heroCy: 240, heroR: 96 };

  const handGroup = new THREE.Group();
  scene.add(handGroup);
  const restLocal = new THREE.Object3D();
  const handOrigin = { value: new THREE.Vector3() };
  const handBase = new THREE.Vector3();
  const marble = makeMarbleMaterial(handOrigin);
  let hand = null;
  let thumb = null;
  let handInfo = null;

  const HAND_SCALE = 1.38;
  const HAND_CONTACT_SHIFT = 0.03 * (HAND_SCALE - 1);

  function placeHand() {
    handBase.set(0.0, layout.restY, 0.25);
  }

  function fit() {
    const w = window.innerWidth;
    const h = window.innerHeight;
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
    layout.restY = -layout.halfH + restYOffset;
    const r = Math.min(w * 0.28, 152, h * 0.20);
    layout.heroR = r;
    layout.heroCy = h * 0.42;
    layout.inspectScale = (2 * r) * layout.wpp;
    layout.inspectY = layout.halfH - layout.heroCy * layout.wpp;
    if (hand) placeHand();
    if (typeof opts.onResize === 'function') opts.onResize(layout);
  }

  const _v = new THREE.Vector3();
  function toScreen(x, y, z) {
    _v.set(x, y, z).project(camera);
    return { x: ((_v.x + 1) / 2) * window.innerWidth, y: ((1 - _v.y) / 2) * window.innerHeight };
  }

  const ready = (async () => {
    fit();
    try {
      const gltf = await new GLTFLoader().loadAsync(assetUrl('models/hand.glb'));
      if (disposed) return;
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
      try { handInfo = await (await fetch(assetUrl('models/hand.json'))).json(); } catch { handInfo = null; }
      if (cr) {
        cr.updateWorldMatrix(true, false);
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
      placeHand();
    }
  })();

  const pivot = new THREE.Group();
  scene.add(pivot);

  let coin = null;
  let ghosts = [];
  let currentMeta = null;
  let currentDisposeTex = false;

  let next = null; // { group, ghosts, meta, disposeTextures }
  let oldCoin = null;

  const glintTex = starTexture();
  const glint = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glintTex, transparent: true, depthTest: false, depthWrite: false, opacity: 0 })
  );
  glint.renderOrder = 10;
  glint.visible = false;
  scene.add(glint);

  let fxT = -1;
  const _p = new THREE.Vector3();

  const state = {
    mode: 'loading', // loading | rest | windup | flight | inspect
    t: 0,
    f: null,
    face: 0,
    edge: false,
    wob: 0,
    wobVel: 0,
    handY: 0,
    handVel: 0,
    inspectBlend: 0,
    dYaw: 0,
    dYawVel: 0,
    dFace: 0,
    dragging: false,
    power: 1,
    tossCfg: null,
  };

  function clearOldCoin() {
    if (!oldCoin) return;
    for (const g of oldCoin.ghosts) scene.remove(g);
    disposeGhosts(oldCoin.ghosts);
    disposeGroup(oldCoin.group, oldCoin.disposeTextures);
    oldCoin = null;
  }

  function attachCoin(group, gh = [], meta = null, { disposeTextures = false } = {}) {
    clearOldCoin();
    if (coin) {
      pivot.remove(coin);
      disposeGroup(coin, currentDisposeTex);
    }
    for (const g of ghosts) scene.remove(g);
    disposeGhosts(ghosts);

    coin = group;
    ghosts = gh;
    currentMeta = meta;
    currentDisposeTex = disposeTextures;
    if (coin) {
      coin.visible = true;
      pivot.add(coin);
    }
    for (const g of ghosts) scene.add(g);
    if (state.mode === 'loading') state.mode = 'rest';
  }

  function setNextCoin(group, gh = [], meta = null, { disposeTextures = false } = {}) {
    if (next) {
      disposeGhosts(next.ghosts);
      disposeGroup(next.group, next.disposeTextures);
    }
    next = group ? { group, ghosts: gh, meta, disposeTextures } : null;
  }

  const _m = new THREE.Matrix4();
  const _s = new THREE.Vector3();
  const restPos = new THREE.Vector3();
  const restQuat = new THREE.Quaternion();
  const curPos = new THREE.Vector3();
  const curQuat = new THREE.Quaternion();
  const heroPos = new THREE.Vector3();
  const heroQuat = new THREE.Quaternion();
  const tmpQ = new THREE.Quaternion();
  const tmpQ2 = new THREE.Quaternion();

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
      outQuat.multiply(qx(-restTilt()));
      outPos.y += 0.44;
      outPos.z += 0.04;
    } else if (face) {
      outQuat.multiply(qy(Math.PI));
    }
  }

  const WINDUP = 0.085;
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

  function flightPose(f, tau, outPos, outQuat) {
    const u = Math.min(1, tau / f.T);
    restPose(restPos, restQuat);
    const y = f.p0.y + f.v0 * tau - 0.5 * f.g * tau * tau;
    const arc = Math.sin(u * Math.PI);
    outPos.set(f.p0.x + f.driftX * arc, y, f.p0.z + arc * 0.75);
    const k = Math.pow(u, 6);
    outPos.x += (restPos.x - f.p0.x) * k;
    outPos.y += (restPos.y - f.p0.y) * k;
    outPos.z += (restPos.z - f.p0.z) * k;
    if (f.edge) { outPos.y += 0.44 * k; outPos.z += 0.04 * k; }
    const theta = f.theta0 + (f.theta1 - f.theta0) * u;
    const phi = f.phi0 + (f.phi1 - f.phi0) * ease(u);
    const prec = f.precess * arc;
    outQuat.copy(restQuat).multiply(qz(prec, tmpQ2)).multiply(qx(theta, tmpQ)).multiply(qz(phi, tmpQ2));
  }

  function swapCoin() {
    if (!next) return;
    oldCoin = { group: coin, ghosts, meta: currentMeta, disposeTextures: currentDisposeTex };
    pivot.remove(coin);
    coin = next.group;
    ghosts = next.ghosts;
    currentMeta = next.meta;
    currentDisposeTex = next.disposeTextures;
    coin.visible = true;
    pivot.add(coin);
    for (const g of ghosts) scene.add(g);
    next = null;
    if (typeof state.tossCfg?.onSwap === 'function') state.tossCfg.onSwap(currentMeta);
  }

  function triggerGlint() {
    if (swapFx !== 'glint') return;
    fxT = 0;
  }

  function updateFx(dt) {
    const glow = (k) => coin?.traverse((o) => {
      if (o.isMesh && o.material.emissive) {
        o.material.emissive.setRGB(1, 0.86, 0.62).multiplyScalar(k);
      }
    });
    if (fxT < 0) return;
    fxT += dt;
    const u = fxT / 0.42;
    const a = u < 0.25 ? ease(u / 0.25) : 1 - ease(Math.min(1, (u - 0.25) / 0.75));
    glint.visible = u < 1;
    glint.material.opacity = a;
    glint.material.rotation = 0.2 + fxT * 1.4;
    glint.position.copy(pivot.position).add(_p.set(0.34, 0.14, 0.3));
    glint.scale.setScalar(0.28 + 0.64 * a);
    glow(0.24 * a);
    if (u >= 1) { fxT = -1; glow(0); }
  }

  function updateGhosts() {
    const all = [...ghosts, ...(oldCoin ? oldCoin.ghosts : [])];
    for (const g of all) g.visible = false;
    if (state.mode !== 'flight' || lowQ) return;
    const f = state.f;
    const fadeIn = Math.min(1, f.tau / 0.06);
    const fadeOut = Math.min(1, (f.T - f.tau) / 0.05);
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

  function launch() {
    state.mode = 'flight';
    state.t = 0;
    landedPose(curPos, curQuat, state.face, state.edge);
    restPose(restPos, restQuat);
    const cfg = state.tossCfg || {};
    const edge = cfg.forceEdge ? true : Math.random() < 1 / 6000;
    const face = cfg.forceFace === 0 || cfg.forceFace === 1 ? cfg.forceFace : (Math.random() < 0.5 ? 0 : 1);
    const g = 17.5;
    const apexY = Math.min(layout.halfH - 1.18, restPos.y + 3.35 * state.power);
    const v0 = Math.sqrt(2 * g * Math.max(0.8, apexY - curPos.y));
    const T = (2 * v0) / g;
    const revs = Math.max(4, Math.round(5.4 * T));
    const theta0 = state.edge ? -restTilt() : state.face ? -Math.PI : 0;
    const phi0 = state.edge ? 0 : state.face ? Math.PI : 0;
    const phi1 = face && !edge ? Math.PI : 0;
    let theta1 = -revs * Math.PI * 2;
    if (edge) theta1 -= restTilt();
    else if (face) theta1 -= Math.PI;
    state.f = {
      p0: curPos.clone(),
      q0: restQuat.clone(),
      g,
      v0,
      T,
      theta0,
      theta1,
      phi0,
      phi1,
      face,
      edge,
      driftX: (Math.random() - 0.5) * 0.22,
      swapped: false,
      prevDot: null,
      precess: (Math.random() - 0.5) * 0.45,
      tau: 0,
      swapTau: Infinity,
      swapMidAir: !!cfg.swapMidAir,
    };
    state.handVel -= 1.1;
    if (typeof cfg.onLaunch === 'function') cfg.onLaunch(currentMeta);
  }

  function land() {
    const f = state.f;
    if (f.swapMidAir && next && !f.swapped) {
      f.swapped = true;
      swapCoin();
    }
    state.face = f.face;
    state.edge = f.edge;
    state.mode = 'rest';
    state.t = 0;
    state.wob = 0;
    state.wobVel = f.edge ? 2.5 : 5.5;
    state.handVel -= 1.9;
    clearOldCoin();
    const cfg = state.tossCfg || {};
    if (typeof cfg.onCatch === 'function') cfg.onCatch({ meta: currentMeta, face: state.face, edge: state.edge });
    const result = { meta: currentMeta, face: state.face, edge: state.edge };
    setTimeout(() => {
      if (!disposed && typeof cfg.onLand === 'function') cfg.onLand(result);
    }, 320);
  }

  function flightStep(dt) {
    const f = state.f;
    const warp = f.swapMidAir ? 0.2 : 0;
    const rate = 1 - warp * Math.exp(-Math.pow((f.tau - f.T / 2) / 0.16, 2));
    f.tau += dt * rate;
    const tau = Math.min(f.tau, f.T);
    flightPose(f, tau, curPos, curQuat);
    pivot.position.copy(curPos);
    pivot.quaternion.copy(curQuat);
    pivot.scale.setScalar(1);

    if (f.swapMidAir && next && !f.swapped) {
      const n = _p.copy(Z).applyQuaternion(curQuat);
      const toCam = _v.copy(camera.position).sub(curPos).normalize();
      const dot = n.dot(toCam);
      if (tau > f.T * 0.4 && f.prevDot !== null && (dot === 0 || Math.sign(dot) !== Math.sign(f.prevDot))) {
        f.swapped = true;
        f.swapTau = tau;
        swapCoin();
        triggerGlint();
      }
      f.prevDot = dot;
    }

    if (f.tau >= f.T) land();
  }

  function step(dt) {
    state.t += dt;
    [state.handY, state.handVel] = damp(state.handY, state.handVel, 0, 140, 13, dt);
    const breath = reduceMotion ? 0 : Math.sin(elapsed * 1.1) * 0.006;
    const eb = ease(state.inspectBlend);
    handGroup.position.set(handBase.x, handBase.y + state.handY + breath - eb * 2.5, handBase.z);
    handOrigin.value.copy(handGroup.position);

    if (state.mode === 'windup') {
      landedPose(curPos, curQuat, state.face, state.edge);
      pivot.position.copy(curPos);
      pivot.quaternion.copy(curQuat);
      state.handVel -= dt * 9;
      if (state.t >= WINDUP) launch();
      return;
    }
    if (state.mode === 'flight') {
      flightStep(dt);
      return;
    }

    const target = state.mode === 'inspect' ? 1 : 0;
    const rate = target ? 3.8 : 4.2;
    state.inspectBlend += (target - state.inspectBlend) * Math.min(1, dt * rate);
    if (Math.abs(target - state.inspectBlend) < 0.0005) state.inspectBlend = target;
    const b = ease(state.inspectBlend);

    [state.wob, state.wobVel] = damp(state.wob, state.wobVel, 0, 420, 9, dt);
    landedPose(curPos, curQuat, state.face, state.edge);
    if (state.wob) curQuat.multiply(qx(state.wob, tmpQ));
    if (state.edge) curQuat.multiply(qy(Math.sin(elapsed * 2.2) * 0.04, tmpQ));

    if (!state.dragging) [state.dYaw, state.dYawVel] = damp(state.dYaw, state.dYawVel, state.dFace * Math.PI, 60, 11, dt);
    heroPos.set(0, layout.inspectY, 0);
    heroQuat.copy(qy(state.dYaw)).multiply(qx(reduceMotion ? 0 : Math.sin(elapsed * 0.8) * 0.03, tmpQ));

    pivot.position.lerpVectors(curPos, heroPos, b);
    pivot.position.z += Math.sin(b * Math.PI) * 0.55;
    pivot.quaternion.slerpQuaternions(curQuat, heroQuat, b);
    pivot.scale.setScalar(1 + (layout.inspectScale - 1) * b);

    const pale = currentMeta && ['steel', 'nickel', 'silver'].includes(currentMeta.metal);
    key.position.set(-2.4 - 1.4 * b, 4.2 - 1.1 * b, 4.0 - 1.8 * b);
    renderer.toneMappingExposure = 1.05 - (pale ? 0.14 : 0.05) * b;
    scene.environmentIntensity = 0.95 - (pale ? 0.18 : 0.07) * b;
  }

  function tick(dtRaw) {
    elapsed += dtRaw;
    const steps = 4;
    for (let i = 0; i < steps; i++) step(dtRaw / steps);
    updateThumb(dtRaw);
    updateFx(dtRaw);
    updateGhosts();
    renderer.render(scene, camera);
  }

  function frame(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(frame);
    if (manualLoop || document.hidden || contextLost) return;
    const deltaMs = lastT ? now - lastT : 16.67;
    const dtRaw = Math.min(deltaMs / 1000, 1 / 20);
    lastT = now;
    if (!lowQ && !steppedDown && state.mode === 'flight') {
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

  const onVis = () => { if (!document.hidden) lastT = 0; };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('resize', fit);
  rafId = requestAnimationFrame(frame);

  function toss(cfg = {}) {
    if (state.mode !== 'rest' || state.inspectBlend > 0.05 || !coin) return false;
    state.mode = 'windup';
    state.t = 0;
    state.power = THREE.MathUtils.clamp(cfg.power ?? 1, 0.88, 1.12);
    state.tossCfg = cfg;
    thumbT = 0;
    return true;
  }

  function setInspect(active, face = null) {
    if (active) {
      state.mode = 'inspect';
      state.dFace = face ?? (state.edge ? 0 : state.face);
      state.dYaw = state.dFace * Math.PI;
      state.dYawVel = 0;
    } else if (state.mode === 'inspect') {
      state.mode = 'rest';
      if (!state.edge) state.face = state.dFace;
    }
  }

  function setInspectFace(face) {
    if (face === state.dFace) return;
    state.dFace = face;
    const target = face * Math.PI;
    state.dYaw = target + ((state.dYaw - target + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    state.dYawVel = face ? -2 : 2;
  }

  // Unified pointer input: flick up to toss, tap coin / hand, or swipe to spin in inspect mode
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  let inspectDrag = null;

  function isOnCoin(e) {
    if (!coin) return false;
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.intersectObject(coin, true).length) return true;
    const c = toScreen(pivot.position.x, pivot.position.y, pivot.position.z);
    const rpx = 0.5 / layout.wpp;
    return Math.abs(e.clientX - c.x) < rpx * 0.95 && Math.abs(e.clientY - c.y) < rpx * 0.65;
  }

  function isInHandZone(e) {
    const v = toScreen(0, layout.restY + 0.42, 0);
    return e.clientY > v.y;
  }

  function bindStageInput(handlers = {}) {
    const onDown = (e) => {
      if (typeof handlers.onPointerDown === 'function') handlers.onPointerDown(e);
      if (state.mode === 'inspect') {
        inspectDrag = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastT: performance.now(), horiz: false, t0: performance.now() };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (state.mode !== 'rest') return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), coin: isOnCoin(e), zone: isInHandZone(e) };
      canvas.setPointerCapture(e.pointerId);
    };

    const onMove = (e) => {
      if (!inspectDrag || state.mode !== 'inspect') return;
      const dx = e.clientX - inspectDrag.lastX;
      if (!inspectDrag.horiz && Math.abs(e.clientX - inspectDrag.x) > 8) {
        inspectDrag.horiz = true;
        state.dragging = true;
      }
      if (inspectDrag.horiz) {
        const now = performance.now();
        const dts = Math.max(1, now - inspectDrag.lastT) / 1000;
        const k = Math.PI / (window.innerWidth * 0.55);
        state.dYaw += dx * k;
        state.dYawVel = (dx * k) / dts;
        inspectDrag.lastX = e.clientX;
        inspectDrag.lastT = now;
      }
    };

    const onUp = (e) => {
      if (inspectDrag) {
        if (inspectDrag.horiz) {
          state.dragging = false;
          const proj = state.dYaw + THREE.MathUtils.clamp(state.dYawVel, -12, 12) * 0.12;
          const k = Math.round(proj / Math.PI);
          const face = ((k % 2) + 2) % 2;
          const target = k * Math.PI;
          state.dFace = face;
          state.dYaw -= target - face * Math.PI;
          if (typeof handlers.onInspectFace === 'function') handlers.onInspectFace(face);
        } else if (Math.hypot(e.clientX - inspectDrag.x, e.clientY - inspectDrag.y) < 10 && performance.now() - inspectDrag.t0 < 350) {
          const c = toScreen(pivot.position.x, pivot.position.y, pivot.position.z);
          if (Math.hypot(e.clientX - c.x, e.clientY - c.y) < layout.heroR * 1.1) {
            const nf = 1 - state.dFace;
            setInspectFace(nf);
            if (typeof handlers.onInspectFace === 'function') handlers.onInspectFace(nf);
          }
        }
        inspectDrag = null;
        return;
      }
      if (!down) return;
      const d = down;
      down = null;
      if (state.mode !== 'rest') return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      const dt = Math.max(1, performance.now() - d.t);
      const moved = Math.hypot(dx, dy);
      if ((d.coin || d.zone) && dy < -24 && Math.abs(dy) > Math.abs(dx) * 0.75) {
        const power = 0.92 + Math.min(0.2, (-dy / dt) * 0.08);
        if (typeof handlers.onFlick === 'function') handlers.onFlick(power);
      } else if (moved < 10 && dt < 450) {
        if (d.coin && typeof handlers.onTapCoin === 'function') handlers.onTapCoin();
        else if (d.zone && typeof handlers.onTapZone === 'function') handlers.onTapZone();
      }
    };

    const onCancel = () => {
      down = null;
      if (inspectDrag) { state.dragging = false; inspectDrag = null; }
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
    };
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', fit);
    document.removeEventListener('visibilitychange', onVis);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    clearOldCoin();
    if (coin) disposeGroup(coin, currentDisposeTex);
    disposeGhosts(ghosts);
    if (next) { disposeGhosts(next.ghosts); disposeGroup(next.group, next.disposeTextures); }
    glintTex.dispose();
    envTex.dispose();
    marble.dispose();
    renderer.dispose();
  }

  return {
    ready,
    renderer,
    scene,
    camera,
    layout,
    state,
    attachCoin,
    setNextCoin,
    toss,
    setInspect,
    setInspectFace,
    bindStageInput,
    toScreen,
    fit,
    setManual(v) { manualLoop = !!v; lastT = 0; },
    stepFrame(dt = 1 / 30) { tick(dt); },
    get currentMeta() { return currentMeta; },
    dispose,
  };
}
