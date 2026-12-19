// Endpoint the local MT5 bridge agent polls. The agent proves itself with the
// pairing token from the Broker page (x-bridge-token), posts back results and
// an account heartbeat, and receives the commands waiting for it.
import { createFileRoute } from "@tanstack/react-router";
import { verifyCaller } from "@/lib/auth-middleware";

const list = (page) => (Array.isArray(page) ? page : page?.items ?? []);

async function verifyBridge({ request, context }) {
  const token = request.headers.get("x-bridge-token");
  if (!token) return null;
  const base44 = context.getBase44().asServiceRole;
  const found = list(
    await base44.entities.BrokerConnection.filter(
      { provider: "local", bridge_token: token },
      { limit: 1 },
    ),
  );
  return found[0] ?? null;
}

export const Route = createFileRoute("/api/public-routes/bridge")({
  server: {
    middleware: [verifyCaller(verifyBridge)],
    handlers: {
      POST: async ({ request, context }) => {
        const base44 = context.getBase44().asServiceRole;
        const connection = context.caller;
        const body = await request.json().catch(() => ({}));
        const now = new Date().toISOString();

        // 1) results of commands the agent just executed
        const results = Array.isArray(body.results) ? body.results.slice(0, 50) : [];
        const writes = [];
        for (const r of results) {
          if (!r?.id) continue;
          // The stored result field is an object. Candle lists arrive as an
          // array, so wrap them or the update is rejected and the command
          // stays dispatched until it expires.
          const raw = r.ok ? r.result ?? {} : {};
          const result =
            raw && typeof raw === "object" && !Array.isArray(raw) ? raw : { items: raw ?? [] };
          writes.push(
            base44.entities.BridgeCommand.update(r.id, {
              status: r.ok ? "done" : "error",
              result,
              error: r.ok ? "" : String(r.error || "Bridge error").slice(0, 400),
              completed_at: now,
            }).catch(() => {}),
          );
        }

        // 2) heartbeat: keep the connection marked online and store the account snapshot
        const seenMs = connection.last_seen ? new Date(connection.last_seen).getTime() : 0;
        const patch = {};
        if (Date.now() - seenMs > 4000) patch.last_seen = now;
        if (connection.status !== "deployed") patch.status = "deployed";
        if (connection.error_message) patch.error_message = "";
        if (body.account) {
          const a = body.account;
          patch.last_seen = now;
          patch.last_sync = now;
          patch.balance = Number(a.balance) || 0;
          patch.equity = Number(a.equity) || 0;
          patch.currency = a.currency || "USD";
          patch.leverage = Number(a.leverage) || 0;
          patch.is_demo = Boolean(a.is_demo);
          patch.login = String(a.login || connection.login || "");
          patch.server = String(a.server || connection.server || "");
          patch.account_name = String(a.name || connection.account_name || "");
          patch.agent_version = Number(a.agent_version) || 0;
        }
        if (Object.keys(patch).length) {
          writes.push(base44.entities.BrokerConnection.update(connection.id, patch).catch(() => {}));
        }
        await Promise.all(writes);

        // 3) hand out pending commands, oldest first. Queried only after the
        // result writes above so a finished command is never dispatched twice.
        const pending = list(
          await base44.entities.BridgeCommand.filter(
            { bridge_id: connection.id, status: "pending" },
            { sort: "created_date", limit: 10 },
          ),
        );
        const commands = [];
        const updates = [];
        for (const cmd of pending) {
          if (Date.now() - new Date(cmd.created_date).getTime() > 30000) {
            updates.push({ id: cmd.id, status: "expired" });
            continue;
          }
          if (commands.length >= 5) continue;
          updates.push({ id: cmd.id, status: "dispatched" });
          commands.push({ id: cmd.id, type: cmd.type, payload: cmd.payload || {} });
        }
        if (updates.length) {
          await base44.entities.BridgeCommand.bulkUpdate(updates).catch(() => {});
        }

        return Response.json({ commands });
      },
    },
  },
});
