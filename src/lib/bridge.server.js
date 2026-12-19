// Request/response link to the local MT5 bridge agent. The agent polls an
// entity for commands and writes results back; callers here wait briefly for
// the answer so the engine can keep a plain async call style.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bridgeCall(base44, connection, type, payload = {}, timeoutMs = 30000) {
  const command = await base44.entities.BridgeCommand.create({
    bridge_id: connection.id,
    type,
    payload,
    status: "pending",
  });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(150);
    const latest = await base44.entities.BridgeCommand.get(command.id).catch(() => null);
    if (!latest) continue;
    if (latest.status === "done") return latest.result ?? {};
    if (latest.status === "error") throw new Error(latest.error || "The MT5 bridge reported an error.");
  }

  // The agent's round trip can land just after the deadline; check once more
  // before writing the command off as expired.
  const last = await base44.entities.BridgeCommand.get(command.id).catch(() => null);
  if (last?.status === "done") return last.result ?? {};
  if (last?.status === "error") throw new Error(last.error || "The MT5 bridge reported an error.");

  await base44.entities.BridgeCommand.update(command.id, { status: "expired" }).catch(() => {});
  throw new Error("The MT5 bridge did not answer in time. Check that the bridge agent is running on your PC.");
}

export async function bridgeCandles(base44, connection, symbol, timeframe, bars) {
  const res = await bridgeCall(base44, connection, "candles", { symbol, timeframe, bars }, 35000);
  if (Array.isArray(res)) return res;
  return res?.candles ?? res?.items ?? [];
}

export const bridgePrice = (base44, connection, symbol, timeoutMs = 25000) =>
  bridgeCall(base44, connection, "price", { symbol }, timeoutMs);

export const bridgePlaceOrder = (base44, connection, order) =>
  bridgeCall(base44, connection, "place_order", order, 30000);

export const bridgeClosePosition = (base44, connection, positionId) =>
  bridgeCall(base44, connection, "close_position", { positionId }, 30000);

export const bridgePositions = (base44, connection) =>
  bridgeCall(base44, connection, "positions", {}, 8000);
