import { createServerFn } from "@tanstack/react-start";
import { waitUntil } from "@/lib/runtime";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import {
  accountSnapshot,
  buildCurve,
  closeTradeById,
  listClosedTrades,
  listOpenTrades,
  loadConfig,
  loadConnection,
  runCycle,
} from "@/lib/engine.server";
import { runBacktest as executeBacktest } from "@/lib/backtest.server";
import { SOURCE_SIM } from "@/lib/market-data.server";
import { isBridgeOnline, isLocal } from "@/lib/broker.server";
import {
  accountInformation,
  deployAccount,
  getAccount,
  metaApiToken,
  provisionAccount,
  removeAccount,
} from "@/lib/metaapi.server";

const items = (page) => (Array.isArray(page) ? page : page?.items ?? []);

const publicConnection = (c) =>
  c
    ? {
        provider: c.provider,
        status: c.status,
        region: c.region,
        login: c.login,
        server: c.server,
        account_name: c.account_name,
        account_id: c.account_id,
        balance: c.balance,
        equity: c.equity,
        currency: c.currency,
        leverage: c.leverage,
        is_demo: c.is_demo,
        last_sync: c.last_sync,
        last_seen: c.last_seen,
        bridge_online: isLocal(c) ? isBridgeOnline(c) : false,
        bridge_token: isLocal(c) ? c.bridge_token || "" : "",
        agent_version: Number(c.agent_version) || 0,
        error_message: c.error_message,
      }
    : null;

export const getDeskState = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const config = await loadConfig(base44);
    const connection = await loadConnection(base44);
    const [openTrades, closedTrades, signalPage] = await Promise.all([
      listOpenTrades(base44),
      listClosedTrades(base44, 300),
      base44.entities.Signal.list({ sort: "-evaluated_at", limit: 12 }),
    ]);
    const signals = items(signalPage);
    const account = accountSnapshot({ config, connection, closedTrades, openTrades });
    return {
      config,
      connection: publicConnection(connection),
      account,
      openTrades,
      signals,
      curve: buildCurve(closedTrades, config.starting_balance),
      dataSource: signals[0]?.data_source || account.source || SOURCE_SIM,
      brokerReady: Boolean(metaApiToken()),
    };
  });

const configPatch = z.object({
  instruments: z.array(z.string().max(20)).max(8).optional(),
  timeframe: z.enum(["M1", "M5", "M15"]).optional(),
  mode: z.enum(["paper", "live"]).optional(),
  armed: z.boolean().optional(),
  kill_switch: z.boolean().optional(),
  starting_balance: z.number().min(100).max(10000000).optional(),
  risk_per_trade_pct: z.number().min(0.05).max(2).optional(),
  fixed_lots: z.number().min(0).max(5).optional(),
  tp_profit_usd: z.number().min(0).max(1000).optional(),
  daily_loss_cap_pct: z.number().min(0.5).max(20).optional(),
  max_open_positions: z.number().min(1).max(10).optional(),
  max_trades_per_day: z.number().min(0).max(1000).optional(),
  min_confidence: z.number().min(40).max(95).optional(),
  max_spread_pips: z.number().min(0.1).max(20).optional(),
  atr_stop_mult: z.number().min(0.3).max(5).optional(),
  reward_ratio: z.number().min(0.5).max(6).optional(),
  cooldown_minutes: z.number().min(0).max(240).optional(),
  sessions: z.array(z.enum(["asia", "london", "newyork"])).max(3).optional(),
});

export const saveConfig = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(configPatch)
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    const config = await loadConfig(base44);
    return base44.entities.EngineConfig.update(config.id, data);
  });

export const runCycleNow = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => runCycle(context.getBase44()));

export const closeTrade = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .handler(async ({ data, context }) => closeTradeById(context.getBase44(), data.id, "manual"));

export const connectBroker = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      login: z.string().min(1).max(30),
      password: z.string().min(1).max(120),
      server: z.string().min(1).max(120),
      name: z.string().max(60).optional(),
      region: z.string().min(1).max(40),
      transaction_id: z.string().min(8).max(64).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    if (!metaApiToken()) {
      throw new Error("Add your MetaApi token to the app secrets before connecting an account.");
    }

    const existing = items(await base44.entities.BrokerConnection.list({ limit: 10 }));
    const record = await base44.entities.BrokerConnection.create({
      provider: "metaapi",
      status: "provisioning",
      region: data.region,
      login: data.login,
      server: data.server,
      account_name: data.name || `MT5 ${data.login}`,
    });
    for (const old of existing) {
      if (old.id !== record.id) await base44.entities.BrokerConnection.delete(old.id);
    }

    const transactionId =
      data.transaction_id ||
      (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`)
        .replace(/[^a-z0-9]/gi, "")
        .slice(0, 32)
        .padEnd(32, "0");

    // MetaApi validates the broker credentials synchronously (about 30s) and
    // then asks to retry for another minute. Run the whole handshake after the
    // response so the page never sits on a long request.
    const link = (async () => {
      for (const old of existing) {
        if (!old.account_id) continue;
        try {
          await removeAccount(old.account_id);
        } catch {
          // best effort cleanup of the previous cloud account
        }
      }

      let created = null;
      for (let attempt = 0; attempt < 6 && !created; attempt++) {
        let res;
        try {
          res = await provisionAccount({
            login: data.login,
            password: data.password,
            server: data.server,
            name: data.name,
            region: data.region,
            transactionId,
          });
        } catch (error) {
          await base44.entities.BrokerConnection.update(record.id, {
            status: "error",
            error_message: error.message,
          });
          return;
        }
        if (res?.accepted) {
          const waitMs = res.retryAt
            ? Math.max(5000, new Date(res.retryAt).getTime() - Date.now())
            : 60000;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        created = res;
      }

      if (!created) {
        await base44.entities.BrokerConnection.update(record.id, {
          status: "error",
          error_message: "MetaApi is still validating this account. Press Link account to try again.",
        });
        return;
      }

      const accountId = created.id || created._id;
      if (!accountId) {
        await base44.entities.BrokerConnection.update(record.id, {
          status: "error",
          error_message: "MetaApi did not return an account id.",
        });
        return;
      }

      // The create response does not always carry the account's real region
      // or state: MetaApi picks the region itself, and client API calls fail
      // until the account is deployed in that region.
      let details = null;
      try {
        details = await getAccount(accountId);
      } catch {
        details = null;
      }
      const region = details?.region || created.region || data.region;
      const state = details?.state || created.state;

      await base44.entities.BrokerConnection.update(record.id, {
        account_id: accountId,
        region,
      });

      if (state !== "DEPLOYED") {
        try {
          await deployAccount(accountId);
        } catch (error) {
          await base44.entities.BrokerConnection.update(record.id, {
            status: "error",
            error_message: `MetaApi could not start the cloud terminal: ${error.message}`,
          });
          return;
        }
      }

      for (let attempt = 0; attempt < 8; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 12000));
        try {
          const info = await accountInformation(accountId, region);
          await base44.entities.BrokerConnection.update(record.id, {
            status: "deployed",
            balance: Number(info.balance) || 0,
            equity: Number(info.equity) || 0,
            currency: info.currency || "USD",
            leverage: Number(info.leverage) || 0,
            is_demo: String(info.type || "").includes("DEMO"),
            last_sync: new Date().toISOString(),
            error_message: "",
          });
          return;
        } catch {
          // the terminal is still booting; keep waiting
        }
      }

      await base44.entities.BrokerConnection.update(record.id, {
        error_message: "The cloud terminal is still starting. Press Sync account in a minute.",
      });
    })().catch(async (error) => {
      try {
        await base44.entities.BrokerConnection.update(record.id, {
          status: "error",
          error_message: error.message,
        });
      } catch {
        // the record may already be gone
      }
    });

    waitUntil(link);
    return record;
  });

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export const createBridgeLink = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const existing = items(await base44.entities.BrokerConnection.list({ limit: 10 }));
    const local = existing.find((c) => c.provider === "local");
    const patch = {
      bridge_token: randomToken(),
      status: "unconfigured",
      last_seen: null,
      error_message: "",
    };
    if (local) return base44.entities.BrokerConnection.update(local.id, patch);

    for (const old of existing) {
      if (old.account_id) {
        try {
          await removeAccount(old.account_id);
        } catch {
          // the old cloud account does not block the local link
        }
      }
      await base44.entities.BrokerConnection.delete(old.id);
    }
    return base44.entities.BrokerConnection.create({
      provider: "local",
      region: "",
      account_name: "MT5 local bridge",
      ...patch,
    });
  });

export const refreshBroker = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const connection = await loadConnection(base44);
    if (!connection) throw new Error("No broker is linked yet.");

    if (isLocal(connection)) {
      if (isBridgeOnline(connection)) {
        return base44.entities.BrokerConnection.update(connection.id, {
          status: "deployed",
          error_message: "",
        });
      }
      throw new Error("The bridge agent is not running. Start the agent on your PC, then press Sync again.");
    }

    if (!connection.account_id) throw new Error("No MetaApi account is linked yet.");

    let details = null;
    try {
      details = await getAccount(connection.account_id);
    } catch (error) {
      const message = `MetaApi could not read the account: ${error.message}`;
      await base44.entities.BrokerConnection.update(connection.id, {
        status: "error",
        error_message: message,
      });
      throw new Error(message);
    }

    const region = details?.region || connection.region;
    const state = details?.state;

    if (state !== "DEPLOYED") {
      try {
        await deployAccount(connection.account_id);
      } catch (error) {
        if (error.status === 402 || error.status === 403) {
          const message = `MetaApi refused to start the cloud terminal: ${error.message}`;
          await base44.entities.BrokerConnection.update(connection.id, {
            region,
            status: "error",
            error_message: message,
          });
          throw new Error(message);
        }
        // already deploying
      }
      await base44.entities.BrokerConnection.update(connection.id, {
        region,
        status: "provisioning",
        error_message: "The cloud terminal is starting. Press Sync account in a minute.",
      });
      throw new Error("The cloud terminal is starting. Press Sync account in a minute.");
    }

    try {
      const info = await accountInformation(connection.account_id, region);
      return base44.entities.BrokerConnection.update(connection.id, {
        region,
        status: "deployed",
        balance: Number(info.balance) || 0,
        equity: Number(info.equity) || 0,
        currency: info.currency || "USD",
        leverage: Number(info.leverage) || 0,
        is_demo: String(info.type || "").includes("DEMO"),
        last_sync: new Date().toISOString(),
        error_message: "",
      });
    } catch (error) {
      const message = `MetaApi has not finished connecting the terminal yet (${error.message}). Press Sync account in a minute.`;
      await base44.entities.BrokerConnection.update(connection.id, {
        region,
        status: "error",
        error_message: message,
      });
      throw new Error(message);
    }
  });

export const disconnectBroker = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const base44 = context.getBase44();
    const connection = await loadConnection(base44);
    if (connection) {
      if (connection.account_id) {
        try {
          await removeAccount(connection.account_id);
        } catch {
          // the local link is still removed
        }
      }
      await base44.entities.BrokerConnection.delete(connection.id);
    }
    return { ok: true };
  });

export const runBacktest = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(
    z.object({
      symbol: z.string().min(3).max(20),
      timeframe: z.enum(["M1", "M5", "M15"]),
      bars: z.number().min(300).max(5000),
    }),
  )
  .handler(async ({ data, context }) => {
    const base44 = context.getBase44();
    const config = await loadConfig(base44);
    const connection = await loadConnection(base44);
    const result = await executeBacktest({
      config,
      symbol: data.symbol,
      timeframe: data.timeframe,
      bars: data.bars,
      connection,
      base44,
    });

    return base44.entities.BacktestRun.create({
      label: `${data.symbol} · ${data.timeframe} · ${result.bars} bars`,
      symbols: [data.symbol],
      timeframe: data.timeframe,
      bars: result.bars,
      data_source: result.source,
      status: "complete",
      params: {
        min_confidence: config.min_confidence,
        risk_per_trade_pct: config.risk_per_trade_pct,
        atr_stop_mult: config.atr_stop_mult,
        reward_ratio: config.reward_ratio,
        sessions: config.sessions,
      },
      metrics: result.metrics,
      equity: result.curve,
      trades: result.trades,
      started_at: new Date().toISOString(),
    });
  });
