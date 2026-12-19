import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import PageHeader from "@/components/layout/PageHeader";
import RiskNotice from "@/components/RiskNotice";
import { getDeskState, saveConfig } from "@/lib/server-fns";
import { AVAILABLE_SYMBOLS } from "@/lib/symbols";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/engine")({
  head: () => ({ meta: [{ title: "Engine — Quantum Scalper" }] }),
  component: EnginePage,
});

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg border px-2.5 py-1.5 text-[11.5px] transition-colors",
        active
          ? "border-primary/40 bg-primary/10 text-primary"
          : "border-border/70 text-muted-foreground hover:border-foreground/25 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Panel({ title, hint, children }) {
  return (
    <section className="panel p-5">
      <h2 className="text-[13px] font-medium text-foreground">{title}</h2>
      {hint ? <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">{hint}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function NumberField({ label, value, onChange, suffix, step = 1 }) {
  return (
    <label className="block">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="mt-1.5 flex items-center gap-2 rounded-lg border border-border/70 bg-secondary/30 px-2.5 py-2 focus-within:border-primary/40">
        <input
          type="number"
          step={step}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="num w-full bg-transparent text-[12.5px] text-foreground outline-none"
        />
        {suffix ? <span className="text-[10.5px] uppercase tracking-[0.1em] text-muted-foreground">{suffix}</span> : null}
      </span>
    </label>
  );
}

const SESSIONS = [
  { id: "asia", label: "Asia" },
  { id: "london", label: "London" },
  { id: "newyork", label: "New York" },
];

function EnginePage() {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getDeskState);
  const saveFn = useServerFn(saveConfig);
  const { data } = useQuery({ queryKey: ["desk-state"], queryFn: () => fetchState() });

  const [draft, setDraft] = useState(null);
  const [liveConfirm, setLiveConfirm] = useState("");

  useEffect(() => {
    if (data?.config && !draft) setDraft(data.config);
  }, [data, draft]);

  const save = useMutation({
    mutationFn: (payload) => saveFn({ data: payload }),
    onSuccess: (saved) => {
      setDraft(saved);
      queryClient.invalidateQueries({ queryKey: ["desk-state"] });
      toast.success("Engine configuration saved.");
    },
    onError: (error) => toast.error(error.message || "Could not save the configuration."),
  });

  if (!draft) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Configuration" title="Engine" description="Loading configuration…" />
        <div className="panel h-[400px] animate-pulse bg-secondary/20" />
      </div>
    );
  }

  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const toggleIn = (key, value) => {
    const list = draft[key] || [];
    update({ [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] });
  };

  const submit = () => {
    if (draft.mode === "live" && liveConfirm.trim().toUpperCase() !== "ARM LIVE") {
      toast.error("Type ARM LIVE to switch to live execution.");
      return;
    }
    save.mutate({
      instruments: draft.instruments,
      timeframe: draft.timeframe,
      mode: draft.mode,
      armed: Boolean(draft.armed),
      kill_switch: Boolean(draft.kill_switch),
      starting_balance: Number(draft.starting_balance),
      risk_per_trade_pct: Number(draft.risk_per_trade_pct),
      fixed_lots: Number(draft.fixed_lots ?? 0.01),
      tp_profit_usd: Number(draft.tp_profit_usd ?? 1),
      daily_loss_cap_pct: Number(draft.daily_loss_cap_pct),
      max_open_positions: Number(draft.max_open_positions),
      max_trades_per_day: Number(draft.max_trades_per_day),
      min_confidence: Number(draft.min_confidence),
      max_spread_pips: Number(draft.max_spread_pips),
      atr_stop_mult: Number(draft.atr_stop_mult),
      reward_ratio: Number(draft.reward_ratio),
      cooldown_minutes: Number(draft.cooldown_minutes),
      sessions: draft.sessions,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Configuration"
        title="Engine"
        description="The model, the instruments it may touch, and the limits it can never cross. Nothing here is advisory: a breached limit stops the next order."
        actions={
          <button
            type="button"
            onClick={submit}
            disabled={save.isPending}
            className="rounded-lg bg-primary px-4 py-2 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : "Save configuration"}
          </button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Instruments" hint="Scalping spreads are thin on majors and wider on gold. Keep the list short enough to watch.">
          <div className="flex flex-wrap gap-2">
            {AVAILABLE_SYMBOLS.map((s) => (
              <Chip key={s} active={(draft.instruments || []).includes(s)} onClick={() => toggleIn("instruments", s)}>
                {s}
              </Chip>
            ))}
          </div>

          <p className="mt-6 text-[11px] text-muted-foreground">Signal timeframe</p>
          <div className="mt-1.5 flex gap-2">
            {["M1", "M5", "M15"].map((tf) => (
              <Chip key={tf} active={draft.timeframe === tf} onClick={() => update({ timeframe: tf })}>
                {tf}
              </Chip>
            ))}
          </div>

          <p className="mt-6 text-[11px] text-muted-foreground">Trading sessions (UTC)</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {SESSIONS.map((s) => (
              <Chip key={s.id} active={(draft.sessions || []).includes(s.id)} onClick={() => toggleIn("sessions", s.id)}>
                {s.label}
              </Chip>
            ))}
          </div>
        </Panel>

        <Panel title="Risk limits" hint="Set a fixed lot size to always trade that volume (0.01 is the broker minimum). Set it to 0 to size from the stop distance and risk per trade instead.">
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Fixed lot size" value={draft.fixed_lots ?? 0.01} step={0.01} suffix="lots" onChange={(v) => update({ fixed_lots: v })} />
            <NumberField label="Risk per trade" value={draft.risk_per_trade_pct} step={0.05} suffix="%" onChange={(v) => update({ risk_per_trade_pct: v })} />
            <NumberField label="Daily loss cap" value={draft.daily_loss_cap_pct} step={0.5} suffix="%" onChange={(v) => update({ daily_loss_cap_pct: v })} />
            <NumberField label="Max open positions" value={draft.max_open_positions} onChange={(v) => update({ max_open_positions: v })} />
            <NumberField label="Max trades / day (0 = unlimited)" value={draft.max_trades_per_day ?? 0} onChange={(v) => update({ max_trades_per_day: v })} />
            <NumberField label="Max spread" value={draft.max_spread_pips} step={0.1} suffix="pips" onChange={(v) => update({ max_spread_pips: v })} />
            <NumberField label="Cooldown per symbol" value={draft.cooldown_minutes} suffix="min" onChange={(v) => update({ cooldown_minutes: v })} />
          </div>
        </Panel>

        <Panel title="Model" hint="Two entry triggers: an EMA21 pullback rejection or a range breakout, both in the direction of the EMA stack and higher-timeframe trend, with a strong closing candle. When neither forms, a trend-continuation entry refills a closed slot immediately. Score: trend 30, entry trigger 30, momentum 20, structure 15, volatility 10. A setup below the threshold is never taken.">
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Min confidence" value={draft.min_confidence} onChange={(v) => update({ min_confidence: v })} />
            <NumberField label="Stop = ATR ×" value={draft.atr_stop_mult} step={0.1} onChange={(v) => update({ atr_stop_mult: v })} />
            <NumberField label="Profit target" value={draft.tp_profit_usd ?? 1} step={0.5} suffix="$" onChange={(v) => update({ tp_profit_usd: v })} />
            <NumberField label="Reward ratio" value={draft.reward_ratio} step={0.1} suffix="R" onChange={(v) => update({ reward_ratio: v })} />
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
            Each trade closes at the profit target (for example $1 on a 0.01 lot). Set the profit target to 0 to use the
            reward ratio instead, where {Number(draft.reward_ratio).toFixed(1)}R means the take profit is{" "}
            {Number(draft.reward_ratio).toFixed(1)}× the stop distance.
          </p>
        </Panel>

        <Panel title="Execution" hint="Paper fills use the live price of the connected feed. Live mode sends real orders through MetaApi to your MT5 account.">
          <div className="grid grid-cols-2 gap-2">
            <Chip active={draft.mode === "paper"} onClick={() => update({ mode: "paper" })}>
              Paper
            </Chip>
            <Chip active={draft.mode === "live"} onClick={() => update({ mode: "live" })}>
              Live
            </Chip>
          </div>

          {draft.mode === "live" ? (
            <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
              <p className="text-[11px] leading-relaxed text-rose-200/90">
                Live mode places real orders with real money. Type ARM LIVE to confirm you understand the engine can
                lose money faster than you can react.
              </p>
              <input
                value={liveConfirm}
                onChange={(e) => setLiveConfirm(e.target.value)}
                placeholder="ARM LIVE"
                className="num mt-2.5 w-full rounded-md border border-border/70 bg-background px-2.5 py-1.5 text-[12px] text-foreground outline-none focus:border-rose-400/50"
              />
              <p className="mt-2 text-[10.5px] text-muted-foreground">
                {liveConfirm.trim().toUpperCase() === "ARM LIVE"
                  ? "Confirmed. Save to apply."
                  : "Live mode stays off until this matches."}
              </p>
            </div>
          ) : null}

          <div className="mt-4 flex items-center justify-between rounded-lg border border-border/60 px-3 py-2.5">
            <div>
              <p className="text-[12px] text-foreground">Robot running</p>
              <p className="text-[10.5px] text-muted-foreground">Same as Start robot: trades on its own until stopped</p>
            </div>
            <button
              type="button"
              onClick={() => update({ armed: !draft.armed })}
              className={cn(
                "relative h-6 w-11 rounded-full transition-colors",
                draft.armed ? "bg-primary" : "bg-secondary",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-5 w-5 rounded-full bg-background transition-all",
                  draft.armed ? "left-[22px]" : "left-0.5",
                )}
              />
            </button>
          </div>

          <div className="mt-2 flex items-center justify-between rounded-lg border border-border/60 px-3 py-2.5">
            <div>
              <p className="text-[12px] text-foreground">Kill switch</p>
              <p className="text-[10.5px] text-muted-foreground">Blocks every new order immediately</p>
            </div>
            <button
              type="button"
              onClick={() => update({ kill_switch: !draft.kill_switch })}
              className={cn(
                "relative h-6 w-11 rounded-full transition-colors",
                draft.kill_switch ? "bg-rose-500" : "bg-secondary",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-5 w-5 rounded-full bg-background transition-all",
                  draft.kill_switch ? "left-[22px]" : "left-0.5",
                )}
              />
            </button>
          </div>
        </Panel>
      </div>

      <RiskNotice />
    </div>
  );
}
