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
    // Jahangir-inspired heraldic Lion & Rising Sun
    // 1. Sun disc + 15 tapered triangular rays behind the lion
    const sunX = -6;
    const sunY = -16;
    ctx.fillStyle = '#C4C4C4';
    for (let i = 0; i < 15; i++) {
      const a = Math.PI * 0.94 + (i / 14) * Math.PI * 1.12;
      const spread = 0.045;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a - spread) * 38, sunY + Math.sin(a - spread) * 38);
      ctx.lineTo(sunX + Math.cos(a) * 64, sunY + Math.sin(a) * 64);
      ctx.lineTo(sunX + Math.cos(a + spread) * 38, sunY + Math.sin(a + spread) * 38);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#B0B0B0';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 36, 0, Math.PI * 2);
    ctx.fill();

    // Helper paths reused for carved shadow groove + bright relief pass
    const traceBody = () => {
      ctx.beginPath();
      // Spine & rump
      ctx.moveTo(14, -14);
      ctx.bezierCurveTo(-4, -16, -26, -18, -46, -10);
      ctx.bezierCurveTo(-56, -6, -58, 6, -50, 14);
      // Tucked belly to deep chest
      ctx.bezierCurveTo(-38, 18, -24, 16, -10, 15);
      ctx.bezierCurveTo(6, 14, 20, 18, 32, 16);
      ctx.bezierCurveTo(40, 10, 40, -6, 30, -14);
      ctx.closePath();
    };

    const traceFarHind = () => {
      ctx.beginPath();
      ctx.moveTo(-36, 6);
      ctx.bezierCurveTo(-32, 20, -28, 32, -24, 48);
      ctx.lineTo(-14, 52);
      ctx.quadraticCurveTo(-8, 56, -14, 59);
      ctx.lineTo(-27, 58);
      ctx.bezierCurveTo(-34, 48, -40, 32, -46, 14);
      ctx.closePath();
    };

    const traceNearHind = () => {
      ctx.beginPath();
      ctx.moveTo(-48, -2);
      ctx.bezierCurveTo(-58, 6, -62, 20, -56, 32);
      ctx.bezierCurveTo(-52, 40, -48, 46, -46, 52);
      ctx.lineTo(-30, 54);
      ctx.quadraticCurveTo(-24, 58, -30, 61);
      ctx.lineTo(-47, 60);
      ctx.bezierCurveTo(-54, 58, -56, 48, -62, 34);
      ctx.bezierCurveTo(-68, 20, -62, 2, -52, -8);
      ctx.closePath();
    };

    const traceFarFore = () => {
      ctx.beginPath();
      ctx.moveTo(12, 10);
      ctx.bezierCurveTo(14, 26, 16, 40, 19, 52);
      ctx.lineTo(31, 53);
      ctx.quadraticCurveTo(37, 57, 31, 60);
      ctx.lineTo(15, 60);
      ctx.bezierCurveTo(10, 56, 8, 40, 4, 14);
      ctx.closePath();
    };

    const traceNearFore = () => {
      ctx.beginPath();
      ctx.moveTo(26, 2);
      ctx.bezierCurveTo(38, 4, 48, 6, 56, 13);
      ctx.bezierCurveTo(62, 18, 65, 24, 62, 29);
      ctx.quadraticCurveTo(58, 34, 53, 30);
      ctx.bezierCurveTo(49, 25, 48, 19, 43, 17);
      ctx.bezierCurveTo(36, 15, 28, 15, 20, 14);
      ctx.closePath();
    };

    const traceTail = () => {
      ctx.beginPath();
      ctx.moveTo(-48, -8);
      ctx.bezierCurveTo(-72, -16, -78, -38, -66, -49);
      ctx.bezierCurveTo(-59, -55, -50, -54, -46, -50);
    };

    const traceOuterMane = () => {
      ctx.beginPath();
      ctx.moveTo(26, -38);
      ctx.quadraticCurveTo(18, -42, 13, -34);
      ctx.quadraticCurveTo(5, -36, 4, -27);
      ctx.quadraticCurveTo(-4, -24, 0, -14);
      ctx.quadraticCurveTo(-6, -6, 3, 2);
      ctx.quadraticCurveTo(0, 12, 12, 15);
      ctx.quadraticCurveTo(22, 24, 34, 16);
      ctx.quadraticCurveTo(44, 14, 44, 2);
      ctx.bezierCurveTo(46, -12, 42, -30, 26, -38);
      ctx.closePath();
    };

    const traceHead = () => {
      ctx.beginPath();
      // Crown to ear
      ctx.moveTo(30, -34);
      ctx.quadraticCurveTo(32, -41, 36, -36);
      ctx.quadraticCurveTo(40, -34, 44, -31);
      // Straight noble nose bridge
      ctx.lineTo(62, -23);
      ctx.quadraticCurveTo(66, -21, 65, -16);
      // Squared muzzle & chin
      ctx.lineTo(62, -12);
      ctx.quadraticCurveTo(58, -9, 51, -10);
      ctx.quadraticCurveTo(44, -10, 38, -14);
      ctx.lineTo(30, -24);
      ctx.closePath();
    };

    // 2. Dark recessed separation groove so the lion lifts cleanly off the sun
    ctx.strokeStyle = '#3C3C3C';
    ctx.fillStyle = '#3C3C3C';
    ctx.lineWidth = 6.5;
    traceTail(); ctx.stroke();
    traceBody(); ctx.stroke();
    traceOuterMane(); ctx.stroke();
    traceHead(); ctx.stroke();

    // 3. Far limbs (slightly recessed tone for sculptural depth)
    ctx.fillStyle = '#CECECE';
    traceFarHind(); ctx.fill();
    ctx.fillStyle = '#D4D4D4';
    traceFarFore(); ctx.fill();

    // 4. Heraldic S-curved tail & teardrop tuft
    ctx.strokeStyle = '#EDEDED';
    ctx.lineWidth = 5.4;
    traceTail(); ctx.stroke();
    ctx.fillStyle = '#F5F5F5';
    ctx.beginPath();
    ctx.moveTo(-48, -50);
    ctx.bezierCurveTo(-42, -57, -34, -53, -38, -45);
    ctx.bezierCurveTo(-42, -41, -46, -45, -48, -50);
    ctx.fill();

    // 5. Torso & muscular near legs
    ctx.fillStyle = '#F2F2F2';
    traceBody(); ctx.fill();
    ctx.fillStyle = '#EFEFEF';
    traceNearHind(); ctx.fill();
    ctx.fillStyle = '#F5F5F5';
    traceNearFore(); ctx.fill();

    // 6. Lush layered mane & sculpted locks
    ctx.fillStyle = '#E4E4E4';
    traceOuterMane(); ctx.fill();

    ctx.fillStyle = '#FAFAFA';
    ctx.beginPath();
    ctx.moveTo(28, -32);
    ctx.bezierCurveTo(14, -28, 8, -12, 14, 4);
    ctx.bezierCurveTo(22, 12, 34, 10, 40, -2);
    ctx.bezierCurveTo(42, -16, 38, -28, 28, -32);
    ctx.fill();

    // Carved mane grooves for fine relief texture
    ctx.strokeStyle = '#8A8A8A';
    ctx.lineWidth = 1.6;
    [
      [[22, -28], [14, -22], [11, -13]],
      [[26, -21], [17, -13], [14, -2]],
      [[29, -12], [22, -4], [20, 7]],
      [[34, -4], [30, 5], [29, 13]],
    ].forEach(([p0, p1, p2]) => {
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
      ctx.stroke();
    });

    // 7. Regal feline profile head
    ctx.fillStyle = '#F7F7F7';
    traceHead(); ctx.fill();

    // Ear hollow, eye recess, nostril & muzzle line
    ctx.fillStyle = '#707070';
    ctx.beginPath();
    ctx.arc(34, -33, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#555555';
    ctx.beginPath();
    ctx.ellipse(49, -23, 3.0, 1.9, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6A6A6A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(62, -15);
    ctx.quadraticCurveTo(56, -14, 52, -15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(45, -26);
    ctx.quadraticCurveTo(49, -28, 53, -25);
    ctx.stroke();

    // Tiny paw-toe notches on planted & raised paws
    ctx.strokeStyle = '#909090';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-36, 56); ctx.lineTo(-32, 59);
    ctx.moveTo(-20, 55); ctx.lineTo(-16, 58);
    ctx.moveTo(25, 55); ctx.lineTo(29, 58);
    ctx.moveTo(57, 25); ctx.lineTo(60, 29);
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
  const scale = size / 512;

  // Smooth burnished field with gentle radial dish
  const fldGrad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, size * 0.44);
  fldGrad.addColorStop(0, '#4A4A4A');
  fldGrad.addColorStop(0.82, '#3C3C3C');
  fldGrad.addColorStop(1, '#313131');
  ctx.fillStyle = fldGrad;
  ctx.fillRect(0, 0, size, size);

  // Raised outer rim
  ctx.strokeStyle = '#DCDCDC';
  ctx.lineWidth = 22 * scale;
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
    ctx.arc(cx + Math.cos(a) * br, cy + Math.sin(a) * br, 4.1 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine inner ring
  ctx.strokeStyle = '#B0B0B0';
  ctx.lineWidth = 2.5 * scale;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.39, 0, Math.PI * 2);
  ctx.stroke();

  if (side === 'obv') {
    ctx.save();
    ctx.translate(cx, cy + 12 * scale);
    ctx.scale(scale, scale);
    ctx.filter = 'blur(0.85px)';
    drawEmblem(ctx, emblem, 0, 0);
    ctx.restore();

    // Crisp raised top inscription (user's name), or subtle classical 3-pellet crown when blank
    ctx.save();
    ctx.fillStyle = '#FAFAFA';
    if (name.length > 0) {
      const fontSize = Math.round((name.length > 13 ? 26 : name.length > 9 ? 31 : 35) * scale);
      ctx.font = `600 ${fontSize}px "Cormorant Garamond", Georgia, serif`;
      const span = Math.min(2.15, Math.max(0.75, name.length * 0.175));
      drawArcText(ctx, name, cx, cy, size * 0.312, -Math.PI / 2 - span / 2, -Math.PI / 2 + span / 2, false);
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.315, 5.2 * scale, 0, Math.PI * 2);
      ctx.arc(cx - 18 * scale, cy - size * 0.308, 3.0 * scale, 0, Math.PI * 2);
      ctx.arc(cx + 18 * scale, cy - size * 0.308, 3.0 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    // Flanking stars centered on the left/right horizon beside the emblem
    [cx - 134 * scale, cx + 134 * scale].forEach((sx) => {
      ctx.beginPath();
      ctx.arc(sx, cy + 4 * scale, 3.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.font = `600 ${Math.round(18 * scale)}px "Inter", system-ui, sans-serif`;
    drawArcText(ctx, 'TOSS OF TIME', cx, cy, size * 0.322, Math.PI / 2 + 0.72, Math.PI / 2 - 0.72, true);
    ctx.restore();
  } else {
    const scale = size / 512;
    // Reverse: Mughal / Gupta ornamental double square cartouche + crisp motto or rosette
    ctx.save();
    ctx.strokeStyle = '#E6E6E6';
    ctx.lineWidth = 6 * scale;
    const sq = size * 0.255;
    ctx.strokeRect(cx - sq, cy - sq, sq * 2, sq * 2);
    ctx.strokeStyle = '#B8B8B8';
    ctx.lineWidth = 2.5 * scale;
    ctx.strokeRect(cx - sq + 10 * scale, cy - sq + 10 * scale, sq * 2 - 20 * scale, sq * 2 - 20 * scale);
    // Corner lotus pellets
    [[cx - sq, cy - sq], [cx + sq, cy - sq], [cx - sq, cy + sq], [cx + sq, cy + sq]].forEach(([x, y]) => {
      ctx.fillStyle = '#F2F2F2';
      ctx.beginPath();
      ctx.arc(x, y, 6.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    });

    if (motto.length > 0) {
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
      const fsz = Math.round((lines.length > 1 ? 30 : (motto.length > 10 ? 30 : 40)) * scale);
      ctx.font = `600 ${fsz}px "Cormorant Garamond", Georgia, serif`;
      if (lines.length === 1) {
        ctx.fillText(lines[0], cx, cy + 2 * scale);
      } else {
        ctx.fillText(lines[0], cx, cy - 19 * scale);
        ctx.fillText(lines[1], cx, cy + 21 * scale);
      }
    } else {
      // Delicate central 4-petal rosette / diamond star when motto is blank
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#F4F4F4';
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2);
        ctx.beginPath();
        ctx.moveTo(0, -10 * scale);
        ctx.quadraticCurveTo(15 * scale, -34 * scale, 0, -56 * scale);
        ctx.quadraticCurveTo(-15 * scale, -34 * scale, 0, -10 * scale);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#E0E0E0';
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(0, -10 * scale);
        ctx.quadraticCurveTo(9 * scale, -26 * scale, 0, -38 * scale);
        ctx.quadraticCurveTo(-9 * scale, -26 * scale, 0, -10 * scale);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#FAFAFA';
      ctx.beginPath();
      ctx.arc(0, 0, 11 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Small decorative crown dots above cartouche
    ctx.fillStyle = '#F0F0F0';
    ctx.beginPath();
    ctx.arc(cx, cy - sq - 20 * scale, 5.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx - 18 * scale, cy - sq - 16 * scale, 3.2 * scale, 0, Math.PI * 2);
    ctx.arc(cx + 18 * scale, cy - sq - 16 * scale, 3.2 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Rim arcs on reverse
    if (name.length > 0) {
      ctx.font = `600 ${Math.round(19 * scale)}px "Cormorant Garamond", Georgia, serif`;
      const topSpan = Math.min(2.0, Math.max(0.68, name.length * 0.145));
      drawArcText(ctx, name, cx, cy, size * 0.34, -Math.PI / 2 - topSpan / 2, -Math.PI / 2 + topSpan / 2, false);
    }
    ctx.font = `600 ${Math.round(16 * scale)}px "Inter", system-ui, sans-serif`;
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
  const name = String(raw.name || '').replace(/[^a-zA-Z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 18);
  const motto = String(raw.motto || '').replace(/[^a-zA-Z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 22);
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

function sampleOutlineVal(outline, theta) {
  const n = outline.length;
  let f = (theta / (Math.PI * 2)) * n;
  f = ((f % n) + n) % n;
  const i = Math.floor(f);
  const t = f - i;
  return outline[i] * (1 - t) + outline[(i + 1) % n] * t;
}

function renderShadedObverseCanvas(opts, size = 640) {
  const metal = METALS[opts.metal];
  const seed = hashStr(`${opts.name}|${opts.motto}|${opts.emblem}`);
  const outline = makeOutline(opts.edge, seed % 997);
  const hCanvas = makeHeightCanvas(size, 'obv', { ...opts, seed });
  const hData = hCanvas.getContext('2d').getImageData(0, 0, size, size).data;
  const h = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) h[i] = hData[i * 4] / 255;

  const out = document.createElement('canvas');
  out.width = out.height = size;
  const g = out.getContext('2d');
  const img = g.createImageData(size, size);

  const half = size / 2;
  const baseR = size * 0.478;
  const at = (x, y) => h[Math.max(0, Math.min(size - 1, y)) * size + Math.max(0, Math.min(size - 1, x))];

  // Studio lights (key upper-left, soft cool fill lower-right)
  const l1Len = Math.hypot(-0.42, 0.56, 0.71);
  const l1x = -0.42 / l1Len;
  const l1y = 0.56 / l1Len;
  const l1z = 0.71 / l1Len;

  const h1x = l1x;
  const h1y = l1y;
  const h1z = l1z + 1;
  const h1Len = Math.hypot(h1x, h1y, h1z);
  const hx = h1x / h1Len;
  const hy = h1y / h1Len;
  const hz = h1z / h1Len;

  const l2Len = Math.hypot(0.55, -0.35, 0.75);
  const l2x = 0.55 / l2Len;
  const l2y = -0.35 / l2Len;
  const l2z = 0.75 / l2Len;

  const strength = 3.4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dxp = x - half;
      const dyp = y - half;
      const dist = Math.hypot(dxp, dyp);
      const th = Math.atan2(dyp, dxp);
      const edgeR = sampleOutlineVal(outline, th) * baseR;
      const edgeDist = edgeR - dist;
      if (edgeDist < -1.2) continue;

      const idx = y * size + x;
      const p = idx * 4;
      const alpha = Math.max(0, Math.min(1, (edgeDist + 1.2) / 1.8));
      const v = h[idx];
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const gn = (grain < 0 ? grain + 1 : grain) - 0.5;
      const lift = Math.max(0, Math.min(1, v * 1.12 - 0.08 + gn * 0.025));

      const rBase = metal.low[0] + (metal.high[0] - metal.low[0]) * lift;
      const gBase = metal.low[1] + (metal.high[1] - metal.low[1]) * lift;
      const bBase = metal.low[2] + (metal.high[2] - metal.low[2]) * lift;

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
      let ny = -dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;

      const d1 = Math.max(0, nx * l1x + ny * l1y + nz * l1z);
      const d2 = Math.max(0, nx * l2x + ny * l2y + nz * l2z);
      const spec = Math.pow(Math.max(0, nx * hx + ny * hy + nz * hz), 18) * 0.42;
      const bevel = Math.min(1, 0.72 + Math.max(0, edgeDist) / 28);
      // Diagonal metallic sheen sweep across the coin disc
      const sweep = 0.94 + 0.14 * Math.exp(-Math.pow((dxp * 0.65 - dyp * 0.75) / (size * 0.28), 2));
      const lit = (0.48 + d1 * 0.62 + d2 * 0.24) * bevel * sweep;

      img.data[p] = Math.min(255, Math.round(rBase * lit + metal.high[0] * spec * 0.55));
      img.data[p + 1] = Math.min(255, Math.round(gBase * lit + metal.high[1] * spec * 0.55));
      img.data[p + 2] = Math.min(255, Math.round(bBase * lit + metal.high[2] * spec * 0.45));
      img.data[p + 3] = Math.round(alpha * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

export async function renderMintedCoinShareBlob(rawOpts) {
  try { await document.fonts?.ready; } catch { /* ignore */ }
  const opts = normalizeMintOpts(rawOpts);
  const metal = METALS[opts.metal];

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Museum parchment background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F6F3EC');
  bg.addColorStop(1, '#EBE4D7');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W / 2, 470, 50, W / 2, 470, 500);
  glow.addColorStop(0, 'rgba(255, 252, 244, 0.92)');
  glow.addColorStop(1, 'rgba(241, 238, 232, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Double antique-gold hairline border
  ctx.strokeStyle = 'rgba(168, 128, 48, 0.50)';
  ctx.lineWidth = 2;
  roundRect(ctx, 48, 48, W - 96, H - 96, 22);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(168, 128, 48, 0.24)';
  ctx.lineWidth = 1;
  roundRect(ctx, 64, 64, W - 128, H - 128, 16);
  ctx.stroke();

  // Top eyebrow
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9A7428';
  ctx.font = '500 20px "Inter", system-ui, sans-serif';
  ctx.fillText('THE ROYAL MINT  ·  TOSS OF TIME', W / 2, 134);

  ctx.strokeStyle = 'rgba(168, 128, 48, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 44, 158);
  ctx.lineTo(W / 2 + 44, 158);
  ctx.stroke();

  // Gleaming obverse (name side) medallion centerpiece
  const coinCanvas = renderShadedObverseCanvas(opts, 640);
  const coinDraw = 520;
  const cx = W / 2;
  const cy = 472;

  ctx.save();
  ctx.shadowColor = 'rgba(65, 45, 12, 0.26)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 20;
  ctx.drawImage(coinCanvas, cx - coinDraw / 2, cy - coinDraw / 2, coinDraw, coinDraw);
  ctx.restore();

  // Metal & strike metadata
  const strikeWord = opts.edge === 'milled' ? 'MILLED EDGE' : 'HAND-STRUCK';
  ctx.fillStyle = '#9A7428';
  ctx.font = '500 18px "Inter", system-ui, sans-serif';
  ctx.fillText(`${metal.label.toUpperCase()}  ·  ${strikeWord}`, W / 2, 804);

  // Bold & funny proclamation headline (two balanced lines)
  ctx.fillStyle = '#1D1B18';
  ctx.font = '400 62px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('“This is my rule, my kingdom,', W / 2, 888);
  const endY = 962;
  ctx.fillText('and my coin.”', W / 2, endY);

  // Personalized subline
  ctx.fillStyle = '#4E4A43';
  ctx.font = 'italic 400 32px "Cormorant Garamond", Georgia, serif';
  const sub = opts.name
    ? `Struck in the name of ${opts.name}${opts.motto ? ` · ${opts.motto}` : ''}`
    : `Struck at The Royal Mint${opts.motto ? ` · ${opts.motto}` : ''}`;
  wrapCentered(ctx, sub, W / 2, endY + 64, W - 180, 40);

  // Footer rule & link
  ctx.strokeStyle = 'rgba(29, 27, 24, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(200, 1138);
  ctx.lineTo(W - 200, 1138);
  ctx.stroke();

  ctx.fillStyle = '#7A756C';
  ctx.font = '400 24px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Strike your own coin at The Royal Mint', W / 2, 1196);

  ctx.fillStyle = '#9A7428';
  ctx.font = '500 18px "Inter", system-ui, sans-serif';
  ctx.fillText('rohithraj.github.io/toss-of-time/mint/', W / 2, 1244);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
