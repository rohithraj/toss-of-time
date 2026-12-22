/*
 * Full 21-coin catalogue (1st–21st century CE).
 * Researched historical text lives in coins.json; this module attaches
 * asset IDs, the opening coin flag (21st c. ₹1), and specimen attributions.
 */
import catalogue from './coins.json';

export const AVAILABLE = [
  '01', '02', '03', '04', '05', '06', '07',
  '08', '09', '10', '11', '12', '13', '14',
  '15', '16', '17', '18', '19', '20', '21',
];

const CREDITS = {
  '01': 'Relief derived from Cleveland Museum of Art, 1999.225 (CC0).',
  '02': 'Relief derived from The Metropolitan Museum of Art, 99.35.3886 / 39385 (CC0).',
  '03': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '04': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '05': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '06': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '07': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '08': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '09': 'Obverse derived from Wikimedia Commons (CC BY-SA 3.0); reverse legend reconstructed from numismatic catalogues.',
  '10': 'Relief derived from American Numismatic Society, 1978.51.101 (Public domain).',
  '11': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '12': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '13': 'Relief derived from Classical Numismatic Group via Wikimedia Commons (CC BY-SA 3.0).',
  '14': 'Relief derived from Wikimedia Commons (CC BY-SA 3.0).',
  '15': 'Obverse derived from Wikimedia Commons (Public domain); reverse legend reconstructed from numismatic catalogues.',
  '16': 'Relief derived from Wikimedia Commons (CC BY-SA 3.0).',
  '17': 'Relief derived from The Metropolitan Museum of Art, 99.35.7404 / 444867 (CC0).',
  '18': 'Relief derived from Wikimedia Commons (CC BY-SA 3.0).',
  '19': 'Relief derived from Wikimedia Commons (CC0).',
  '20': 'Relief reconstructed from the official 1950 Republic of India coinage specification and State Emblem.',
  '21': 'Relief reconstructed from the official 2019 Reserve Bank of India grain-series specification and State Emblem.',
};

export const COINS = AVAILABLE.map((id) => {
  const fromCat = catalogue.find((c) => c.id === id) || {};
  return {
    ...fromCat,
    id,
    asset: id,
    start: id === '21',
    credit: CREDITS[id] || '',
  };
});
