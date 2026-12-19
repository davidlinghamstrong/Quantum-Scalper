// Position sizing and the pre-trade risk gate. Every limit is a hard stop:
// the engine never trades through one.
import { specFor } from "@/lib/symbols";

export function sizeLots({ equity, riskPct, stopPips, symbol }) {
  const spec = specFor(symbol);
  const riskAmount = equity * (riskPct / 100);
  const perLot = stopPips * spec.pipValuePerLot;
  if (!Number.isFinite(perLot) || perLot <= 0) return 0.01;
  const raw = riskAmount / perLot;
  return Math.max(0.01, Math.min(5, Math.round(raw * 100) / 100));
}

export function evaluateRisk({ config, state, signal }) {
  const {
    equity,
    realizedToday,
    openTrades = [],
    tradesToday = 0,
    lastTradeAt = null,
    connection = null,
  } = state;

  if (config.kill_switch) return { allowed: false, reason: "Kill switch engaged" };
  if (!config.armed) return { allowed: false, reason: "Engine disarmed" };

  const cap = equity * ((config.daily_loss_cap_pct || 0) / 100);
  if (cap > 0 && realizedToday <= -cap) {
    return { allowed: false, reason: `Daily loss cap reached (${realizedToday.toFixed(2)})` };
  }
  if (openTrades.length >= (config.max_open_positions || 0)) {
    return { allowed: false, reason: "Maximum open positions" };
  }
  const maxPerDay = Number(config.max_trades_per_day || 0);
  if (maxPerDay > 0 && tradesToday >= maxPerDay) {
    return { allowed: false, reason: "Daily trade limit reached" };
  }
  // Crypto spreads are far wider in price terms than FX, so the configured
  // limit is scaled per instrument.
  const maxSpread = (config.max_spread_pips || 0) * (specFor(signal.symbol).spreadMult || 1);
  if (signal.spread_pips > maxSpread) {
    return {
      allowed: false,
      reason: `Spread ${signal.spread_pips} above ${Number(maxSpread.toFixed(2))} pips`,
    };
  }
  if (lastTradeAt) {
    const mins = (Date.now() - new Date(lastTradeAt).getTime()) / 60000;
    if (mins < (config.cooldown_minutes || 0)) {
      return { allowed: false, reason: `Cooldown on ${signal.symbol}` };
    }
  }
  if (config.mode === "live" && (!connection || connection.status !== "deployed")) {
    return { allowed: false, reason: "Live mode needs a deployed MT5 account" };
  }

  return { allowed: true, reason: null };
}
