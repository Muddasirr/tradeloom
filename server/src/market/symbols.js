// Fictional listed companies. Prices are in paisa (1 PKR = 100 paisa).
export const SYMBOLS = [
  { symbol: 'INDS', name: 'Indus Cement', refPrice: 15_250 },
  { symbol: 'KTEX', name: 'Karachi Textiles', refPrice: 4_810 },
  { symbol: 'RAVI', name: 'Ravi Power', refPrice: 9_975 },
  { symbol: 'MRGL', name: 'Margalla Bank', refPrice: 21_340 },
  { symbol: 'SNDT', name: 'Sindh Tech', refPrice: 32_600 },
];

export const SYMBOL_MAP = new Map(SYMBOLS.map((s) => [s.symbol, s]));

export function priceBand(refPrice, pct) {
  return {
    low: Math.ceil(refPrice * (1 - pct)),
    high: Math.floor(refPrice * (1 + pct)),
  };
}
