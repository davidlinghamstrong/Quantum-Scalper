// The execution loop: mark open trades to market, enforce exits, score new
// setups, gate them through risk, and record everything.
import { waitUntil } from "@/lib/runtime";
import { getCandles, getPrice, isLiveFeed, SOURCE_SIM } from "@/lib/market-data.server";
import { evaluateReentry, evaluateSetup } from "@/lib/strategy.server";
import { evaluateRisk, sizeLots } from "@/lib/risk.server";
import { priceToPnl, specFor, targetPriceFor } from "@/lib/symbols";
import {
  brokerClosePosition,
  brokerLabel,
  brokerPlaceOrder,
  brokerPositions,
  brokerPrice,
  isBrokerReady,
} from "@/lib/broker.server";

export const DEFAULT_CONFIG = {
  label: "Scalping desk",
  instruments: ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "BTCUSD"],
  timeframe: "M1",
  mode: "paper",
  armed: false,
  kill_switch: false,
  starting_balance: 10000,
  risk_per_trade_pct: 0.5,
  fixed_lots: 0.01,
  tp_profit_usd: 1,
  daily_loss_cap_pct: 3,
  max_open_positions: 3,
  max_trades_per_day: 0,
  min_confidence: 68,
  max_spread_pips: 1.8,
  atr_stop_mult: 1.2,
  reward_ratio: 1.8,
  cooldown_minutes: 15,
  sessions: ["london", "newyork"],
};

const items = (page) => (Array.isArray(page) ? page : page?.items ?? []);

export async function loadConfig(base44) {
  const page = await base44.entities.EngineConfig.list({ sort: "-created_date", limit: 1 });
  const existing = items(page)[0];
  if (existing) return existing;
  return base44.entities.EngineConfig.create(DEFAULT_CONFIG);
}

// Candles are cached for a few seconds across cycles so back-to-back ticks do
// not repeat the same bridge round-trip for an unchanged forming bar.
const FEED_TTL_MS = 10000;
const feedCache = new Map();

async function cachedFeed({ symbol, timeframe, connection, base44 }) {
  const key = `${connection?.id || "sim"}:${symbol}:${timeframe}`;
  const hit = feedCache.get(key);
  if (hit && Date.now() - hit.at < FEED_TTL_MS) return hit.value;
  const value = await getCandles({ symbol, timeframe, bars: 320, connection, base44 });
  feedCache.set(key, { at: Date.now(), value });
  return value;
}

export async function loadConnection(base44) {
  const page = await base44.entities.BrokerConnection.list({ sort: "-created_date", limit: 1 });
  return items(page)[0] ?? null;
}

export async function listOpenTrades(base44) {
  return items(await base44.entities.Trade.filter({ status: "open" }, { limit: 50 }));
}

export async function listClosedTrades(base44, limit = 500) {
  return items(
    await base44.entities.Trade.filter({ status: "closed" }, { sort: "-closed_at", limit }),
  );
}

export function accountSnapshot({ config, connection, closedTrades, openTrades }) {
  const realized = closedTrades.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
  const openPnl = openTrades.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
  const brokerLive = isBrokerReady(connection) && Number.isFinite(Number(connection?.equity));

  const balance = brokerLive ? Number(connection.balance) || 0 : (config.starting_balance || 0) + realized;
  const equity = brokerLive ? Number(connection.equity) || 0 : balance + openPnl;

  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);

  const closedToday = closedTrades.filter((t) => t.closed_at && new Date(t.closed_at) >= startOfDay);
  const realizedToday = closedToday.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
  const wins = closedTrades.filter((t) => Number(t.pnl) > 0).length;
  const rSum = closedTrades.reduce((sum, t) => sum + (Number(t.r_multiple) || 0), 0);

  return {
    balance: Number(balance.toFixed(2)),
    equity: Number(equity.toFixed(2)),
    openPnl: Number(openPnl.toFixed(2)),
    realized: Number(realized.toFixed(2)),
    realizedToday: Number(realizedToday.toFixed(2)),
    tradesToday: closedToday.length + openTrades.length,
    trades: closedTrades.length,
    winRate: closedTrades.length ? Number(((wins / closedTrades.length) * 100).toFixed(1)) : 0,
    expectancyR: closedTrades.length ? Number((rSum / closedTrades.length).toFixed(2)) : 0,
    source: brokerLive ? brokerLabel(connection) : null,
  };
}

export function buildCurve(closedTrades, startingBalance, maxPoints = 60) {
  const sorted = closedTrades
    .filter((t) => t.closed_at)
    .sort((a, b) => new Date(a.closed_at) - new Date(b.closed_at));
  let bal = startingBalance || 0;
  const pts = sorted.map((t) => {
    bal += Number(t.pnl) || 0;
    return { equity: Number(bal.toFixed(2)) };
  });
  if (!pts.length) return [];
  if (pts.length <= maxPoints) return pts.map((p, i) => ({ label: `#${i + 1}`, equity: p.equity }));
  const step = Math.ceil(pts.length / maxPoints);
  const sampled = pts.filter((_, i) => i % step === 0);
  if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1]);
  return sampled.map((p, i) => ({ label: `#${Math.min(pts.length, i * step + 1)}`, equity: p.equity }));
}

async function closeTradeRecord(base44, trade, exitPrice, reason, connection, opts = {}) {
  const computed = priceToPnl({
    symbol: trade.symbol,
    entry: trade.entry_price,
    exit: exitPrice,
    lots: trade.lots,
    direction: trade.direction,
  });
  // When the broker closed the position itself, its realized result is the
  // true PnL (it includes commission and swap).
  const pnl =
    opts.brokerPnl != null && Number.isFinite(Number(opts.brokerPnl))
      ? Number(opts.brokerPnl)
      : computed;
  const updated = await base44.entities.Trade.update(trade.id, {
    status: "closed",
    exit_price: exitPrice,
    pnl,
    r_multiple: trade.risk_amount ? Number((pnl / trade.risk_amount).toFixed(2)) : 0,
    closed_at: new Date().toISOString(),
    exit_reason: reason,
  });
  // The record closes at once; the broker leg goes out afterwards so a slow
  // bridge round-trip never delays what the desk shows.
  if (!opts.skipBroker && trade.mode === "live" && trade.broker_position_id && isBrokerReady(connection)) {
    waitUntil(brokerClosePosition(base44, connection, trade.broker_position_id).catch(() => {}));
  }
  return updated;
}

export async function closeTradeById(base44, tradeId, reason = "manual") {
  const trade = await base44.entities.Trade.get(tradeId);
  if (!trade || trade.status !== "open") throw new Error("That position is already closed.");
  const connection = await loadConnection(base44);
  const price = await getPrice({ symbol: trade.symbol, connection, base44 });
  return closeTradeRecord(base44, trade, price, reason, connection);
}

export async function runCycle(base44) {
  const config = await loadConfig(base44);

  // One cycle at a time across every open tab: the claim only succeeds when
  // the lock is free, so a second tab's tick becomes a no-op instead of
  // running a duplicate cycle (and a duplicate order).
  const staleLock = new Date(Date.now() - 240000).toISOString();
  const claimed = await base44.entities.EngineConfig.updateMany(
    { id: config.id, $or: [{ cycle_lock_at: { $lt: staleLock } }, { cycle_lock_at: { $exists: false } }] },
    { $set: { cycle_lock_at: new Date().toISOString() } },
  );
  if (!claimed?.updated) {
    return { source: null, signals: 0, opened: 0, closed: 0, equity: 0, halted: !config.armed, busy: true };
  }

  try {
  const [connection, openTrades, closedTrades] = await Promise.all([
    loadConnection(base44),
    listOpenTrades(base44),
    listClosedTrades(base44),
  ]);
  const now = new Date();

  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const realizedToday = closedTrades
    .filter((t) => t.closed_at && new Date(t.closed_at) >= startOfDay)
    .reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);

  let snapshot = accountSnapshot({ config, connection, closedTrades, openTrades });
  const closedNow = [];

  // One candle fetch per symbol, cached briefly across cycles: the forming bar
  // only moves second by second, so re-fetching 320 bars on every tick is
  // wasted bridge round-trips.
  const feeds = new Map();
  const loadFeed = (symbol) => {
    if (!feeds.has(symbol)) {
      feeds.set(
        symbol,
        cachedFeed({
          symbol,
          timeframe: config.timeframe || "M1",
          connection,
          base44,
        }),
      );
    }
    return feeds.get(symbol);
  };

  const neededSymbols = [
    ...new Set([...openTrades.map((t) => t.symbol), ...(config.instruments || [])]),
  ];
  await Promise.all(neededSymbols.map(loadFeed));

  // MT5 closes positions itself at TP/SL. Read the broker's live book and the
  // current tick so a position closed on the terminal is mirrored here within
  // a cycle, instead of waiting for a cached candle to cross the level.
  const liveTrades = openTrades.filter((t) => t.mode === "live" && isBrokerReady(connection));
  let brokerBook = null;
  const ticks = new Map();
  if (liveTrades.length) {
    const [book] = await Promise.all([
      brokerPositions(base44, connection).catch(() => null),
      Promise.all(
        [...new Set(liveTrades.map((t) => t.symbol))].map(async (symbol) => {
          try {
            const tick = await brokerPrice(base44, connection, symbol, 8000);
            const bid = Number(tick?.bid);
            const ask = Number(tick?.ask);
            if (Number.isFinite(bid) && bid > 0) {
              ticks.set(symbol, { bid, ask: Number.isFinite(ask) && ask > 0 ? ask : bid });
            }
          } catch {
            // fall back to the last candle close
          }
        }),
      ),
    ]);
    brokerBook = book;
  }
  const brokerOpenIds = brokerBook ? new Set(brokerBook.open.map((p) => String(p.id))) : null;
  const brokerClosed = brokerBook
    ? new Map(brokerBook.closed.map((c) => [String(c.id), c]))
    : null;

  const exitTasks = [];
  const markTasks = [];
  for (const trade of openTrades) {
    const { candles: markCandles } = await loadFeed(trade.symbol);
    const tick = ticks.get(trade.symbol);
    const price = tick
      ? trade.direction === "long"
        ? tick.bid
        : tick.ask
      : markCandles[markCandles.length - 1].c;
    const d = trade.direction;

    // The broker already closed this one (TP/SL hit on MT5): mirror the close
    // locally without sending a second close order. Only trust the book for
    // positions old enough to have appeared in it.
    const posId = trade.broker_position_id ? String(trade.broker_position_id) : "";
    const settled = Date.now() - new Date(trade.opened_at || 0).getTime() > 15000;
    if (posId && brokerOpenIds && settled && !brokerOpenIds.has(posId)) {
      const deal = brokerClosed?.get(posId);
      const dealPrice = Number(deal?.price);
      let exit = Number.isFinite(dealPrice) && dealPrice > 0 ? dealPrice : null;
      let reason = "broker";
      if (!exit) {
        const tp = Number(trade.take_profit) || null;
        const sl = Number(trade.stop_loss) || null;
        const nearTp = Boolean(tp) && (!sl || Math.abs(price - tp) <= Math.abs(price - sl));
        exit = nearTp ? tp : sl ?? price;
        reason = nearTp ? "take_profit" : sl ? "stop_loss" : "broker";
      }
      exitTasks.push({ trade, exit, reason, skipBroker: true, brokerPnl: deal?.profit ?? null });
      continue;
    }

    let exit = null;
    let reason = null;
    if (d === "long") {
      if (trade.stop_loss && price <= trade.stop_loss) {
        exit = trade.stop_loss;
        reason = "stop_loss";
      } else if (trade.take_profit && price >= trade.take_profit) {
        exit = trade.take_profit;
        reason = "take_profit";
      }
    } else {
      if (trade.stop_loss && price >= trade.stop_loss) {
        exit = trade.stop_loss;
        reason = "stop_loss";
      } else if (trade.take_profit && price <= trade.take_profit) {
        exit = trade.take_profit;
        reason = "take_profit";
      }
    }

    if (exit) {
      exitTasks.push({ trade, exit, reason });
    } else {
      const floating = priceToPnl({
        symbol: trade.symbol,
        entry: trade.entry_price,
        exit: price,
        lots: trade.lots,
        direction: d,
      });
      if (Math.abs(floating - (Number(trade.pnl) || 0)) > 0.005) {
        markTasks.push(base44.entities.Trade.update(trade.id, { pnl: floating }));
      }
    }
  }

  // The closes and the mark-to-market updates run while the freed slots are
  // already being refilled, so the replacement orders travel to the bridge in
  // the same batch as the closes instead of waiting for them to finish.
  const closing = Promise.all(
    exitTasks.map(({ trade, exit, reason, skipBroker, brokerPnl }) =>
      closeTradeRecord(base44, trade, exit, reason, connection, { skipBroker, brokerPnl }),
    ),
  );
  const marking = Promise.all(markTasks);

  const exitingIds = new Set(exitTasks.map((e) => e.trade.id));
  const currentOpen = openTrades.filter((t) => !exitingIds.has(t.id));
  const signals = [];
  let source = SOURCE_SIM;
  let openedCount = 0;

  for (const symbol of config.instruments || []) {
    const { candles, source: feed } = await loadFeed(symbol);
    source = feed;
    const setup =
      evaluateSetup(candles, config, symbol, now) ?? evaluateReentry(candles, config, symbol, now);
    if (!setup) continue;
    const threshold = Number(config.min_confidence ?? DEFAULT_CONFIG.min_confidence);

    const lastTrade = [...closedTrades, ...currentOpen]
      .filter((t) => t.symbol === symbol)
      .sort((a, b) => new Date(b.opened_at || 0) - new Date(a.opened_at || 0))[0];

    const risk =
      setup.trigger !== "reentry" && setup.confidence < threshold
        ? { allowed: false, reason: `Confidence ${setup.confidence} below ${threshold}` }
        : config.mode === "live" && !isLiveFeed(feed)
        ? { allowed: false, reason: "Live mode needs the MT5 feed" }
        : evaluateRisk({
            config,
            signal: setup,
            state: {
              equity: snapshot.equity,
              realizedToday,
              openTrades: currentOpen,
              tradesToday: snapshot.tradesToday,
              lastTradeAt: lastTrade?.opened_at || null,
              connection,
            },
          });

    const signal = await base44.entities.Signal.create({
      symbol,
      timeframe: config.timeframe || "M1",
      direction: setup.direction,
      confidence: setup.confidence,
      price: setup.price,
      spread_pips: setup.spread_pips,
      acted: risk.allowed,
      blocked_by: risk.allowed ? "" : risk.reason || "",
      reason: setup.reason,
      components: setup.components,
      session: setup.session,
      data_source: feed,
      evaluated_at: now.toISOString(),
    });
    signals.push(signal);

    if (!risk.allowed) continue;

    const fixedLots = Number(config.fixed_lots ?? DEFAULT_CONFIG.fixed_lots);
    const lots =
      fixedLots > 0
        ? fixedLots
        : sizeLots({
            equity: snapshot.equity,
            riskPct: config.risk_per_trade_pct,
            stopPips: setup.stop_pips,
            symbol,
          });
    const riskAmount = Number((lots * setup.stop_pips * specFor(symbol).pipValuePerLot).toFixed(2));
    const tpUsd = Number(config.tp_profit_usd ?? DEFAULT_CONFIG.tp_profit_usd);
    const takeProfit =
      tpUsd > 0
        ? targetPriceFor({
            symbol,
            entry: setup.entry,
            direction: setup.direction,
            lots,
            profitUsd: tpUsd,
            spreadPips: setup.spread_pips,
          })
        : setup.take_profit;
    const maxOpen = Math.max(1, Number(config.max_open_positions || DEFAULT_CONFIG.max_open_positions));
    const slots = Math.max(0, maxOpen - currentOpen.length);

    // A qualified setup fills every free slot, and the orders go out together
    // so the bridge executes the whole basket in one poll instead of one
    // round-trip per position.
    let filled = 0;
    let lastError = null;
    const placements = await Promise.allSettled(
      Array.from({ length: slots }, async () => {
        const order = {
          symbol,
          direction: setup.direction,
          status: "open",
          mode: config.mode,
          lots,
          entry_price: setup.entry,
          stop_loss: setup.stop_loss,
          take_profit: takeProfit,
          pnl: 0,
          risk_amount: riskAmount,
          confidence: setup.confidence,
          reason: setup.reason,
          opened_at: now.toISOString(),
        };

        if (config.mode === "live" && isBrokerReady(connection)) {
          const placed = await brokerPlaceOrder(base44, connection, {
            symbol,
            direction: setup.direction,
            lots,
            stopLoss: setup.stop_loss,
            takeProfit,
            comment: `qs-${setup.confidence}`,
          });
          order.broker_position_id = placed?.positionId || placed?.orderId || placed?.positionStringId || "";
          if (Number.isFinite(Number(placed?.price)) && Number(placed.price) > 0) {
            order.entry_price = Number(placed.price);
          }
          // The broker may widen a stop or target that sat inside its minimum
          // stop distance; record what is actually on the ticket.
          const appliedSl = Number(placed?.stopLoss ?? placed?.sl);
          const appliedTp = Number(placed?.takeProfit ?? placed?.tp);
          if (Number.isFinite(appliedSl) && appliedSl > 0) order.stop_loss = appliedSl;
          if (Number.isFinite(appliedTp) && appliedTp > 0) order.take_profit = appliedTp;
        }

        return base44.entities.Trade.create(order);
      }),
    );
    for (const outcome of placements) {
      if (outcome.status === "fulfilled") {
        currentOpen.push(outcome.value);
        snapshot.tradesToday += 1;
        openedCount += 1;
        filled += 1;
      } else {
        lastError = outcome.reason;
      }
    }
    if (filled === 0 && lastError) {
      await base44.entities.Signal.update(signal.id, {
        acted: false,
        blocked_by: `Broker rejected: ${lastError.message || lastError}`,
      });
    }
  }

  const closedResults = await closing;
  await marking;
  for (const closed of closedResults) {
    closedNow.push(closed);
    snapshot.equity += Number(closed.pnl) || 0;
  }

  return {
    source,
    signals: signals.length,
    opened: openedCount,
    closed: closedNow.length,
    equity: snapshot.equity,
    halted: Boolean(config.kill_switch) || !config.armed,
  };
  } finally {
    await base44.entities.EngineConfig.update(config.id, {
      cycle_lock_at: new Date(0).toISOString(),
    }).catch(() => {});
  }
}
