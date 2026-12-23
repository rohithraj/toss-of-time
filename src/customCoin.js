import * as THREE from 'three';
import { buildGeometry, edgeNormal, EDGE_ROUGH } from './coin.js';

/*
 * Procedural custom coin minting: draws bold relief heightmaps onto 512x512
 * canvases, derives burnished metallic albedo, Sobel tangent-space normal maps,
 * and ORM maps, and wraps them into the exact same polar flan geometry used by
 * the historical collection.
 */

export const METALS = {
  gold: {
    id: 'gold',
    label: 'Kushan Gold',
    swatch: '#D4A847',
    high: [232, 189, 86],
    low: [118, 82, 22],
    roughHigh: 0.24,
    roughLow: 0.56,
    metalness: 0.96,
    wall: [198, 152, 60],
    tint: '#F0E9DA',
  },
  silver: {
    id: 'silver',
    label: 'Sultanate Silver',
    swatch: '#C9CBCB',
    high: [222, 224, 226],
    low: [98, 96, 94],
    roughHigh: 0.26,
    roughLow: 0.60,
    metalness: 0.95,
    wall: [184, 186, 188],
    tint: '#E9EAE7',
  },
  copper: {
    id: 'copper',
    label: 'Mysore Copper',
    swatch: '#B97349',
    high: [204, 128, 82],
    low: [82, 42, 26],
    roughHigh: 0.34,
    roughLow: 0.68,
    metalness: 0.92,
    wall: [162, 96, 58],
    tint: '#EEE5DE',
  },
  bronze: {
    id: 'bronze',
    label: 'Chola Bronze',
    swatch: '#A7844A',
    high: [186, 150, 88],
    low: [72, 54, 28],
    roughHigh: 0.32,
    roughLow: 0.66,
    metalness: 0.92,
    wall: [148, 114, 62],
    tint: '#EEE6DF',
  },
  nickel: {
    id: 'nickel',
    label: 'Republic Nickel',
    swatch: '#D4D3CE',
    high: [224, 222, 214],
    low: [110, 108, 102],
    roughHigh: 0.22,
    roughLow: 0.48,
    metalness: 0.96,
    wall: [192, 190, 182],
    tint: '#ECEBE8',
  },
};

export const EMBLEMS = [
  { id: 'lion', label: 'Lion' },
  { id: 'veena', label: 'Veena' },
  { id: 'elephant', label: 'Elephant' },
  { id: 'tiger', label: 'Tiger' },
  { id: 'lotus', label: 'Lotus' },
  { id: 'chakra', label: 'Sun' },
];

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function makeOutline(edge, seed) {
  const n = 96;
  const out = [];
  for (let i = 0; i < n; i++) {
    if (edge === 'milled') {
      out.push(1.0);
    } else {
      const th = (i / n) * Math.PI * 2;
      const w1 = Math.sin(th * 2 + seed * 0.13) * 0.014;
      const w2 = Math.sin(th * 3 - seed * 0.27) * 0.010;
      const w3 = Math.cos(th * 5 + seed * 0.41) * 0.006;
      out.push(0.975 + w1 + w2 + w3);
    }
  }
  return out;
}

function drawArcText(ctx, text, cx, cy, radius, startAngle, endAngle, flipBottom = false) {
  if (!text) return;
  const chars = [...text];
  const total = chars.length;
  const step = total > 1 ? (endAngle - startAngle) / (total - 1) : 0;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  chars.forEach((ch, idx) => {
    const a = total > 1 ? startAngle + step * idx : (startAngle + endAngle) / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.rotate(flipBottom ? a - Math.PI / 2 : a + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  ctx.restore();
}

function drawEmblem(ctx, id, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#EAEAEA';
  ctx.strokeStyle = '#EAEAEA';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (id === 'lion') {
    // Jahangir-inspired Lion & Rising Sun
    ctx.fillStyle = '#B4B4B4';
    ctx.beginPath();
    ctx.arc(-8, -10, 44, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 12; i++) {
      const a = Math.PI * 0.92 + (i / 11) * Math.PI * 1.16;
      ctx.strokeStyle = '#C2C2C2';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-8 + Math.cos(a) * 48, -10 + Math.sin(a) * 48);
      ctx.lineTo(-8 + Math.cos(a) * 66, -10 + Math.sin(a) * 66);
      ctx.stroke();
    }
    ctx.fillStyle = '#F3F3F3';
    // Striding torso
    ctx.beginPath();
    ctx.ellipse(-6, 18, 48, 21, -0.05, 0, Math.PI * 2);
    ctx.fill();
    // Proud chest & sculpted mane
    ctx.beginPath();
    ctx.arc(34, 4, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(46, -4, 15, 0, Math.PI * 2);
    ctx.fill();
    // Ear & muzzle
    ctx.beginPath();
    ctx.ellipse(58, -1, 10, 8, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(38, -19, 5, 0, Math.PI * 2);
    ctx.fill();
    // Muscular legs (one forepaw raised royally)
    ctx.lineWidth = 11.5;
    ctx.strokeStyle = '#F0F0F0';
    ctx.beginPath();
    ctx.moveTo(-38, 24); ctx.lineTo(-48, 60);
    ctx.moveTo(-20, 28); ctx.lineTo(-22, 62);
    ctx.moveTo(18, 24); ctx.lineTo(22, 62);
    ctx.moveTo(40, 18); ctx.quadraticCurveTo(58, 28, 64, 42);
    ctx.stroke();
    // Sweeping royal tail
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-50, 10);
    ctx.bezierCurveTo(-80, -8, -76, -46, -54, -44);
    ctx.stroke();
  } else if (id === 'veena') {
    // Gupta-inspired royal veena
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#F0F0F0';
    ctx.beginPath();
    ctx.moveTo(-64, 50);
    ctx.lineTo(56, -54);
    ctx.stroke();
    // Two resonators
    ctx.fillStyle = '#F5F5F5';
    ctx.beginPath();
    ctx.arc(-50, 38, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(46, -40, 19, 0, Math.PI * 2);
    ctx.fill();
    // Decorative bridge & pegs
    ctx.fillStyle = '#555';
    ctx.beginPath();
    ctx.arc(-50, 38, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#C8C8C8';
    ctx.lineWidth = 2.5;
    [-6, 0, 6].forEach((off) => {
      ctx.beginPath();
      ctx.moveTo(-56 + off, 40 + off * 0.5);
      ctx.lineTo(48 + off, -42 + off * 0.5);
      ctx.stroke();
    });
    // Lotus stars beside neck
    ctx.fillStyle = '#DCDCDC';
    [[-34, -22], [38, 30]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (id === 'elephant') {
    // Mysore / Gupta caparisoned elephant
    ctx.fillStyle = '#F0F0F0';
    // Body
    ctx.beginPath();
    ctx.ellipse(-6, 6, 52, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    // Head
    ctx.beginPath();
    ctx.arc(40, -10, 26, 0, Math.PI * 2);
    ctx.fill();
    // Ear
    ctx.fillStyle = '#DCDCDC';
    ctx.beginPath();
    ctx.ellipse(26, -12, 12, 18, 0.25, 0, Math.PI * 2);
    ctx.fill();
    // Raised trunk
    ctx.strokeStyle = '#F2F2F2';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(60, -8);
    ctx.quadraticCurveTo(84, -36, 66, -54);
    ctx.stroke();
    // Tusk
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(56, 2);
    ctx.quadraticCurveTo(72, 6, 78, -6);
    ctx.stroke();
    // Pillars legs
    ctx.strokeStyle = '#EFEFEF';
    ctx.lineWidth = 14;
    [-40, -18, 16, 36].forEach((lx) => {
      ctx.beginPath();
      ctx.moveTo(lx, 24);
      ctx.lineTo(lx, 62);
      ctx.stroke();
    });
    // Ornamental blanket
    ctx.fillStyle = '#CFCFCF';
    ctx.fillRect(-30, -24, 42, 30);
    // Tiny royal sun star above
    ctx.fillStyle = '#ECECEC';
    ctx.beginPath();
    ctx.arc(0, -54, 7, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === 'tiger') {
    // Chola seated royal tiger
    ctx.fillStyle = '#F2F2F2';
    ctx.beginPath();
    ctx.ellipse(-10, 24, 34, 40, -0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(22, -26, 24, 0, Math.PI * 2);
    ctx.fill();
    // Chest & foreleg
    ctx.lineWidth = 15;
    ctx.strokeStyle = '#F0F0F0';
    ctx.beginPath();
    ctx.moveTo(14, -6);
    ctx.lineTo(28, 56);
    ctx.moveTo(26, 56);
    ctx.lineTo(44, 56);
    ctx.stroke();
    // Snout & ears
    ctx.beginPath();
    ctx.ellipse(42, -22, 12, 9, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(10, -48, 7, 0, Math.PI * 2);
    ctx.arc(28, -46, 6, 0, Math.PI * 2);
    ctx.fill();
    // Tail arcing high
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-36, 46);
    ctx.bezierCurveTo(-74, 24, -72, -32, -38, -50);
    ctx.stroke();
    // Royal parasol dot above
    ctx.fillStyle = '#E0E0E0';
    ctx.beginPath();
    ctx.arc(20, -68, 12, Math.PI, 0);
    ctx.fill();
    // Subtle carved stripes
    ctx.strokeStyle = '#757575';
    ctx.lineWidth = 3;
    [[-16, 4, 2, 12], [-22, 22, -2, 30], [-20, 40, -2, 46]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.stroke();
    });
  } else if (id === 'lotus') {
    // 12-petal Gupta lotus rosette
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 12 : 8;
      const len = ring === 0 ? 74 : 46;
      const wid = ring === 0 ? 17 : 13;
      const col = ring === 0 ? '#DFDFDF' : '#F4F4F4';
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (ring ? Math.PI / count : 0);
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.quadraticCurveTo(wid, -len * 0.55, 0, -len);
        ctx.quadraticCurveTo(-wid, -len * 0.55, 0, -10);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.fillStyle = '#C8C8C8';
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Sun wheel / Chakra
    ctx.strokeStyle = '#EFEFEF';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#F5F5F5';
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.strokeStyle = '#ECECEC';
      ctx.lineWidth = i % 2 === 0 ? 5.5 : 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
      ctx.lineTo(Math.cos(a) * 52, Math.sin(a) * 52);
      ctx.stroke();
      // outer ray dot
      ctx.fillStyle = '#EFEFEF';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 70, Math.sin(a) * 70, i % 2 === 0 ? 4.5 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function makeHeightCanvas(size, side, { name, motto, emblem, seed }) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  // Smooth burnished field with gentle radial dish
  const fldGrad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.44);
  fldGrad.addColorStop(0, '#4A4A4A');
  fldGrad.addColorStop(0.82, '#3C3C3C');
  fldGrad.addColorStop(1, '#313131');
  ctx.fillStyle = fldGrad;
  ctx.fillRect(0, 0, size, size);

  // Raised outer rim
  ctx.strokeStyle = '#DCDCDC';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.458, 0, Math.PI * 2);
  ctx.stroke();

  // Beaded pearl border (classical Indian coin hallmark)
  ctx.fillStyle = '#EEEEEE';
  const beads = 56;
  const br = size * 0.415;
  for (let i = 0; i < beads; i++) {
    const a = (i / beads) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * br, cy + Math.sin(a) * br, 4.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine inner ring
  ctx.strokeStyle = '#B0B0B0';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.39, 0, Math.PI * 2);
  ctx.stroke();

  if (side === 'obv') {
    ctx.save();
    ctx.filter = 'blur(0.9px)';
    drawEmblem(ctx, emblem, cx, cy + 12);
    ctx.restore();

    // Crisp raised top inscription (user's name)
    ctx.save();
    ctx.fillStyle = '#FAFAFA';
    const fontSize = name.length > 13 ? 26 : name.length > 9 ? 31 : 35;
    ctx.font = `600 ${fontSize}px "Cormorant Garamond", Georgia, serif`;
    const span = Math.min(2.15, Math.max(0.75, name.length * 0.175));
    drawArcText(ctx, name, cx, cy, size * 0.312, -Math.PI / 2 - span / 2, -Math.PI / 2 + span / 2, false);
    // Flanking stars & crisp bottom legend
    [cx - 92, cx + 92].forEach((sx) => {
      ctx.beginPath();
      ctx.arc(sx, cy + 114, 3.8, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.font = '600 18px "Inter", system-ui, sans-serif';
    drawArcText(ctx, 'TOSS OF TIME', cx, cy, size * 0.322, Math.PI / 2 + 0.72, Math.PI / 2 - 0.72, true);
    ctx.restore();
  } else {
    // Reverse: Mughal / Gupta ornamental double square cartouche + crisp motto
    ctx.save();
    ctx.strokeStyle = '#E6E6E6';
    ctx.lineWidth = 6;
    const sq = size * 0.255;
    ctx.strokeRect(cx - sq, cy - sq, sq * 2, sq * 2);
    ctx.strokeStyle = '#B8B8B8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(cx - sq + 10, cy - sq + 10, sq * 2 - 20, sq * 2 - 20);
    // Corner lotus pellets
    [[cx - sq, cy - sq], [cx + sq, cy - sq], [cx - sq, cy + sq], [cx + sq, cy + sq]].forEach(([x, y]) => {
      ctx.fillStyle = '#F2F2F2';
      ctx.beginPath();
      ctx.arc(x, y, 6.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Embossed central motto (wraps gracefully into 2 lines if long)
    ctx.fillStyle = '#FAFAFA';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const words = motto.split(/\s+/);
    let lines = [motto];
    if (motto.length > 11 && words.length > 1) {
      const mid = Math.ceil(words.length / 2);
      lines = [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
    }
    const fsz = lines.length > 1 ? 30 : (motto.length > 10 ? 30 : 40);
    ctx.font = `600 ${fsz}px "Cormorant Garamond", Georgia, serif`;
    if (lines.length === 1) {
      ctx.fillText(lines[0], cx, cy + 2);
    } else {
      ctx.fillText(lines[0], cx, cy - 19);
      ctx.fillText(lines[1], cx, cy + 21);
    }

    // Small decorative crown dots above cartouche
    ctx.fillStyle = '#F0F0F0';
    ctx.beginPath();
    ctx.arc(cx, cy - sq - 20, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 18, cy - sq - 16, 3.2, 0, Math.PI * 2);
    ctx.arc(cx + 18, cy - sq - 16, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Rim arcs on reverse
    ctx.font = '600 19px "Cormorant Garamond", Georgia, serif';
    const topSpan = Math.min(2.0, Math.max(0.68, name.length * 0.145));
    drawArcText(ctx, name, cx, cy, size * 0.34, -Math.PI / 2 - topSpan / 2, -Math.PI / 2 + topSpan / 2, false);
    ctx.font = '600 16px "Inter", system-ui, sans-serif';
    drawArcText(ctx, 'ROYAL MINT', cx, cy, size * 0.345, Math.PI / 2 + 0.62, Math.PI / 2 - 0.62, true);
    ctx.restore();
  }

  return c;
}

function derivePBRMaps(heightCanvas, metal, maxAniso) {
  const S = heightCanvas.width;
  const hData = heightCanvas.getContext('2d').getImageData(0, 0, S, S).data;

  const h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) h[i] = hData[i * 4] / 255;

  const cCol = document.createElement('canvas');
  const cNrm = document.createElement('canvas');
  const cOrm = document.createElement('canvas');
  cCol.width = cCol.height = cNrm.width = cNrm.height = cOrm.width = cOrm.height = S;

  const gCol = cCol.getContext('2d');
  const gNrm = cNrm.getContext('2d');
  const gOrm = cOrm.getContext('2d');
  const iCol = gCol.createImageData(S, S);
  const iNrm = gNrm.createImageData(S, S);
  const iOrm = gOrm.createImageData(S, S);

  const strength = 3.1;
  const at = (x, y) => h[Math.max(0, Math.min(S - 1, y)) * S + Math.max(0, Math.min(S - 1, x))];

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = y * S + x;
      const p = idx * 4;
      const v = h[idx];
      // Ultra-fine satin micro-grain so metallic fields gleam cleanly without craters
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const gn = (grain < 0 ? grain + 1 : grain) - 0.5;
      const lift = Math.max(0, Math.min(1, v * 1.12 - 0.08 + gn * 0.025));

      // Albedo: warm burnished highlights vs recessed satin patina
      iCol.data[p] = Math.round(metal.low[0] + (metal.high[0] - metal.low[0]) * lift);
      iCol.data[p + 1] = Math.round(metal.low[1] + (metal.high[1] - metal.low[1]) * lift);
      iCol.data[p + 2] = Math.round(metal.low[2] + (metal.high[2] - metal.low[2]) * lift);
      iCol.data[p + 3] = 255;

      // 3x3 Sobel normal (gentle crisp bevels)
      const tl = at(x - 1, y - 1);
      const tc = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const ml = at(x - 1, y);
      const mr = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const bc = at(x, y + 1);
      const br = at(x + 1, y + 1);
      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      iNrm.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      iNrm.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      iNrm.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      iNrm.data[p + 3] = 255;

      // ORM: R=AO, G=Roughness, B=Metalness
      const ao = Math.max(0.66, Math.min(1, 0.68 + v * 0.34));
      const rough = Math.max(0.20, Math.min(0.78, metal.roughLow + (metal.roughHigh - metal.roughLow) * lift + gn * 0.02));
      iOrm.data[p] = Math.round(ao * 255);
      iOrm.data[p + 1] = Math.round(rough * 255);
      iOrm.data[p + 2] = Math.round(metal.metalness * 255);
      iOrm.data[p + 3] = 255;
    }
  }

  gCol.putImageData(iCol, 0, 0);
  gNrm.putImageData(iNrm, 0, 0);
  gOrm.putImageData(iOrm, 0, 0);

  const mk = (canvas, srgb) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    color: mk(cCol, true),
    normal: mk(cNrm, false),
    orm: mk(cOrm, false),
  };
}

export function normalizeMintOpts(raw = {}) {
  const name = String(raw.name || 'SOVEREIGN').replace(/[^a-zA-Z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 18) || 'SOVEREIGN';
  const motto = String(raw.motto || 'MMXXVI').replace(/[^a-zA-Z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 22) || 'MMXXVI';
  const metalId = METALS[raw.metal] ? raw.metal : 'gold';
  const emblem = EMBLEMS.some((e) => e.id === raw.emblem) ? raw.emblem : 'lion';
  const edge = raw.edge === 'milled' ? 'milled' : 'struck';
  return { name, motto, metal: metalId, emblem, edge };
}

export function createCustomCoin(rawOpts, renderer) {
  const opts = normalizeMintOpts(rawOpts);
  const metal = METALS[opts.metal];
  const seed = hashStr(`${opts.name}|${opts.motto}|${opts.emblem}`);
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() || 4;
  const struck = opts.edge === 'struck';

  const outline = makeOutline(opts.edge, seed % 997);
  const thickness = struck ? 0.088 : 0.078;
  const geo = buildGeometry(outline, { thickness, struck, seed: (seed % 97) + 1 });

  const obvH = makeHeightCanvas(512, 'obv', { ...opts, seed });
  const revH = makeHeightCanvas(512, 'rev', { ...opts, seed: seed + 19 });
  const obvMaps = derivePBRMaps(obvH, metal, maxAniso);
  const revMaps = derivePBRMaps(revH, metal, maxAniso);

  const makeFaceMat = (maps) => new THREE.MeshPhysicalMaterial({
    map: maps.color,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: maps.orm,
    metalnessMap: maps.orm,
    aoMap: maps.orm,
    aoMapIntensity: 0.9,
    roughness: 1,
    metalness: 1,
    envMapIntensity: 1.15,
  });

  const en = edgeNormal(struck ? 'struck' : 'milled').clone();
  en.needsUpdate = true;
  const wallMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(metal.wall[0] / 255, metal.wall[1] / 255, metal.wall[2] / 255, THREE.SRGBColorSpace),
    metalness: metal.metalness,
    roughness: EDGE_ROUGH[opts.metal] ?? 0.36,
    normalMap: en,
    normalScale: new THREE.Vector2(struck ? 0.7 : 0.9, struck ? 0.7 : 0.9),
    envMapIntensity: 1.12,
  });

  const group = new THREE.Group();
  const obv = new THREE.Mesh(geo.obv, makeFaceMat(obvMaps));
  const rev = new THREE.Mesh(geo.rev, makeFaceMat(revMaps));
  const wall = new THREE.Mesh(geo.wall, wallMat);
  obv.castShadow = rev.castShadow = wall.castShadow = true;
  group.add(obv, rev, wall);

  const customTextures = [
    obvMaps.color, obvMaps.normal, obvMaps.orm,
    revMaps.color, revMaps.normal, revMaps.orm,
    en,
  ];
  group.userData = { opts, metal: opts.metal, tint: metal.tint, thickness, customTextures };
  return { group, opts, metal };
}

export function disposeCustomCoin(group) {
  if (!group) return;
  if (Array.isArray(group.userData?.customTextures)) {
    for (const tex of group.userData.customTextures) {
      try { tex.dispose(); } catch { /* ignore */ }
    }
    group.userData.customTextures = [];
  }
  group.traverse((o) => {
    if (o.isMesh) {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    }
  });
}
