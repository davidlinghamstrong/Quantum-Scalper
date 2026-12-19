import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import PageHeader from "@/components/layout/PageHeader";
import EquityCurvePanel from "@/components/dashboard/EquityCurvePanel";
import RiskNotice from "@/components/RiskNotice";
import { runBacktest } from "@/lib/server-fns";
import { base44 } from "@/api/base44Client";
import { AVAILABLE_SYMBOLS } from "@/lib/symbols";
import { money, num, signedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/backtest")({
  head: () => ({ meta: [{ title: "Backtest — Quantum Scalper" }] }),
  component: BacktestPage,
});

const BARS = [800, 1500, 3000];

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

function Metric({ label, value, tone = "default" }) {
  const tones = {
    default: "text-foreground",
    positive: "text-emerald-400",
    negative: "text-rose-400",
  };
  return (
    <div className="rounded-lg border border-border/60 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className={cn("num mt-1.5 text-[15px]", tones[tone])}>{value}</p>
    </div>
  );
}

function BacktestPage() {
  const queryClient = useQueryClient();
  const runFn = useServerFn(runBacktest);
  const [symbol, setSymbol] = useState("EURUSD");
  const [timeframe, setTimeframe] = useState("M1");
  const [bars, setBars] = useState(1500);

  const runs = useQuery({
    queryKey: ["backtests"],
    queryFn: () => base44.entities.BacktestRun.list({ sort: "-created_at", limit: 8 }),
  });

  const run = useMutation({
    mutationFn: () => runFn({ data: { symbol, timeframe, bars } }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["backtests"] });
      toast.success(`Backtest complete: ${result.metrics.trades} trades.`);
    },
    onError: (error) => toast.error(error.message || "The backtest could not complete."),
  });

  const result = run.data;
  const metrics = result?.metrics;
  const history = runs.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Validation"
        title="Backtest lab"
        description="Replays the exact scoring model and sizing rules over historical candles. Same thresholds, same filters, same stop logic — so the numbers mean something."
      />

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <section className="panel h-fit p-5">
          <p className="text-[11px] text-muted-foreground">Symbol</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {AVAILABLE_SYMBOLS.map((s) => (
              <Chip key={s} active={symbol === s} onClick={() => setSymbol(s)}>
                {s}
              </Chip>
            ))}
          </div>

          <p className="mt-5 text-[11px] text-muted-foreground">Timeframe</p>
          <div className="mt-1.5 flex gap-2">
            {["M1", "M5", "M15"].map((tf) => (
              <Chip key={tf} active={timeframe === tf} onClick={() => setTimeframe(tf)}>
                {tf}
              </Chip>
            ))}
          </div>

          <p className="mt-5 text-[11px] text-muted-foreground">History</p>
          <div className="mt-1.5 flex gap-2">
            {BARS.map((b) => (
              <Chip key={b} active={bars === b} onClick={() => setBars(b)}>
                {b} bars
              </Chip>
            ))}
          </div>

          <button
            type="button"
            onClick={() => run.mutate()}
            disabled={run.isPending}
            className="mt-5 w-full rounded-lg bg-primary px-3 py-2.5 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {run.isPending ? "Replaying candles…" : "Run backtest"}
          </button>

          {history.length > 0 ? (
            <div className="mt-6">
              <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Recent runs</p>
              <ul className="mt-2 space-y-1">
                {history.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-muted-foreground">{h.label}</span>
                    <span className={cn("num", (h.metrics?.net_pnl ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400")}>
                      {signedMoney(h.metrics?.net_pnl ?? 0)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <div className="space-y-4">
          {!metrics ? (
            <section className="panel flex min-h-[300px] flex-col items-center justify-center p-8 text-center">
              <p className="text-[13px] text-foreground">No run yet</p>
              <p className="mt-2 max-w-sm text-[12px] leading-relaxed text-muted-foreground">
                Pick a symbol and run the replay. You get win rate, profit factor, expectancy in R and the worst
                drawdown, plus the equity path the strategy would have taken.
              </p>
            </section>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Metric label="Net P/L" value={signedMoney(metrics.net_pnl)} tone={metrics.net_pnl >= 0 ? "positive" : "negative"} />
                <Metric label="Win rate" value={`${num(metrics.win_rate, 1)}%`} />
                <Metric label="Profit factor" value={num(metrics.profit_factor)} />
                <Metric label="Expectancy" value={`${num(metrics.expectancy_r)}R`} tone={metrics.expectancy_r >= 0 ? "positive" : "negative"} />
                <Metric label="Trades" value={metrics.trades} />
                <Metric label="Max drawdown" value={`${num(metrics.max_drawdown_pct, 1)}%`} tone="negative" />
                <Metric label="Avg win" value={money(metrics.avg_win)} />
                <Metric label="Avg loss" value={money(metrics.avg_loss)} />
              </div>

              <EquityCurvePanel
                points={result.equity || []}
                note={`${result.symbol} · ${result.timeframe} · ${result.bars} bars · ${result.data_source}`}
                change={`${metrics.return_pct >= 0 ? "+" : ""}${num(metrics.return_pct, 1)}%`}
              />

              <div className="panel overflow-hidden">
                <header className="border-b border-border/60 px-5 py-4">
                  <h2 className="text-[13px] font-medium text-foreground">Last trades</h2>
                </header>
                <div className="max-h-[320px] overflow-auto">
                  <table className="w-full text-left">
                    <thead className="sticky top-0 bg-card">
                      <tr className="border-b border-border/50">
                        {["Side", "Entry", "Exit", "Lots", "P/L", "R", "Exit"].map((h) => (
                          <th
                            key={h}
                            className="px-4 py-2 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(result.trades || [])
                        .slice()
                        .reverse()
                        .slice(0, 40)
                        .map((t, i) => (
                          <tr key={i} className="border-b border-border/40 last:border-0">
                            <td className={cn("px-4 py-2 text-[11.5px]", t.direction === "long" ? "text-emerald-300" : "text-rose-300")}>
                              {t.direction}
                            </td>
                            <td className="num px-4 py-2 text-[11.5px] text-muted-foreground">{num(t.entry, 5)}</td>
                            <td className="num px-4 py-2 text-[11.5px] text-muted-foreground">{num(t.exit, 5)}</td>
                            <td className="num px-4 py-2 text-[11.5px] text-muted-foreground">{num(t.lots)}</td>
                            <td className={cn("num px-4 py-2 text-[11.5px]", t.pnl >= 0 ? "text-emerald-400" : "text-rose-400")}>
                              {signedMoney(t.pnl)}
                            </td>
                            <td className="num px-4 py-2 text-[11.5px] text-muted-foreground">{num(t.r)}</td>
                            <td className="px-4 py-2 text-[10.5px] uppercase tracking-[0.1em] text-muted-foreground">
                              {String(t.exit_reason).replace("_", " ")}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <RiskNotice compact />
    </div>
  );
}
