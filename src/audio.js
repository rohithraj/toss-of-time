/*
 * Synthesised metallic sounds (no audio files): a thumb-flick "ting" and a
 * soft landing chime, built from inharmonic partials like a real struck disc.
 */
let ctx = null;
let master = null;
let muted = false;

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

export const sound = {
  unlock() { ensure(); },
  flick(metal = 'silver') {
    click(0.35, 0, 1800);
    const f0 = { gold: 2350, silver: 2650, copper: 1900, bronze: 1900, brass: 2200, nickel: 2800, steel: 3000 }[metal] || 2400;
    ring({ f0, gain: 0.16, decay: 0.9, bright: 0.8 });
  },
  catch(metal = 'silver') {
    const f0 = { gold: 1500, silver: 1750, copper: 1250, bronze: 1250, brass: 1450, nickel: 1900, steel: 2000 }[metal] || 1600;
    click(0.12, 0, 3000);
    ring({ f0, gain: 0.1, decay: 1.4, bright: 0.55 });
  },
  settle() { click(0.06, 0, 4000); },
  tap() { click(0.08, 0, 5000); },
  set muted(v) { muted = v; },
  get muted() { return muted; },
};

export function haptic(pattern) {
  if (muted) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
}
