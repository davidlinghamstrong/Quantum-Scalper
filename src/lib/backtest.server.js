// Bar-by-bar replay of the same scoring model the live engine uses, so a
// backtest measures the actual strategy rather than a simplified cousin.
import { getCandles } from "@/lib/market-data.server";
import { evaluateSetup } from "@/lib/strategy.server";
import { sizeLots } from "@/lib/risk.server";
import { priceToPnl, specFor, targetPriceFor } from "@/lib/symbols";

const MAX_HOLD_BARS = 90;

export async function runBacktest({ config, symbol, timeframe = "M1", bars = 1500, connection = null, base44 = null }) {
  const { candles, source } = await getCandles({ symbol, timeframe, bars, connection, base44 });
  if (candles.length < 200) throw new Error("Not enough history returned for this symbol.");

  const startEquity = Number(config.starting_balance) || 10000;
  let equity = startEquity;
  const trades = [];
  const curve = [{ label: "0", equity: startEquity }];
  let open = null;

  for (let i = 120; i < candles.length; i++) {
    const c = candles[i];

    if (open) {
      const stopHit = open.direction === "long" ? c.l <= open.stop : c.h >= open.stop;
      const targetHit = open.direction === "long" ? c.h >= open.target : c.l <= open.target;
      if (stopHit || targetHit) {
        const exit = stopHit ? open.stop : open.target;
        const pnl = priceToPnl({ symbol, entry: open.entry, exit, lots: open.lots, direction: open.direction });
        equity += pnl;
        trades.push({ ...open, exit, pnl, r: open.risk ? pnl / open.risk : 0, exit_reason: stopHit ? "stop_loss" : "take_profit" });
        curve.push({ label: String(trades.length), equity: Number(equity.toFixed(2)) });
        open = null;
      } else if (i - open.i >= MAX_HOLD_BARS) {
        const pnl = priceToPnl({ symbol, entry: open.entry, exit: c.c, lots: open.lots, direction: open.direction });
        equity += pnl;
        trades.push({ ...open, exit: c.c, pnl, r: open.risk ? pnl / open.risk : 0, exit_reason: "time" });
        curve.push({ label: String(trades.length), equity: Number(equity.toFixed(2)) });
        open = null;
      }
    }

    if (!open) {
      const slice = candles.slice(Math.max(0, i - 200), i + 1);
      const setup = evaluateSetup(slice, config, symbol, new Date(c.t));
      if (setup && setup.confidence >= (Number(config.min_confidence) || 60)) {
        const fixedLots = Number(config.fixed_lots ?? 0.01);
        const lots =
          fixedLots > 0
            ? fixedLots
            : sizeLots({
                equity,
                riskPct: config.risk_per_trade_pct,
                stopPips: setup.stop_pips,
                symbol,
              });
        const tpUsd = Number(config.tp_profit_usd ?? 1);
        open = {
          i,
          direction: setup.direction,
          entry: setup.entry,
          stop: setup.stop_loss,
          target:
            tpUsd > 0
              ? targetPriceFor({
                  symbol,
                  entry: setup.entry,
                  direction: setup.direction,
                  lots,
                  profitUsd: tpUsd,
                  spreadPips: setup.spread_pips,
                })
              : setup.take_profit,
          lots,
          risk: Number((lots * setup.stop_pips * specFor(symbol).pipValuePerLot).toFixed(2)),
          confidence: setup.confidence,
          opened_at: c.t,
        };
      }
    }
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));

  let peak = startEquity;
  let maxDd = 0;
  for (const p of curve) {
    peak = Math.max(peak, p.equity);
    maxDd = Math.max(maxDd, ((peak - p.equity) / peak) * 100);
  }

  const step = Math.ceil(curve.length / 120);
  const sampled = step > 1 ? curve.filter((_, i) => i % step === 0 || i === curve.length - 1) : curve;

  return {
    source,
    symbol,
    timeframe,
    bars: candles.length,
    metrics: {
      trades: trades.length,
      wins: wins.length,
      losses: losses.length,
      win_rate: trades.length ? Number(((wins.length / trades.length) * 100).toFixed(1)) : 0,
      net_pnl: Number((equity - startEquity).toFixed(2)),
      return_pct: Number((((equity - startEquity) / startEquity) * 100).toFixed(2)),
      profit_factor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99 : 0,
      expectancy_r: trades.length ? Number((trades.reduce((s, t) => s + t.r, 0) / trades.length).toFixed(2)) : 0,
      max_drawdown_pct: Number(maxDd.toFixed(2)),
      avg_win: wins.length ? Number((grossWin / wins.length).toFixed(2)) : 0,
      avg_loss: losses.length ? Number((-grossLoss / losses.length).toFixed(2)) : 0,
      from: candles[0].t,
      to: candles[candles.length - 1].t,
    },
    curve: sampled,
    trades: trades.slice(-120).map((t) => ({
      direction: t.direction,
      entry: t.entry,
      exit: t.exit,
      lots: t.lots,
      pnl: Number(t.pnl.toFixed(2)),
      r: Number(t.r.toFixed(2)),
      confidence: t.confidence,
      exit_reason: t.exit_reason,
      opened_at: t.opened_at,
    })),
  };
}
