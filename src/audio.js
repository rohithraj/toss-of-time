/*
 * Synthesised metallic coin sounds and subtle century soundscapes (no audio files):
 * thumb-flick "ting", landing chime, and a 3–4s acoustic signature per century.
 */
let ctx = null;
let master = null;
let muted = false;
let eraMaster = null;
let eraNodes = [];
let eraCleanupTimer = 0;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// partial ratios of a thin metal disc (approximate, inharmonic)
const DISC = [1, 1.59, 2.14, 2.65, 3.16, 3.65, 4.15];

function ring({ f0, gain, decay, partials = DISC, bright = 1, when = 0 }) {
  const c = ensure();
  if (!c || muted) return;
  const t0 = c.currentTime + when;
  partials.forEach((r, i) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f0 * r * (1 + (Math.random() - 0.5) * 0.004);
    const g = c.createGain();
    const amp = gain * Math.pow(0.62, i) * (i === 0 ? 1 : bright);
    const d = decay * Math.pow(0.78, i);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(amp, t0 + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(g).connect(master);
    o.start(t0);
    o.stop(t0 + d + 0.05);
  });
}

function click(gain = 0.25, when = 0, hp = 2500) {
  const c = ensure();
  if (!c || muted) return;
  const t0 = c.currentTime + when;
  const len = Math.floor(c.sampleRate * 0.03);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
  const s = c.createBufferSource();
  s.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = c.createGain();
  g.gain.value = gain;
  s.connect(f).connect(g).connect(master);
  s.start(t0);
}

// ---------- Sound of the Century synthesis helpers ----------
function stopEra(fadeSec = 0.25) {
  clearTimeout(eraCleanupTimer);
  const prevMaster = eraMaster;
  const prevNodes = eraNodes;
  eraMaster = null;
  eraNodes = [];
  if (!prevMaster || !ctx) return;
  try {
    const now = ctx.currentTime;
    prevMaster.gain.cancelScheduledValues(now);
    prevMaster.gain.setValueAtTime(Math.max(0.0001, prevMaster.gain.value), now);
    prevMaster.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.02, fadeSec));
  } catch { /* ignore */ }
  eraCleanupTimer = setTimeout(() => {
    for (const n of prevNodes) {
      try { n.stop?.(); } catch { /* already stopped */ }
      try { n.disconnect?.(); } catch { /* ignore */ }
    }
    try { prevMaster.disconnect(); } catch { /* ignore */ }
  }, (fadeSec + 0.08) * 1000);
}

function track(node) {
  eraNodes.push(node);
  return node;
}

function pluckedString(c, dest, freq, t0, dur = 1.8, amp = 0.08, bright = 1) {
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(freq * (4.5 * bright), t0);
  lp.frequency.exponentialRampToValueAtTime(Math.max(220, freq * 1.4), t0 + dur * 0.75);
  lp.connect(dest);

  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(amp, t0 + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  env.connect(lp);

  // Subtle jawari harmonic warmth
  [1, 2, 3, 4].forEach((h, i) => {
    const o = track(c.createOscillator());
    o.type = i === 0 ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(freq * h * (1 + (i === 1 ? 0.0025 : 0)), t0);
    o.frequency.exponentialRampToValueAtTime(freq * h * 0.9985, t0 + dur);
    const hg = c.createGain();
    hg.gain.value = Math.pow(0.45, i) * (i === 0 ? 1 : bright * 0.7);
    o.connect(hg).connect(env);
    o.start(t0);
    o.stop(t0 + dur + 0.06);
  });
}

function tanpuraDrone(c, dest, f0, t0, dur = 3.4, amp = 0.045) {
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = f0 * 5.2;
  lp.Q.value = 1.1;
  lp.connect(dest);

  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(amp, t0 + 0.35);
  env.gain.setValueAtTime(amp, t0 + dur * 0.55);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  env.connect(lp);

  [f0, f0 * 1.498, f0 * 2].forEach((f, idx) => {
    const o = track(c.createOscillator());
    o.type = 'sawtooth';
    o.frequency.value = f * (1 + (idx === 2 ? 0.0018 : -0.001));
    const g = c.createGain();
    g.gain.value = idx === 1 ? 0.6 : idx === 2 ? 0.35 : 0.7;
    o.connect(g).connect(env);
    o.start(t0);
    o.stop(t0 + dur + 0.08);
  });
}

function templeBell(c, dest, f0, t0, dur = 3.2, amp = 0.09) {
  const partials = [
    [1.0, 1.0, 1.0],
    [2.0, 0.52, 0.82],
    [2.76, 0.34, 0.68],
    [4.07, 0.2, 0.48],
  ];
  partials.forEach(([r, gScale, dScale]) => {
    const o = track(c.createOscillator());
    o.type = 'sine';
    o.frequency.value = f0 * r;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(amp * gScale, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * dScale);
    o.connect(g).connect(dest);
    o.start(t0);
    o.stop(t0 + dur * dScale + 0.08);
  });
}

function breathyReed(c, dest, f0, f1, t0, dur = 2.1, amp = 0.06, centerScale = 2.1) {
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(f0 * centerScale, t0);
  bp.frequency.linearRampToValueAtTime(f1 * centerScale, t0 + dur * 0.45);
  bp.Q.value = 3.2;
  bp.connect(dest);

  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(amp, t0 + 0.22);
  env.gain.setValueAtTime(amp * 0.88, t0 + dur * 0.62);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  env.connect(bp);

  const o = track(c.createOscillator());
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.48);
  const vib = track(c.createOscillator());
  const vibG = c.createGain();
  vib.frequency.value = 4.6;
  vibG.gain.value = f1 * 0.007;
  vib.connect(vibG).connect(o.frequency);
  o.connect(env);
  o.start(t0);
  vib.start(t0);
  o.stop(t0 + dur + 0.08);
  vib.stop(t0 + dur + 0.08);
}

function softSurf(c, dest, t0, dur = 3.2, amp = 0.05, centerHz = 420) {
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  // gentle pink-ish noise
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.950 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.015) * 2.1;
  }
  const src = track(c.createBufferSource());
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(centerHz * 0.72, t0);
  bp.frequency.linearRampToValueAtTime(centerHz * 1.28, t0 + dur * 0.45);
  bp.frequency.linearRampToValueAtTime(centerHz * 0.65, t0 + dur);
  bp.Q.value = 0.9;
  const env = c.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(amp, t0 + dur * 0.38);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(bp).connect(env).connect(dest);
  src.start(t0);
  src.stop(t0 + dur + 0.05);
}

function softPulse(c, dest, f0 = 96, t0 = 0, amp = 0.09, decay = 0.18) {
  const o = track(c.createOscillator());
  o.type = 'sine';
  o.frequency.setValueAtTime(f0 * 1.5, t0);
  o.frequency.exponentialRampToValueAtTime(f0, t0 + 0.045);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(amp, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
  o.connect(g).connect(dest);
  o.start(t0);
  o.stop(t0 + decay + 0.05);
}

function playEra(century) {
  if (muted) return;
  const c = ensure();
  if (!c) return;
  stopEra(0.18);

  const dest = c.createGain();
  dest.gain.setValueAtTime(0.85, c.currentTime);
  dest.connect(master);
  eraMaster = dest;
  eraNodes = [];

  const t0 = c.currentTime + 0.02;
  const cen = Number(century) || 21;

  if (cen === 1 || cen === 2) {
    // Kushan: deep D2 tanpura drone + slow Silk Road brass fifth chimes
    tanpuraDrone(c, dest, 73.42, t0, 3.6, 0.05);
    templeBell(c, dest, cen === 1 ? 293.66 : 329.63, t0 + 0.06, 2.8, 0.065);
    templeBell(c, dest, 440.0, t0 + 0.68, 2.6, 0.05);
    templeBell(c, dest, 587.33, t0 + 1.32, 2.2, 0.038);
  } else if (cen === 3) {
    // Western Kshatrapas: coastal surf + airy bansuri glide
    softSurf(c, dest, t0, 3.5, 0.06, 480);
    breathyReed(c, dest, 392.0, 440.0, t0 + 0.15, 1.45, 0.065, 1.6);
    breathyReed(c, dest, 440.0, 329.63, t0 + 1.45, 1.55, 0.052, 1.5);
  } else if (cen === 4) {
    // Samudragupta Lyrist: iconic plucked Veena Raag phrase
    tanpuraDrone(c, dest, 130.81, t0, 3.5, 0.038);
    [261.63, 329.63, 392.0, 440.0].forEach((f, i) => {
      pluckedString(c, dest, f, t0 + i * 0.28, 2.0, 0.085 - i * 0.008, 1.05);
    });
  } else if (cen === 5) {
    // Kumaragupta: deeper regal Gupta veena over warm fifth drone
    tanpuraDrone(c, dest, 110.0, t0, 3.6, 0.042);
    [220.0, 277.18, 329.63, 440.0].forEach((f, i) => {
      pluckedString(c, dest, f, t0 + i * 0.3, 2.1, 0.082 - i * 0.007, 0.95);
    });
  } else if (cen >= 6 && cen <= 8) {
    // Alchon Huns / Badami Chalukya / Sind: rock-temple bell & stone fifth resonance
    tanpuraDrone(c, dest, 98.0, t0, 3.5, 0.04);
    templeBell(c, dest, cen === 7 ? 311.13 : 261.63, t0 + 0.04, 3.2, 0.095);
    if (cen === 7) templeBell(c, dest, 466.16, t0 + 0.95, 2.4, 0.05);
    else softSurf(c, dest, t0 + 0.1, 3.0, 0.035, 340);
  } else if (cen === 9 || cen === 10) {
    // Pratihara / Hindu Shahi: tanpura + silver manjira shimmer + plucked fifth
    tanpuraDrone(c, dest, 146.83, t0, 3.4, 0.038);
    pluckedString(c, dest, 293.66, t0 + 0.12, 2.1, 0.075, 1.1);
    pluckedString(c, dest, 440.0, t0 + 0.56, 1.9, 0.06, 1.1);
    templeBell(c, dest, 2480, t0 + 0.28, 1.1, 0.016);
    templeBell(c, dest, 3720, t0 + 0.88, 0.9, 0.012);
  } else if (cen === 11) {
    // Chola Empire: Thanjavur bronze temple bell + subtle Bay of Bengal surf
    softSurf(c, dest, t0, 3.7, 0.065, 380);
    templeBell(c, dest, 420.0, t0 + 0.05, 3.4, 0.11);
    templeBell(c, dest, 630.0, t0 + 1.35, 2.2, 0.042);
  } else if (cen >= 12 && cen <= 14) {
    // Ghurid / Delhi Sultanate: warm wooden rabab modal pluck + soft daf pulse
    [220.0, 233.08, 277.18, 329.63].forEach((f, i) => {
      pluckedString(c, dest, f, t0 + i * 0.32, 1.5, 0.078, 0.72);
    });
    softPulse(c, dest, 92, t0 + 0.02, 0.085, 0.22);
    softPulse(c, dest, 108, t0 + 0.64, 0.06, 0.16);
    if (cen === 14) templeBell(c, dest, 1180, t0 + 0.98, 0.85, 0.026); // subtle dry brass token clink
  } else if (cen === 15) {
    // Vijayanagara: luminous Carnatic veena arpeggio + delicate bell shimmer
    [261.63, 329.63, 392.0, 523.25, 440.0].forEach((f, i) => {
      pluckedString(c, dest, f, t0 + i * 0.2, 1.9, 0.076 - i * 0.006, 1.15);
    });
    templeBell(c, dest, 1046.5, t0 + 0.42, 2.0, 0.025);
  } else if (cen === 16 || cen === 17) {
    // Sher Shah / Mughal Jahangir: regal court tanpura + velvety shehnai/bansuri glide
    tanpuraDrone(c, dest, 146.83, t0, 3.6, 0.046);
    breathyReed(c, dest, 293.66, 369.99, t0 + 0.18, 1.45, 0.068, 2.2);
    breathyReed(c, dest, 369.99, 440.0, t0 + 1.38, 1.65, 0.06, 2.0);
  } else if (cen === 18) {
    // Tipu Sultan, Mysore: southern reed cadence + soft monsoon hush + ceremonial pulse
    softSurf(c, dest, t0, 3.4, 0.048, 620);
    softPulse(c, dest, 82, t0 + 0.04, 0.085, 0.25);
    breathyReed(c, dest, 246.94, 329.63, t0 + 0.22, 1.9, 0.06, 1.9);
  } else if (cen === 19) {
    // 1835 EIC: four soft mechanical mint / pocket-watch ticks into silver chord
    [0, 0.22, 0.44, 0.66].forEach((off, idx) => {
      softPulse(c, dest, idx % 2 === 0 ? 1850 : 1480, t0 + off, 0.022, 0.028);
    });
    templeBell(c, dest, 523.25, t0 + 0.85, 2.2, 0.04);
    templeBell(c, dest, 659.25, t0 + 0.89, 2.1, 0.032);
  } else if (cen === 20) {
    // 1950 First Republic: nostalgic vintage radio interval chime
    tanpuraDrone(c, dest, 130.81, t0, 3.0, 0.024);
    [261.63, 329.63, 392.0, 523.25].forEach((f, i) => {
      const o = track(c.createOscillator());
      o.type = 'triangle';
      o.frequency.value = f;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f * 1.15;
      bp.Q.value = 1.6;
      const g = c.createGain();
      const s = t0 + 0.05 + i * 0.24;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.linearRampToValueAtTime(0.065, s + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 1.45);
      o.connect(bp).connect(g).connect(dest);
      o.start(s);
      o.stop(s + 1.55);
    });
  } else {
    // 21st century: minimal crystalline modern major-9th two-tone chime
    [
      [523.25, 0.02, 1.5, 0.048],
      [783.99, 0.14, 1.6, 0.038],
      [587.33, 0.30, 1.8, 0.032],
    ].forEach(([f, off, d, a]) => {
      const o = track(c.createOscillator());
      o.type = 'sine';
      o.frequency.value = f;
      const g = c.createGain();
      const s = t0 + off;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.linearRampToValueAtTime(a, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, s + d);
      o.connect(g).connect(dest);
      o.start(s);
      o.stop(s + d + 0.06);
    });
  }
}

export const sound = {
  unlock() { ensure(); },
  flick(metal = 'silver') {
    stopEra(0.15);
    click(0.35, 0, 1800);
    const f0 = { gold: 2350, silver: 2650, copper: 1900, bronze: 1900, brass: 2200, nickel: 2800, steel: 3000 }[metal] || 2400;
    ring({ f0, gain: 0.16, decay: 0.9, bright: 0.8 });
  },
  catch(metal = 'silver') {
    const f0 = { gold: 1500, silver: 1750, copper: 1250, bronze: 1250, brass: 1450, nickel: 1900, steel: 2000 }[metal] || 1600;
    click(0.12, 0, 3000);
    ring({ f0, gain: 0.1, decay: 1.4, bright: 0.55 });
  },
  era(century) { playEra(century); },
  stopEra(fadeSec) { stopEra(fadeSec); },
  settle() { click(0.06, 0, 4000); },
  tap() { click(0.08, 0, 5000); },
  set muted(v) {
    muted = !!v;
    if (muted) stopEra(0.1);
  },
  get muted() { return muted; },
};

export function haptic(pattern) {
  if (muted) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
}
