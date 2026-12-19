// Broker facade: the engine and market-data layers call these, and they route
// to MetaApi's hosted terminal or to the free local MT5 bridge agent.
import * as meta from "@/lib/metaapi.server";
import {
  bridgeCandles,
  bridgeClosePosition,
  bridgePlaceOrder,
  bridgePositions,
  bridgePrice,
} from "@/lib/bridge.server";

const BRIDGE_FRESH_MS = 45000;

// Older bridge agents do not know the positions command. After the first
// refusal, stop asking for a while so cycles are not slowed by a dead call.
let positionsUnsupportedAt = 0;

export const BROKER_LOCAL = "local";

export function isLocal(connection) {
  return connection?.provider === BROKER_LOCAL;
}

export function isBridgeOnline(connection) {
  if (!isLocal(connection)) return false;
  const seen = connection.last_seen ? new Date(connection.last_seen).getTime() : 0;
  return Date.now() - seen < BRIDGE_FRESH_MS;
}

export function isBrokerReady(connection) {
  if (!connection || connection.status !== "deployed") return false;
  if (isLocal(connection)) return isBridgeOnline(connection);
  return Boolean(connection.account_id);
}

export function brokerLabel(connection) {
  return isLocal(connection) ? "MT5 local bridge" : "MetaApi (MT5)";
}

export async function brokerCandles(base44, connection, symbol, timeframe, bars) {
  if (isLocal(connection)) return bridgeCandles(base44, connection, symbol, timeframe, bars);
  return meta.candles(connection.account_id, connection.region, symbol, timeframe, bars);
}

export async function brokerPrice(base44, connection, symbol, timeoutMs) {
  if (isLocal(connection)) return bridgePrice(base44, connection, symbol, timeoutMs);
  return meta.currentPrice(connection.account_id, connection.region, symbol);
}

// What the broker still holds. `open` is the live position list; `closed`
// carries the realized result of positions the broker closed itself (TP/SL).
// Returns null when the broker cannot answer, so callers fall back to price.
export async function brokerPositions(base44, connection) {
  if (!connection) return null;
  if (isLocal(connection)) {
    if (Date.now() - positionsUnsupportedAt < 60000) return null;
    try {
      const res = await bridgePositions(base44, connection);
      return {
        open: Array.isArray(res?.positions) ? res.positions : [],
        closed: Array.isArray(res?.closed) ? res.closed : [],
      };
    } catch (error) {
      if (String(error?.message || "").toLowerCase().includes("unknown command")) {
        positionsUnsupportedAt = Date.now();
      }
      return null;
    }
  }
  if (!connection.account_id) return null;
  try {
    const raw = await meta.openPositions(connection.account_id, connection.region);
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.positions) ? raw.positions : [];
    return {
      open: list.map((p) => ({
        id: String(p.id ?? p.positionId ?? ""),
        symbol: p.symbol,
        direction: String(p.type || "").includes("SELL") ? "short" : "long",
        lots: Number(p.volume) || 0,
        profit: Number(p.profit) || 0,
      })),
      closed: [],
    };
  } catch {
    return null;
  }
}

export async function brokerPlaceOrder(base44, connection, order) {
  if (isLocal(connection)) return bridgePlaceOrder(base44, connection, order);
  return meta.placeMarketOrder(connection.account_id, connection.region, order);
}

export async function brokerClosePosition(base44, connection, positionId) {
  if (isLocal(connection)) return bridgeClosePosition(base44, connection, positionId);
  return meta.closeBrokerPosition(connection.account_id, connection.region, positionId);
}
