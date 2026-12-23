import * as THREE from 'three';
import { assetUrl } from './paths.js';

/*
 * A physically-based 3D coin built from a polar outline (the real, irregular
 * shape of a hand-struck coin) and texture sets generated from museum photos.
 *
 * Local frame: obverse faces +Z, reverse faces -Z, coin diameter = 1 unit.
 * Flipping about the local Y axis (medal alignment) shows the reverse upright.
 */

const loader = new THREE.TextureLoader();
const cache = new Map();

function loadTex(url, srgb, maxAniso) {
  return new Promise((resolve, reject) => {
    loader.load(url, (t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = maxAniso;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      resolve(t);
    }, undefined, reject);
  });
}

// cheap smooth value noise for struck-coin unevenness
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function sampleOutline(outline, theta) {
  const n = outline.length;
  let f = (theta / (Math.PI * 2)) * n;
  f = ((f % n) + n) % n;
  const i = Math.floor(f), t = f - i;
  return outline[i] * (1 - t) + outline[(i + 1) % n] * t;
}

/** Edge (side) normal map: fine reeding for milled coins, hammered noise otherwise. */
function makeEdgeNormal(kind) {
  const w = 2048, h = 64;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let nx = 0, ny = 0;
      if (kind === 'milled') {
        const reeds = 160;
        const p = (x / w) * reeds * Math.PI * 2;
        nx = Math.sin(p) * 0.85;
      } else if (kind === 'plain') {
        nx = (vnoise(x * 0.5, y * 0.5) - 0.5) * 0.08;
      } else {
        nx = (vnoise(x * 0.06, y * 0.2) - 0.5) * 0.9 + (vnoise(x * 0.4, y * 0.6) - 0.5) * 0.35;
        ny = (vnoise(x * 0.06 + 40, y * 0.2 + 9) - 0.5) * 0.9;
      }
      const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));
      const i = (y * w + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
const edgeNormals = {};
export function edgeNormal(kind) {
  if (!edgeNormals[kind]) edgeNormals[kind] = makeEdgeNormal(kind);
  return edgeNormals[kind];
}

/**
 * Build the coin geometry: two faces (polar grids) + a bevelled side wall.
 */
export function buildGeometry(outline, { thickness, struck, seed = 1 }) {
  const R = 0.5;
  const NS = 256;          // angular segments
  const NR = 48;           // radial rings per face
  const bevel = Math.min(thickness * 0.45, 0.018);

  // per-angle radius and per-angle thickness variation (struck flans are uneven)
  const radius = [];
  const thick = [];
  for (let j = 0; j <= NS; j++) {
    const th = (j / NS) * Math.PI * 2;
    radius.push(sampleOutline(outline, th) * R);
    const tv = struck
      ? 1 + (vnoise(Math.cos(th) * 1.6 + seed, Math.sin(th) * 1.6 + seed) - 0.5) * 0.42
      : 1;
    thick.push(thickness * tv);
  }

  const faceZ = (x, y, rho, j, sign) => {
    const tBlend = thickness + (thick[j] - thickness) * rho * rho;
    const half = tBlend / 2;
    // gentle domed / dished unevenness for struck coins
    let z = half;
    if (struck) z += (vnoise(x * 3 + seed, y * 3 - seed) - 0.5) * thickness * 0.14;
    // round down toward the bevel
    const e = Math.max(0, (rho - 0.9) / 0.1);
    z -= bevel * 0.35 * e * e;
    return sign * z;
  };

  function face(sign, flipU) {
    const pos = [], uv = [], idx = [];
    // centre vertex
    pos.push(0, 0, faceZ(0, 0, 0, 0, sign));
    uv.push(0.5, 0.5);
    for (let i = 1; i <= NR; i++) {
      // rings denser toward the rim
      const s = i / NR;
      const rho = 1 - Math.pow(1 - s, 1.6);
      for (let j = 0; j <= NS; j++) {
        const th = (j / NS) * Math.PI * 2;
        const r = (radius[j] - bevel * 0.6) * rho;
        const x = Math.cos(th) * r, y = Math.sin(th) * r;
        pos.push(x, y, faceZ(x, y, rho, j, sign));
        const u = flipU ? 0.5 - x / (2 * R) : 0.5 + x / (2 * R);
        const v = 0.5 + y / (2 * R);
        uv.push(u, v);
      }
    }
    const ring = (i) => 1 + (i - 1) * (NS + 1);
    for (let j = 0; j < NS; j++) {
      const a = ring(1) + j, b = ring(1) + j + 1;
      if (sign > 0) idx.push(0, a, b); else idx.push(0, b, a);
    }
    for (let i = 1; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = ring(i) + j, b = ring(i) + j + 1, c = ring(i + 1) + j, d = ring(i + 1) + j + 1;
        if (sign > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function wall() {
    // rounded profile from the top face edge, out to full radius, down, and back in
    const steps = 6;
    const prof = []; // [dr, zFactor(-1..1 of half thickness), zOffsetFromFace]
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * (Math.PI / 2);
      prof.push({ dr: -bevel * 0.6 + bevel * 0.6 * Math.sin(a), top: true, dz: -bevel * (1 - Math.cos(a)) - bevel * 0.35 });
    }
    for (let k = steps; k >= 0; k--) {
      const a = (k / steps) * (Math.PI / 2);
      prof.push({ dr: -bevel * 0.6 + bevel * 0.6 * Math.sin(a), top: false, dz: bevel * (1 - Math.cos(a)) + bevel * 0.35 });
    }
    const pos = [], uv = [], idx = [];
    const P = prof.length;
    for (let j = 0; j <= NS; j++) {
      const th = (j / NS) * Math.PI * 2;
      const r0 = radius[j];
      const half = thick[j] / 2;
      for (let k = 0; k < P; k++) {
        const p = prof[k];
        const r = r0 + p.dr;
        const z = p.top ? half + p.dz : -half + p.dz;
        pos.push(Math.cos(th) * r, Math.sin(th) * r, z);
        uv.push(j / NS, k / (P - 1));
      }
    }
    for (let j = 0; j < NS; j++) {
      for (let k = 0; k < P - 1; k++) {
        const a = j * P + k, b = (j + 1) * P + k, c = j * P + k + 1, d = (j + 1) * P + k + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  return { obv: face(1, false), rev: face(-1, true), wall: wall() };
}

export const EDGE_ROUGH = { gold: 0.32, silver: 0.36, copper: 0.5, bronze: 0.5, billon: 0.42, brass: 0.42, nickel: 0.3, steel: 0.28, lead: 0.6 };

export async function createCoin(def, renderer) {
  const base = assetUrl(`coins/${def.asset}/`);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const key = def.asset;
  let assets = cache.get(key);
  if (!assets) {
    assets = (async () => {
      const shape = await (await fetch(base + 'shape.json')).json();
      const names = ['obv_color', 'obv_normal', 'obv_orm', 'rev_color', 'rev_normal', 'rev_orm'];
      const tex = await Promise.all(names.map((n) => loadTex(`${base}${n}.webp`, n.endsWith('color'), aniso)));
      return { shape, tex: Object.fromEntries(names.map((n, i) => [n, tex[i]])) };
    })();
    cache.set(key, assets);
  }
  const { shape, tex } = await assets;

  const struck = def.edge === 'struck-rough' || def.edge == null;
  const thickness = Math.max(0.042, Math.min(0.15, (def.thicknessMm || 1.6) / (def.diameterMm || 20)));
  const seed = (parseInt(def.id, 10) || 1) * 13.37;
  const geo = buildGeometry(shape.obv.outline, { thickness, struck, seed });

  const faceMat = (side) => {
    const m = new THREE.MeshPhysicalMaterial({
      map: tex[`${side}_color`],
      normalMap: tex[`${side}_normal`],
      normalScale: new THREE.Vector2(1.22, 1.22),
      roughnessMap: tex[`${side}_orm`],
      metalnessMap: tex[`${side}_orm`],
      aoMap: tex[`${side}_orm`],
      aoMapIntensity: 0.85,
      roughness: 1,
      metalness: 1,
      envMapIntensity: 1.12,
    });
    return m;
  };
  const rim = shape.obv.rim;
  const edgeKind = (def.edge === 'milled' || def.edge === 'security-edge') ? 'milled' : def.edge === 'plain' ? 'plain' : 'struck';
  const en = edgeNormal(edgeKind).clone();
  en.needsUpdate = true;
  en.repeat.set(1, 1);
  const wallMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(rim[0], rim[1], rim[2], THREE.SRGBColorSpace).multiplyScalar(0.94),
    metalness: 1,
    roughness: EDGE_ROUGH[def.metal] ?? 0.4,
    normalMap: en,
    normalScale: new THREE.Vector2(edgeKind === 'milled' ? 0.9 : 0.65, edgeKind === 'milled' ? 0.9 : 0.65),
    envMapIntensity: 1.12,
  });

  const group = new THREE.Group();
  const obv = new THREE.Mesh(geo.obv, faceMat('obv'));
  const rev = new THREE.Mesh(geo.rev, faceMat('rev'));
  const wall = new THREE.Mesh(geo.wall, wallMat);
  group.add(obv, rev, wall);
  group.userData = { def, thickness };
  return group;
}

export function disposeCoin(group) {
  group.traverse((o) => {
    if (o.isMesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
}

/**
 * Translucent copies of a coin that share its geometry. Drawn at slightly
 * earlier moments of the spin they read as motion blur, like a camera shutter.
 */
export function makeGhosts(group, n = 3) {
  const ghosts = [];
  for (let k = 0; k < n; k++) {
    const g = new THREE.Group();
    for (const m of group.children) {
      const mat = m.material.clone();
      mat.transparent = true;
      mat.depthWrite = false;
      mat.opacity = 0;
      const gm = new THREE.Mesh(m.geometry, mat);
      gm.renderOrder = 2 + k;
      g.add(gm);
    }
    g.visible = false;
    ghosts.push(g);
  }
  return ghosts;
}

export function disposeGhosts(ghosts) {
  for (const g of ghosts) g.traverse((o) => { if (o.isMesh) o.material.dispose(); });
}

/** Every texture a coin uses, so it can be uploaded to the GPU before it is first seen. */
export function coinTextures(group) {
  const out = new Set();
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (o.material[k]) out.add(o.material[k]);
  });
  return [...out];
}
