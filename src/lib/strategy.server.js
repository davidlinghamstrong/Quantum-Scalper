// The scalping model: trend-following entries with two triggers — an EMA21
// pullback rejection (sniper) or a range breakout continuation. A setup is
// only proposed when the EMA stack is aligned, the higher timeframe is not
// opposing, either the last closed bar or the current bar confirms with a
// strong close in the trade direction, and the weighted score clears the
// configured confidence threshold.
import { atrSeries, ema, lastDefined, rsi, sma } from "@/lib/indicators.server";
import { specFor } from "@/lib/symbols";

// Crypto trades around the clock, so the FX session window does not gate it.
function sessionAllowed(cfg, symbol, sessions) {
  if (specFor(symbol).crypto) return true;
  return sessions.some((s) => (cfg.sessions || []).includes(s));
}

export function activeSessions(date = new Date()) {
  const h = date.getUTCHours();
  const out = [];
  if (h >= 0 && h < 8) out.push("asia");
  if (h >= 7 && h < 16) out.push("london");
  if (h >= 12 && h < 21) out.push("newyork");
  return out;
}

// Aggregate 5 entry-timeframe bars into one higher-timeframe bar (M1→M5,
// M5→M15) and read its EMA trend. Returns 1 up, -1 down, 0 neutral.
function higherTrend(closes) {
  const htf = [];
  for (let end = closes.length; end >= 5; end -= 5) htf.unshift(closes[end - 1]);
  if (htf.length < 26) return 0;
  const e9 = ema(htf, 9);
  const e21 = ema(htf, 21);
  const i = htf.length - 1;
  const a = e9[i];
  const b = e21[i];
  const aPrev = e9[i - 2];
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(aPrev)) return 0;
  if (a > b && a > aPrev) return 1;
  if (a < b && a < aPrev) return -1;
  return 0;
}

function volatilityScore(ratio) {
  if (!Number.isFinite(ratio)) return 5;
  if (ratio >= 0.85 && ratio <= 1.7) return 10;
  if (ratio >= 0.7 && ratio <= 2.2) return 6;
  return 0;
}

export function evaluateSetup(candles, cfg, symbol, now = new Date()) {
  if (!Array.isArray(candles) || candles.length < 140) return null;
  const i = candles.length - 1;
  const closes = candles.map((c) => c.c);

  const e9s = ema(closes, 9);
  const e21s = ema(closes, 21);
  const e55s = ema(closes, 55);
  const e12s = ema(closes, 12);
  const e26s = ema(closes, 26);
  const rs = rsi(closes, 14);
  const atrAll = atrSeries(candles, 14);
  const atr = atrAll[i];
  if (!Number.isFinite(atr)) return null;

  const atrDense = atrAll.filter(Number.isFinite);
  const atrAvg = lastDefined(sma(atrDense, Math.min(50, atrDense.length)));
  const atrRatio = atrAvg ? atr / atrAvg : null;
  if (Number.isFinite(atrRatio) && (atrRatio < 0.7 || atrRatio > 2.2)) return null;
  const volScore = volatilityScore(atrRatio);
  if (volScore === 0) return null;

  const sessions = activeSessions(now);
  if (!sessionAllowed(cfg, symbol, sessions)) return null;

  const htf = higherTrend(closes);
  const price = candles[i].c;

  const evaluateDir = (dir, idx, continuation = false) => {
    const bar = candles[idx];
    const prev = candles[idx - 1];
    const e9 = e9s[idx];
    const e21 = e21s[idx];
    const e55 = e55s[idx];
    const r = rs[idx];
    if (![e9, e21, e55, r].every(Number.isFinite)) return null;

    const long = dir === "long";
    if (long ? htf < 0 : htf > 0) return null;
    const stack = long ? e9 > e21 && e21 > e55 : e9 < e21 && e21 < e55;
    if (!stack) return null;

    const close = bar.c;
    const dist = long ? close - e21 : e21 - close;
    if (dist > atr * (continuation ? 2.5 : 1.6)) return null;

    const recent5 = candles.slice(Math.max(0, idx - 4), idx + 1);
    const touched = long
      ? Math.min(...recent5.map((c) => c.l)) <= e21 + atr * 0.8
      : Math.max(...recent5.map((c) => c.h)) >= e21 - atr * 0.8;
    const pullback = touched && dist >= -atr * 0.35;

    const window10 = candles.slice(Math.max(0, idx - 10), idx);
    const recentHigh = Math.max(...window10.map((c) => c.h));
    const recentLow = Math.min(...window10.map((c) => c.l));
    const brokeOut = long ? close > recentHigh : close < recentLow;

    const range = bar.h - bar.l || 1e-9;
    const posInBar = (close - bar.l) / range;
    const bodyRatio = Math.abs(close - bar.o) / range;

    let trigger = null;
    if (continuation) {
      // Immediate continuation entry, used when no pullback or breakout has
      // formed yet: the stack and higher timeframe still point this way and
      // the current bar is pressing in that direction.
      const moving = long ? close > bar.o && close >= prev.c : close < bar.o && close <= prev.c;
      if (!moving) return null;
      if (long ? r > 78 : r < 22) return null;
      trigger = "continuation";
    } else {
      const strongClose = long
        ? close > bar.o && posInBar >= 0.55 && bodyRatio >= 0.35
        : close < bar.o && posInBar <= 0.45 && bodyRatio >= 0.35;
      if (!strongClose) return null;
      if (long ? close < prev.c : close > prev.c) return null;

      trigger = pullback ? "pullback" : brokeOut ? "breakout" : null;
      if (!trigger) return null;
      if (trigger === "pullback") {
        if (long ? r < 42 || r > 76 : r < 24 || r > 58) return null;
      } else if (long ? r < 52 || r > 82 : r < 18 || r > 48) return null;
    }

    const window20 = candles.slice(Math.max(0, idx - 19), idx + 1);
    const hi20 = Math.max(...window20.map((c) => c.h));
    const lo20 = Math.min(...window20.map((c) => c.l));
    const rangePos = hi20 - lo20 > 0 ? (close - lo20) / (hi20 - lo20) : 0.5;
    if (long ? rangePos < 0.45 : rangePos > 0.55) return null;

    const macd = e12s[idx] - e26s[idx];
    const macdPrev = e12s[idx - 1] - e26s[idx - 1];

    const aligned = long ? htf === 1 : htf === -1;
    const trend = 18 + (aligned ? 12 : 6);

    let entryScore = 0;
    if (trigger === "continuation") {
      entryScore = brokeOut ? 15 : 12;
    } else if (trigger === "pullback") {
      entryScore += dist <= atr * 0.5 ? 12 : dist <= atr * 1.0 ? 9 : 5;
      entryScore += posInBar >= 0.75 || posInBar <= 0.25 ? 10 : 7;
      entryScore += brokeOut ? 8 : 5;
    } else {
      entryScore += 12;
      entryScore += 10;
      entryScore += long ? (close > prev.h ? 8 : 5) : close < prev.l ? 8 : 5;
    }
    const entry = Math.min(30, entryScore);

    const rsiSweet = long ? r >= 50 && r <= 68 : r >= 32 && r <= 50;
    const macdStrong = long ? macd > 0 && macd > macdPrev : macd < 0 && macd < macdPrev;
    const macdWith = long ? macd > 0 || macd > macdPrev : macd < 0 || macd < macdPrev;
    let momentum = rsiSweet ? 10 : 6;
    momentum += macdStrong ? 10 : macdWith ? 6 : 0;

    const structure = brokeOut
      ? 15
      : long
      ? rangePos >= 0.7
        ? 10
        : 6
      : rangePos <= 0.3
      ? 10
      : 6;

    const parts = {
      trend,
      entry,
      momentum,
      structure,
      volatility: volScore,
      session: 0,
    };
    const total = parts.trend + parts.entry + parts.momentum + parts.structure + parts.volatility;
    return { dir, idx, trigger, parts, confidence: Math.max(0, Math.min(100, total)) };
  };

  // Check both the last closed bar and the current bar so a setup that formed
  // on the previous candle is still taken while the current one develops.
  let best = null;
  const consider = (dir, idx, continuation) => {
    const res = evaluateDir(dir, idx, continuation);
    if (!res) return;
    if (Math.abs(price - candles[idx].c) > atr * 0.8) return;
    if (!best || res.confidence > best.confidence) best = res;
  };
  for (const idx of [i, i - 1]) {
    if (idx < 1) continue;
    for (const dir of ["long", "short"]) consider(dir, idx, false);
  }
  // No confirmed setup: take an immediate continuation entry in the direction
  // of the trend so a closed position is replaced without waiting.
  if (!best) {
    for (const dir of ["long", "short"]) consider(dir, i, true);
  }
  if (!best) return null;

  return finalizeSetup({
    candles,
    idx: best.idx,
    direction: best.dir,
    confidence: best.confidence,
    components: best.parts,
    trigger: best.trigger,
    cfg,
    symbol,
    rs,
    atrAt: atrAll[best.idx],
    atrAvg,
    htf,
    sessions,
    price,
  });
}

// Shared stop, target and rationale builder for every setup type.
function finalizeSetup({
  candles,
  idx,
  direction,
  confidence,
  components,
  trigger,
  cfg,
  symbol,
  rs,
  atrAt,
  atrAvg,
  htf,
  sessions,
  price,
}) {
  const i = candles.length - 1;
  const spec = specFor(symbol);
  const entry = price;

  // Structure stop: behind the recent swing, with an ATR buffer, capped by
  // the configured ATR multiple and floored so the stop is never inside noise.
  const recent3 = candles.slice(Math.max(0, idx - 2), idx + 1);
  const swingLow = Math.min(...recent3.map((c) => c.l));
  const swingHigh = Math.max(...recent3.map((c) => c.h));
  const rawStop = direction === "long" ? entry - (swingLow - atrAt * 0.25) : swingHigh + atrAt * 0.25 - entry;
  const stopDistance = Math.max(
    Math.min(rawStop, atrAt * (cfg.atr_stop_mult || 1.2)),
    atrAt * 0.45,
    spec.pip * 1.5,
  );
  const targetDistance = stopDistance * (cfg.reward_ratio || 1.8);
  const stopLoss = direction === "long" ? entry - stopDistance : entry + stopDistance;
  const takeProfit = direction === "long" ? entry + targetDistance : entry - targetDistance;

  const spread = candles[i].sp ?? 0.9;
  const notes = [];
  notes.push(htf === 0 ? "trend stack" : "HTF trend aligned");
  notes.push(
    trigger === "pullback"
      ? "EMA21 pullback rejection"
      : trigger === "continuation"
      ? "trend continuation"
      : trigger === "reentry"
      ? "immediate re-entry"
      : "range breakout",
  );
  notes.push(`RSI ${rs[idx].toFixed(0)}`);
  if (atrAvg) notes.push(`ATR ${(atrAt / atrAvg).toFixed(2)}×`);
  notes.push(sessions.length ? sessions.join("+") : "24/7");

  return {
    symbol,
    direction,
    trigger,
    confidence: Math.round(confidence),
    components,
    price,
    entry,
    stop_loss: Number(stopLoss.toFixed(spec.digits)),
    take_profit: Number(takeProfit.toFixed(spec.digits)),
    atr: atrAt,
    stop_pips: stopDistance / spec.pip,
    spread_pips: Number(spread.toFixed(2)),
    session: sessions[0] || (spec.crypto ? "24/7" : "off"),
    reason: notes.join(" · "),
  };
}

// Immediate re-entry: used when no confirmed setup exists, so a closed
// position is replaced at once in the direction the trend is pointing
// (higher timeframe first, then the entry-timeframe EMA pair), with the same
// stop and target rules. It skips the confidence threshold because its whole
// purpose is to keep the desk filled; every hard risk limit still applies.
export function evaluateReentry(candles, cfg, symbol, now = new Date()) {
  if (!Array.isArray(candles) || candles.length < 140) return null;
  const i = candles.length - 1;
  const closes = candles.map((c) => c.c);

  const e9s = ema(closes, 9);
  const e21s = ema(closes, 21);
  const e12s = ema(closes, 12);
  const e26s = ema(closes, 26);
  const rs = rsi(closes, 14);
  const atrAll = atrSeries(candles, 14);
  const atr = atrAll[i];
  if (!Number.isFinite(atr)) return null;

  const atrDense = atrAll.filter(Number.isFinite);
  const atrAvg = lastDefined(sma(atrDense, Math.min(50, atrDense.length)));
  const atrRatio = atrAvg ? atr / atrAvg : null;
  const volScore = volatilityScore(atrRatio);
  if (volScore === 0) return null;

  const sessions = activeSessions(now);
  if (!sessionAllowed(cfg, symbol, sessions)) return null;

  const htf = higherTrend(closes);
  const e9 = e9s[i];
  const e21 = e21s[i];
  if (![e9, e21].every(Number.isFinite)) return null;

  const direction =
    htf !== 0 ? (htf > 0 ? "long" : "short") : e9 > e21 ? "long" : e9 < e21 ? "short" : null;
  if (!direction) return null;
  const long = direction === "long";

  const bar = candles[i];
  const w10 = candles.slice(Math.max(0, i - 10), i);
  const brokeOut = long
    ? bar.c > Math.max(...w10.map((c) => c.h))
    : bar.c < Math.min(...w10.map((c) => c.l));
  const w20 = candles.slice(Math.max(0, i - 19), i + 1);
  const hi20 = Math.max(...w20.map((c) => c.h));
  const lo20 = Math.min(...w20.map((c) => c.l));
  const rangePos = hi20 - lo20 > 0 ? (bar.c - lo20) / (hi20 - lo20) : 0.5;

  const r = rs[i];
  const macd = e12s[i] - e26s[i];
  const macdPrev = e12s[i - 1] - e26s[i - 1];
  const aligned = long ? htf === 1 : htf === -1;
  const trend = 18 + (aligned ? 12 : 6);
  const entry = brokeOut ? 15 : 12;
  const rsiSweet = long ? r >= 50 && r <= 68 : r >= 32 && r <= 50;
  const macdStrong = long ? macd > 0 && macd > macdPrev : macd < 0 && macd < macdPrev;
  const macdWith = long ? macd > 0 || macd > macdPrev : macd < 0 || macd < macdPrev;
  const momentum = (rsiSweet ? 10 : 6) + (macdStrong ? 10 : macdWith ? 6 : 0);
  const structure = brokeOut ? 15 : long ? (rangePos >= 0.7 ? 10 : 6) : rangePos <= 0.3 ? 10 : 6;
  const parts = { trend, entry, momentum, structure, volatility: volScore, session: 0 };
  const confidence = Math.max(0, Math.min(100, trend + entry + momentum + structure + volScore));

  return finalizeSetup({
    candles,
    idx: i,
    direction,
    confidence,
    components: parts,
    trigger: "reentry",
    cfg,
    symbol,
    rs,
    atrAt: atr,
    atrAvg,
    htf,
    sessions,
    price: bar.c,
  });
}
