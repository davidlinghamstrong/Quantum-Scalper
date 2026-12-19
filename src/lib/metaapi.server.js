// MetaApi (metaapi.cloud) REST client — the cloud bridge that reaches a
// MetaTrader 5 account from this web app.
import { secrets } from "@/lib/runtime";

const PROVISIONING = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai";

const TIMEFRAMES = { M1: "1m", M5: "5m", M15: "15m" };

export function metaApiToken() {
  return secrets.get("METAAPI_TOKEN") || null;
}

export function clientBase(region) {
  return `https://mt-client-api-v1.${region || "new-york"}.agiliumtrade.agiliumtrade.ai`;
}

async function call(url, { method = "GET", body, token, transactionId, timeout = 25000 } = {}) {
  const authToken = token || metaApiToken();
  if (!authToken) {
    throw Object.assign(new Error("MetaApi token is not configured."), { status: 428 });
  }
  const res = await fetch(url, {
    method,
    headers: {
      "auth-token": authToken,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(transactionId ? { "transaction-id": transactionId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!res.ok) {
    const message =
      data?.message || data?.details?.[0]?.message || data?.error || `MetaApi request failed (${res.status}).`;
    throw Object.assign(new Error(message), { status: res.status });
  }
  return data;
}

export async function provisionAccount({ login, password, server, name, region, transactionId }) {
  const result = await call(`${PROVISIONING}/users/current/accounts`, {
    method: "POST",
    transactionId,
    timeout: 120000,
    body: {
      login,
      password,
      name: name || `MT5 ${login}`,
      server,
      platform: "mt5",
      magic: 0,
      region: region || "new-york",
      type: "cloud-g2",
    },
  });
  // MetaApi answers 202 while it validates the credentials with the broker:
  // the same request must be repeated with the same transaction id later.
  if (result?.error === "AcceptedError") {
    return {
      accepted: true,
      message: result.message || "Account connection validation is in progress.",
      retryAt: result.metadata?.recommendedRetryTime || null,
    };
  }
  return result;
}

export async function deployAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}/deploy`, { method: "POST" });
}

export async function removeAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}`, { method: "DELETE" });
}

export async function getAccount(accountId) {
  return call(`${PROVISIONING}/users/current/accounts/${accountId}`);
}

export async function accountInformation(accountId, region) {
  return call(`${clientBase(region)}/users/current/accounts/${accountId}/account-information`);
}

export async function openPositions(accountId, region) {
  return call(`${clientBase(region)}/users/current/accounts/${accountId}/positions`);
}

export async function currentPrice(accountId, region, symbol) {
  return call(`${clientBase(region)}/users/current/accounts/${accountId}/symbols/${symbol}/current-price`);
}

export async function candles(accountId, region, symbol, timeframe = "M1", limit = 500) {
  const tf = TIMEFRAMES[timeframe] || "1m";
  return call(
    `${clientBase(region)}/users/current/accounts/${accountId}/historical-market-data/symbols/${symbol}/timeframes/${tf}/candles?limit=${limit}`,
  );
}

export async function placeMarketOrder(accountId, region, { symbol, direction, lots, stopLoss, takeProfit, comment }) {
  return call(`${clientBase(region)}/users/current/accounts/${accountId}/trade`, {
    method: "POST",
    body: {
      symbol,
      volume: lots,
      actionType: direction === "long" ? "ORDER_TYPE_BUY" : "ORDER_TYPE_SELL",
      stopLoss,
      takeProfit,
      comment: comment || "quantum-scalper",
    },
  });
}

export async function closeBrokerPosition(accountId, region, positionId) {
  return call(`${clientBase(region)}/users/current/accounts/${accountId}/trade`, {
    method: "POST",
    body: { actionType: "POSITION_CLOSE_ID", positionId },
  });
}

export function normalizeCandles(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c) => ({
      t: new Date(c.time || c.brokerTime).getTime(),
      o: Number(c.open),
      h: Number(c.high),
      l: Number(c.low),
      c: Number(c.close),
      v: Number(c.tickVolume ?? c.volume ?? 0),
      spread: Number(c.spread ?? 0),
    }))
    .filter((c) => Number.isFinite(c.c) && Number.isFinite(c.t))
    .sort((a, b) => a.t - b.t);
}
