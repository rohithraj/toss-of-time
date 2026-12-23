/*
 * Toss ledger & Edge Hall of Fame persistence.
 * Uses localStorage today; REMOTE_BACKEND provides a clean seam for Firestore
 * once Google Cloud / Firebase credentials are connected.
 */
const STATS_KEY = 'tot-stats';
const HALL_KEY = 'tot-edge-hall';

// Plug in a Firestore adapter here when connected.
export const REMOTE_BACKEND = null;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota */
  }
}

const num = (v, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);

export function loadStats() {
  const raw = readJson(STATS_KEY, null);
  return {
    tosses: Math.max(0, num(raw?.tosses)),
    heads: Math.max(0, num(raw?.heads)),
    tails: Math.max(0, num(raw?.tails)),
    edges: Math.max(0, num(raw?.edges)),
    streak: Math.max(0, num(raw?.streak)),
    streakSide: num(raw?.streakSide, -1),
    diaconis: !!raw?.diaconis,
  };
}

export function saveStats(stats) {
  writeJson(STATS_KEY, stats);
}

export function recordToss(stats, { face, edge }) {
  stats.tosses++;
  if (edge) stats.edges++;
  else if (face) stats.tails++;
  else stats.heads++;
  const side = edge ? 2 : face;
  stats.streak = side === stats.streakSide ? stats.streak + 1 : 1;
  stats.streakSide = side;
  saveStats(stats);
  if (REMOTE_BACKEND?.recordToss) {
    Promise.resolve(REMOTE_BACKEND.recordToss({ face, edge })).catch(() => {});
  }
  return side;
}

export function sanitizeEngraving(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  const words = clean ? clean.split(' ').slice(0, 5) : [];
  return words.join(' ').slice(0, 42).trim();
}

export function getEdgeHall() {
  const list = readJson(HALL_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item.coinId === 'string')
    .slice(0, 20);
}

export function saveEdgeEngraving({ coinId, coinTitle, centuryLabel, engraving }) {
  const clean = sanitizeEngraving(engraving);
  const entry = {
    coinId: String(coinId || ''),
    coinTitle: String(coinTitle || '').slice(0, 80),
    centuryLabel: String(centuryLabel || '').slice(0, 40),
    engraving: clean,
    at: new Date().toISOString(),
  };
  const hall = [entry, ...getEdgeHall().filter((x) => !(x.coinId === entry.coinId && x.engraving === entry.engraving))].slice(0, 20);
  writeJson(HALL_KEY, hall);
  if (REMOTE_BACKEND?.saveEdgeEngraving) {
    Promise.resolve(REMOTE_BACKEND.saveEdgeEngraving(entry)).catch(() => {});
  }
  return entry;
}

export function getStatsSummary(stats = loadStats()) {
  const decisive = stats.heads + stats.tails;
  const headsPct = decisive > 0 ? Math.round((stats.heads / decisive) * 100) : 0;
  const tailsPct = decisive > 0 ? 100 - headsPct : 0;
  return { ...stats, headsPct, tailsPct, decisive };
}

export function formatLedgerWhisper(stats = loadStats()) {
  const s = getStatsSummary(stats);
  if (s.tosses === 0) return 'Toss to begin your record.';
  const parts = [`${s.tosses.toLocaleString('en-IN')} ${s.tosses === 1 ? 'toss' : 'tosses'}`];
  if (s.decisive > 0) parts.push(`${s.headsPct}% Heads · ${s.tailsPct}% Tails`);
  if (s.edges > 0) parts.push(`${s.edges} edge ${s.edges === 1 ? 'landing' : 'landings'}`);
  return parts.join(' · ');
}
