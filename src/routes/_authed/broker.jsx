import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plug, ShieldCheck } from "lucide-react";
import PageHeader from "@/components/layout/PageHeader";
import RiskNotice from "@/components/RiskNotice";
import LocalBridgePanel from "@/components/broker/LocalBridgePanel";
import { connectBroker, disconnectBroker, getDeskState, refreshBroker } from "@/lib/server-fns";
import { fmtTime, money } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/broker")({
  head: () => ({ meta: [{ title: "Broker — Quantum Scalper" }] }),
  component: BrokerPage,
});

const REGIONS = ["new-york", "london", "frankfurt", "singapore", "tokyo", "sydney"];

const STATUS_STYLES = {
  deployed: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  online: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  provisioning: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  offline: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  error: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  unconfigured: "border-border/70 bg-secondary text-muted-foreground",
};

function TextField({ label, value, onChange, placeholder, type = "text", hint }) {
  return (
    <label className="block">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="mt-1.5 w-full rounded-lg border border-border/70 bg-secondary/30 px-2.5 py-2 text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary/40"
      />
      {hint ? <span className="mt-1 block text-[10.5px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function BrokerPage() {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getDeskState);
  const connectFn = useServerFn(connectBroker);
  const refreshFn = useServerFn(refreshBroker);
  const disconnectFn = useServerFn(disconnectBroker);

  const { data } = useQuery({
    queryKey: ["desk-state"],
    queryFn: () => fetchState(),
    refetchInterval: (query) => {
      const connection = query.state.data?.connection;
      if (connection?.provider === "local") return 5000;
      return connection?.status === "provisioning" && !connection?.error_message ? 5000 : false;
    },
  });
  const [form, setForm] = useState({ login: "", password: "", server: "", name: "", region: "new-york" });
  const [tab, setTab] = useState(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["desk-state"] });

  const connect = useMutation({
    mutationFn: () => connectFn({ data: form }),
    onSuccess: () => {
      invalidate();
      toast.success("MetaApi is validating your MT5 credentials. This usually takes one to two minutes.");
    },
    onError: (error) => toast.error(error.message || "Could not link the account."),
  });

  const sync = useMutation({
    mutationFn: () => refreshFn(),
    onSuccess: () => {
      invalidate();
      toast.success("Account synced from the broker.");
    },
    onError: (error) => {
      invalidate();
      toast.error(error.message || "The broker has not answered yet.");
    },
  });

  const disconnect = useMutation({
    mutationFn: () => disconnectFn(),
    onSuccess: () => {
      invalidate();
      toast.success("Account unlinked.");
    },
    onError: (error) => toast.error(error.message || "Could not unlink the account."),
  });

  const connection = data?.connection;
  const isLocal = connection?.provider === "local";
  const activeTab = tab ?? (isLocal || !connection ? "local" : "metaapi");
  const status = connection
    ? isLocal
      ? connection.bridge_online
        ? "online"
        : "offline"
      : connection.status
    : "unconfigured";
  const ready = data?.brokerReady;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Connectivity"
        title="Broker connection"
        description="MetaTrader 5 runs on a terminal, not in a browser. Link it through the free local bridge on your own PC, or through MetaApi's hosted cloud terminal."
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <section className="panel h-fit p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-medium text-foreground">Connection</h2>
            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.14em]", STATUS_STYLES[status])}>
              {status}
            </span>
          </div>

          <dl className="mt-4 space-y-2.5 text-[11.5px]">
            {isLocal ? (
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">Local bridge</dt>
                <dd className={connection?.bridge_online ? "text-emerald-300" : "text-amber-300"}>
                  {connection?.bridge_online ? "Online" : "Offline"}
                </dd>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">MetaApi token</dt>
                <dd className={ready ? "text-emerald-300" : "text-amber-300"}>{ready ? "Configured" : "Missing"}</dd>
              </div>
            )}
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">MT5 login</dt>
              <dd className="num text-foreground">{connection?.login || "—"}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Server</dt>
              <dd className="max-w-[60%] truncate text-right text-foreground">{connection?.server || "—"}</dd>
            </div>
            {!isLocal ? (
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">Region</dt>
                <dd className="text-foreground">{connection?.region || "—"}</dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Balance</dt>
              <dd className="num text-foreground">{connection?.balance != null ? money(connection.balance) : "—"}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Equity</dt>
              <dd className="num text-foreground">{connection?.equity != null ? money(connection.equity) : "—"}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">{isLocal ? "Last seen" : "Last sync"}</dt>
              <dd className="num text-foreground">
                {fmtTime(isLocal ? connection?.last_seen : connection?.last_sync)}
              </dd>
            </div>
          </dl>

          {connection?.error_message ? (
            <p className="mt-4 rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-[11px] leading-relaxed text-rose-200/90">
              {connection.error_message}
            </p>
          ) : null}

          {connection ? (
            <div className="mt-4 flex gap-2">
              {isLocal || connection.account_id ? (
                <button
                  type="button"
                  onClick={() => sync.mutate()}
                  disabled={sync.isPending}
                  className="flex-1 rounded-lg bg-primary px-3 py-2 text-[12px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {sync.isPending ? "Checking…" : "Sync account"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => disconnect.mutate()}
                disabled={disconnect.isPending}
                className="flex-1 rounded-lg border border-border/70 px-3 py-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
              >
                Unlink
              </button>
            </div>
          ) : null}
        </section>

        <div className="space-y-3">
          <div className="inline-flex rounded-lg border border-border/70 p-1">
            <button
              type="button"
              onClick={() => setTab("local")}
              className={cn(
                "rounded-md px-3 py-1.5 text-[11.5px] transition-colors",
                activeTab === "local" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Local bridge · free
            </button>
            <button
              type="button"
              onClick={() => setTab("metaapi")}
              className={cn(
                "rounded-md px-3 py-1.5 text-[11.5px] transition-colors",
                activeTab === "metaapi" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              MetaApi · cloud
            </button>
          </div>

          {activeTab === "local" ? (
            <LocalBridgePanel connection={connection} />
          ) : (
            <section className="panel p-5">
              <div className="flex items-center gap-2">
                <Plug className="h-3.5 w-3.5 text-primary" />
                <h2 className="text-[13px] font-medium text-foreground">
                  {connection && !isLocal ? "Relink an account" : "Link your MT5 account"}
                </h2>
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                Use your broker&apos;s MT5 login, password and server name (exactly as shown in the MT5 terminal when
                you sign in). The credentials go straight to MetaApi over TLS and are never stored in this app.
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <TextField label="MT5 login" value={form.login} onChange={(v) => setForm({ ...form, login: v })} placeholder="12345678" />
                <TextField
                  label="MT5 password"
                  type="password"
                  value={form.password}
                  onChange={(v) => setForm({ ...form, password: v })}
                  placeholder="••••••••"
                  hint="Sent to MetaApi once, never saved here."
                />
                <TextField
                  label="Server"
                  value={form.server}
                  onChange={(v) => setForm({ ...form, server: v })}
                  placeholder="ICMarketsSC-Demo"
                />
                <TextField label="Label" value={form.name} onChange={(v) => setForm({ ...form, name: v })} placeholder="Scalping demo" />
              </div>

              <p className="mt-4 text-[11px] text-muted-foreground">MetaApi region</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {REGIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setForm({ ...form, region: r })}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-[11.5px] transition-colors",
                      form.region === r
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border/70 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => connect.mutate()}
                disabled={connect.isPending || !ready || !form.login || !form.password || !form.server}
                className="mt-5 w-full rounded-lg bg-primary px-3 py-2.5 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {connect.isPending ? "Linking account…" : "Link account"}
              </button>

              {status === "provisioning" && !connection?.account_id ? (
                <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
                  MetaApi is validating your MT5 credentials and setting up the cloud terminal. This usually takes
                  one to two minutes, and this page updates by itself.
                </p>
              ) : null}

              {!ready ? (
                <p className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
                  Add your MetaApi token to the app secrets to enable linking. Until then the engine runs on the
                  simulated feed in paper mode.
                </p>
              ) : null}

              <div className="mt-5 flex items-start gap-2 rounded-lg border border-border/60 px-3 py-2.5">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80" />
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  Start with a demo account. MetaApi provisions a cloud terminal for the account, then the engine can
                  read candles, place market orders with stop and target attached, and close positions.
                </p>
              </div>
            </section>
          )}
        </div>
      </div>

      <RiskNotice compact />
    </div>
  );
}
