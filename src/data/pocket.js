/*
 * Time-Travel Pocket — transparent, primary-source purchasing-power comparisons.
 * Bullion benchmarks are rounded reference rates used solely to express metal weight
 * in modern rupee terms; never fabricated ancient-to-modern CPI conversions.
 */
export const GOLD_INR_PER_G = 8000;
export const SILVER_INR_PER_G = 95;
const R1950_INR = GOLD_INR_PER_G / 9.9; // 1950 documented rate: ₹99 per 10 g 24K gold

export const POCKET_PRESETS = [
  { amount: 100, label: '₹100', hint: 'Chai & snack' },
  { amount: 500, label: '₹500', hint: 'Meal for two' },
  { amount: 5000, label: '₹5,000', hint: 'Short trip' },
  { amount: 50000, label: '₹50,000', hint: 'Monthly salary' },
];

function fmtCount(n, decimals = 1) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 0.01) return '< 0.01';
  if (n < 1) return n.toFixed(2);
  if (n < 10) return n.toFixed(decimals).replace(/\.0$/, '');
  return Math.round(n).toLocaleString('en-IN');
}

function fmtINR(n) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export function evaluatePocket(coin, rawAmount) {
  const inr = Math.max(1, Math.min(100000000, Number(rawAmount) || 500));
  const id = coin?.id;
  const weightG = Number(coin?.weightG) || 0;
  const metal = coin?.metal || '';
  const bullionValue = metal === 'gold' ? weightG * GOLD_INR_PER_G : metal === 'silver' ? weightG * SILVER_INR_PER_G : 0;
  const inrStr = fmtINR(inr);

  const footnote = 'Metal weight expressed at reference rates of ₹8,000/g gold & ₹95/g silver. Historical items cite surviving primary records only — never estimated CPI.';

  switch (id) {
    case '03': {
      const drachms = inr / (2.27 * SILVER_INR_PER_G);
      const robes = drachms / 12;
      return {
        headline: `≈ ${fmtCount(drachms)} silver drachms`,
        detail: robes >= 0.08
          ? `About ${fmtCount(robes, 2)} monk's yearly cloth robes (Nasik guild record: 12 drachms per robe).`
          : `Less than a tenth of a monk's yearly cloth robe (12 drachms in Nasik guild records).`,
        basis: '2.27 g silver · Western Kshatrapa guild record',
        crossRefs: [],
        footnote,
      };
    }
    case '05': {
      const dinaras = inr / (8.0 * GOLD_INR_PER_G);
      const kulyavapa = dinaras / 3;
      return {
        headline: `≈ ${fmtCount(dinaras, 2)} gold dinaras`,
        detail: kulyavapa >= 0.01
          ? `Roughly ${fmtCount(kulyavapa, 2)} kulyavapa of farmland under Kumaragupta's Damodarpur copper-plate charters (3 dinaras per plot).`
          : `A tiny fraction of a kulyavapa plot (3 gold dinaras ≈ ₹1.92 lakh of gold weight today).`,
        basis: '8.0 g gold · Damodarpur copper-plate charter',
        crossRefs: [],
        footnote,
      };
    }
    case '11': {
      const madai = inr / (4.0 * GOLD_INR_PER_G);
      const kasu = madai * 2;
      const ewes = kasu * 3;
      return {
        headline: `≈ ${fmtCount(madai, 2)} gold madai (${fmtCount(kasu, 2)} kasu)`,
        detail: ewes >= 0.1
          ? `Enough for about ${fmtCount(ewes)} ewes in Thanjavur temple inscriptions (1 kasu = 3 ewes; 1 madai ≈ 2 kasu).`
          : `Below the price of a single ewe at Thanjavur (1 kasu ≈ ₹16,000 in gold weight).`,
        basis: '4.0 g gold · Thanjavur temple inscriptions',
        crossRefs: [],
        footnote,
      };
    }
    case '13': {
      const tankas = inr / (11.07 * SILVER_INR_PER_G);
      const jitals = tankas * 48;
      const wheatMaunds = tankas * 6.4;
      return {
        headline: `≈ ${fmtCount(tankas, 2)} silver tankas (${fmtCount(jitals, 0)} jitals)`,
        detail: `Under Sultanate Delhi grain rates soon after, roughly ${fmtCount(wheatMaunds)} maunds of wheat (1 tanka = 48 jitals ≈ 6.4 maunds).`,
        basis: '11.07 g silver · Delhi Sultanate grain rates',
        crossRefs: [],
        footnote,
      };
    }
    case '14': {
      const decreeTankas = inr / (11.07 * SILVER_INR_PER_G);
      return {
        headline: `Decreed: ≈ ${fmtCount(decreeTankas, 2)} silver tankas`,
        detail: `By royal order each brass token equalled 1 silver tanka (≈ ${fmtINR(11.07 * SILVER_INR_PER_G)} of silver today). After mass forgery, Barani records them rejected like pebbles within three years.`,
        basis: 'Fiat brass token · Ziya al-Din Barani chronicle',
        crossRefs: [],
        footnote,
      };
    }
    case '15': {
      const pagodas = inr / (3.4 * GOLD_INR_PER_G);
      const fanams = pagodas * 10;
      const fowls = fanams * 3;
      return {
        headline: `≈ ${fmtCount(pagodas, 2)} gold pagodas (${fmtCount(fanams)} fanams)`,
        detail: fowls >= 0.2
          ? `About ${fmtCount(fowls)} fowls in Vijayanagara markets (Domingo Paes recorded 1 fanam buying 3 fowls).`
          : `Under one fowl at Vijayanagara (1 pagoda = 10 fanams).`,
        basis: '3.4 g gold · Domingo Paes account (1520s)',
        crossRefs: [],
        footnote,
      };
    }
    case '16': {
      const rupiyas = inr / (11.5 * SILVER_INR_PER_G);
      const dams = rupiyas * 40;
      const wheatKg = rupiyas * 80;
      return {
        headline: `≈ ${fmtCount(rupiyas, 2)} silver rupiyas (${fmtCount(dams, 0)} dams)`,
        detail: `On the same rupee standard recorded in the Ain-i-Akbari, enough for roughly ${fmtCount(wheatKg)} kg (~${fmtCount(rupiyas * 3.3, 1)} maunds) of wheat.`,
        basis: '11.5 g silver · Ain-i-Akbari rupee standard',
        crossRefs: [],
        footnote,
      };
    }
    case '17': {
      const mohurs = inr / (10.9 * GOLD_INR_PER_G);
      const silverRupees = mohurs * 14.5;
      return {
        headline: `≈ ${fmtCount(mohurs, 2)} gold mohurs`,
        detail: `Valued in Mughal treasuries at roughly ${fmtCount(silverRupees)} silver rupees (14–15 per mohur). A ceremonial treasury piece, rarely spent in daily bazaars.`,
        basis: '10.9 g gold · Mughal treasury exchange rate',
        crossRefs: [],
        footnote,
      };
    }
    case '19': {
      const rupees = inr / (11.66 * SILVER_INR_PER_G);
      const sepoyDays = (rupees / 7) * 30;
      return {
        headline: `≈ ${fmtCount(rupees, 2)} silver rupees (1835)`,
        detail: `Roughly ${fmtCount(sepoyDays)} days of pay for an East India Company infantry sepoy, who earned ₹7 a month.`,
        basis: '11.66 g silver · 1835 EIC infantry pay roll',
        crossRefs: [],
        footnote,
      };
    }
    case '20': {
      const r1950 = inr / R1950_INR;
      const letters = r1950 * (16 / 1.5);
      return {
        headline: `≈ ₹${fmtCount(r1950, 2)} in 1950 (gold parity)`,
        detail: `Anchored to 1950 gold (₹99 per 10 g), enough for roughly ${fmtCount(letters)} inland letters at 1½ annas each.`,
        basis: '1950 gold rate (₹99 / 10 g) · Postal tariff',
        crossRefs: [],
        footnote,
      };
    }
    case '21': {
      const r1950 = inr / R1950_INR;
      const letters = r1950 * (16 / 1.5);
      const wheatKg1540 = (inr / (11.5 * SILVER_INR_PER_G)) * 80;
      const ewes1014 = (inr / (4.0 * GOLD_INR_PER_G)) * 6;
      return {
        headline: `${inrStr} face value today`,
        detail: `Carried backward by gold and silver weight, the same sum spans three documented eras:`,
        basis: 'Face value vs. bullion-anchored primary records',
        crossRefs: [
          { era: '1950 Republic', text: `≈ ${fmtCount(letters)} inland letters (1½ annas each)` },
          { era: '1540s Sur / Mughal', text: `≈ ${fmtCount(wheatKg1540)} kg of wheat (Ain-i-Akbari)` },
          { era: '1014 CE Chola', text: `≈ ${fmtCount(ewes1014)} ewes (Thanjavur inscriptions)` },
        ],
        footnote,
      };
    }
    default: {
      const nearby = {
        '01': 'Nearby benchmark: 5th-century Gupta gold dinaras bought farmland at 3 dinaras per kulyavapa.',
        '02': 'Nearby benchmark: 5th-century Gupta gold dinaras bought farmland at 3 dinaras per kulyavapa.',
        '04': 'Nearby benchmark: a generation later, 3 Gupta gold dinaras bought a full kulyavapa of land (Damodarpur charter).',
        '06': 'Nearby benchmark: 3rd-century Western Kshatrapa silver drachms cost 12 for a monk’s yearly cloth robe.',
        '07': 'Nearby benchmark: later South Indian gold madai (4 g) bought roughly 6 ewes in Thanjavur inscriptions.',
        '08': 'No surviving bazaar ledger records exact grain or cloth prices for this local Sind issue.',
        '09': 'Nearby benchmark: silver drachms of this weight scale served trade across northern India.',
        '10': 'Nearby benchmark: bull-and-horseman jitals later exchanged at 48 to 1 silver tanka in Delhi.',
        '12': 'Nearby benchmark: a generation later, Iltutmish standardised the 11.07 g silver tanka.',
        '18': 'Heavy copper circulating coin (23.3 g). No single verified bazaar price index is cited for Mysore here.',
      }[id] || 'No surviving price ledger is documented for this exact reign.';

      if (bullionValue > 0) {
        const count = inr / bullionValue;
        return {
          headline: `≈ ${fmtCount(count, 2)} ${metal} ${count === 1 ? 'coin' : 'coins'} (by weight)`,
          detail: `No surviving price ledger is documented for this exact reign; shown strictly by ${weightG} g ${metal} weight (≈ ${fmtINR(bullionValue)} each). ${nearby}`,
          basis: `${weightG} g ${metal} · bullion weight only`,
          crossRefs: [],
          footnote,
        };
      }
      return {
        headline: `${weightG} g ${metal || 'metal'} issue`,
        detail: `${nearby}`,
        basis: 'Base-metal weight only · no bullion parity',
        crossRefs: [],
        footnote,
      };
    }
  }
}
