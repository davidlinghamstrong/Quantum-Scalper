// Contract specifications used for position sizing and P/L maths.
// pipValuePerLot is the account-currency value of one pip on one standard lot.
export const SYMBOL_SPECS = {
  EURUSD: { pip: 0.0001, pipValuePerLot: 10, digits: 5, point: 0.00001, base: 1.0842 },
  GBPUSD: { pip: 0.0001, pipValuePerLot: 10, digits: 5, point: 0.00001, base: 1.2684 },
  AUDUSD: { pip: 0.0001, pipValuePerLot: 10, digits: 5, point: 0.00001, base: 0.6521 },
  USDCAD: { pip: 0.0001, pipValuePerLot: 7.3, digits: 5, point: 0.00001, base: 1.3721 },
  USDCHF: { pip: 0.0001, pipValuePerLot: 11.2, digits: 5, point: 0.00001, base: 0.8842 },
  USDJPY: { pip: 0.01, pipValuePerLot: 9.1, digits: 3, point: 0.001, base: 156.42 },
  GBPJPY: { pip: 0.01, pipValuePerLot: 9.1, digits: 3, point: 0.001, base: 195.41 },
  EURJPY: { pip: 0.01, pipValuePerLot: 9.1, digits: 3, point: 0.001, base: 169.52 },
  XAUUSD: { pip: 0.1, pipValuePerLot: 10, digits: 2, point: 0.01, base: 2648.4 },
  // One lot is one bitcoin, so a 1.00 price move is worth 1.00 per lot. Crypto
  // runs around the clock and its spread is far wider in price terms than FX,
  // hence the multiplier applied to the spread gate.
  BTCUSD: {
    pip: 1,
    pipValuePerLot: 1,
    digits: 2,
    point: 0.01,
    base: 96000,
    crypto: true,
    spreadMult: 40,
  },
};

export const DEFAULT_SPEC = {
  pip: 0.0001,
  pipValuePerLot: 10,
  digits: 5,
  point: 0.00001,
  base: 1.0,
  spreadMult: 1,
};

export const AVAILABLE_SYMBOLS = Object.keys(SYMBOL_SPECS);

export function specFor(symbol = "") {
  return SYMBOL_SPECS[symbol] || DEFAULT_SPEC;
}

// Brokers quote a candle's spread in points; convert it to the symbol's pips.
export function spreadPips(symbol, spreadPoints) {
  const spec = specFor(symbol);
  const value = Number(spreadPoints);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const point = spec.point ?? spec.pip / 10;
  return Number(((value * point) / spec.pip).toFixed(2));
}

// Units (or ounces) per standard lot, derived from pip value and pip size.
export function unitsPerLot(symbol) {
  const spec = specFor(symbol);
  return spec.pipValuePerLot / spec.pip;
}

export function priceToPnl({ symbol, entry, exit, lots, direction }) {
  const units = unitsPerLot(symbol);
  const delta = direction === "short" ? entry - exit : exit - entry;
  return Number((delta * lots * units).toFixed(2));
}

export function pipsBetween({ symbol, entry, exit }) {
  const spec = specFor(symbol);
  return Math.abs(exit - entry) / spec.pip;
}

// Price level that nets a fixed account-currency profit once spread is covered.
export function targetPriceFor({ symbol, entry, direction, lots, profitUsd, spreadPips = 0 }) {
  const spec = specFor(symbol);
  const pips = profitUsd / (spec.pipValuePerLot * lots) + Number(spreadPips || 0);
  const distance = pips * spec.pip;
  return Number((direction === "long" ? entry + distance : entry - distance).toFixed(spec.digits));
}
