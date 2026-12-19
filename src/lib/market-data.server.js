// Price data with three tiers: the connected MetaApi/MT5 account, a Twelve Data
// key if one is configured, and a deterministic simulator so the console stays
// usable before a broker is linked. Every response states which tier produced it.
import { secrets } from "@/lib/runtime";
import { normalizeCandles } from "@/lib/metaapi.server";
import { brokerCandles, brokerPrice, isBrokerReady, isLocal } from "@/lib/broker.server";
import { specFor, spreadPips } from "@/lib/symbols";

export const SOURCE_METAAPI = "MetaApi (MT5)";
export const SOURCE_BRIDGE = "MT5 local bridge";
export const SOURCE_TWELVE = "Twelve Data";
export const SOURCE_SIM = "Simulated feed";

export function isLiveFeed(feed) {
  return feed === SOURCE_METAAPI || feed === SOURCE_BRIDGE;
}

const TF_MS = { M1: 60000, M5: 300000, M15: 900000 };

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  let s = a;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulatedCandles(symbol, timeframe, bars) {
  const spec = specFor(symbol);
  const tfMs = TF_MS[timeframe] || TF_MS.M1;
  const end = Math.floor(Date.now() / tfMs) * tfMs;
  const bucket = Math.floor(end / (tfMs * 24));
  const rand = mulberry32(hash(`${symbol}|${timeframe}|${bucket}`));
  const relVol = symbol.startsWith("XAU") ? 0.00085 : specFor(symbol).crypto ? 0.0011 : 0.00032;
  let price = spec.base * (1 + (rand() - 0.5) * 0.004);
  const out = [];
  for (let i = bars; i > 0; i--) {
    const drift = (rand() - 0.5) * relVol * 2;
    const o = price;
    const c = o * (1 + drift);
    const wick = Math.abs(drift) * 0.6 + relVol * 0.35;
    const h = Math.max(o, c) * (1 + rand() * wick);
    const l = Math.min(o, c) * (1 - rand() * wick);
    out.push({
      t: end - i * tfMs,
      o,
      h,
      l,
      c,
      v: Math.round(rand() * 400 + 60),
      sp: 0.6 + rand() * 0.9,
    });
    price = c;
  }
  return out;
}

const TWELVE_MAP = {
  EURUSD: "EUR/USD",
  GBPUSD: "GBP/USD",
  USDJPY: "USD/JPY",
  GBPJPY: "GBP/JPY",
  EURJPY: "EUR/JPY",
  AUDUSD: "AUD/USD",
  USDCAD: "USD/CAD",
  USDCHF: "USD/CHF",
  XAUUSD: "XAU/USD",
  BTCUSD: "BTC/USD",
};

const TWELVE_INTERVAL = { M1: "1min", M5: "5min", M15: "15min" };

async function twelveDataCandles(symbol, timeframe, bars) {
  const key = secrets.get("TWELVE_DATA_API_KEY");
  const mapped = TWELVE_MAP[symbol];
  if (!key || !mapped) return null;
  const url =
    `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(mapped)}` +
    `&interval=${TWELVE_INTERVAL[timeframe] || "1min"}&outputsize=${Math.min(bars, 5000)}` +
    `&order=ASC&timezone=UTC&apikey=${encodeURIComponent(key)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.values?.length) return null;
  const candles = data.values
    .map((v) => ({
      t: Date.parse(`${v.datetime.replace(" ", "T")}Z`),
      o: Number(v.open),
      h: Number(v.high),
      l: Number(v.low),
      c: Number(v.close),
      v: Number(v.volume ?? 0),
      sp: 0.9,
    }))
    .filter((c) => Number.isFinite(c.c) && Number.isFinite(c.t))
    .sort((a, b) => a.t - b.t);
  return candles.length ? candles : null;
}

export async function getCandles({ symbol, timeframe = "M1", bars = 500, connection = null, base44 = null }) {
  if (isBrokerReady(connection) && (!isLocal(connection) || base44)) {
    try {
      const raw = await brokerCandles(base44, connection, symbol, timeframe, bars);
      const list = normalizeCandles(raw).map((c) => ({
        ...c,
        sp: c.spread ? spreadPips(symbol, c.spread) : 0.8,
      }));
      if (list.length > 120) {
        return { candles: list, source: isLocal(connection) ? SOURCE_BRIDGE : SOURCE_METAAPI };
      }
    } catch {
      // fall through to the next available tier
    }
  }

  try {
    const twelve = await twelveDataCandles(symbol, timeframe, bars);
    if (twelve) return { candles: twelve, source: SOURCE_TWELVE };
  } catch {
    // fall through
  }

  return { candles: simulatedCandles(symbol, timeframe, bars), source: SOURCE_SIM };
}

export async function getPrice({ symbol, connection = null, fallback = null, base44 = null }) {
  if (isBrokerReady(connection) && (!isLocal(connection) || base44)) {
    try {
      const p = await brokerPrice(base44, connection, symbol);
      const mid = (Number(p.bid) + Number(p.ask)) / 2;
      if (Number.isFinite(mid) && mid > 0) return mid;
    } catch {
      // try the broker's candles before giving up
    }
    const fallbackFeed = await getCandles({ symbol, timeframe: "M1", bars: 200, connection, base44 });
    if (isLiveFeed(fallbackFeed.source)) {
      return fallbackFeed.candles[fallbackFeed.candles.length - 1].c;
    }
    throw new Error(`Could not read a live ${symbol} price from the broker.`);
  }
  const { candles } = await getCandles({ symbol, timeframe: "M1", bars: 5 });
  return candles[candles.length - 1]?.c ?? fallback ?? specFor(symbol).base;
}
