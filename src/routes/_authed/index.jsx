import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import PageHeader from "@/components/layout/PageHeader";
import StatTile from "@/components/dashboard/StatTile";
import EquityCurvePanel from "@/components/dashboard/EquityCurvePanel";
import RiskEnvelope from "@/components/dashboard/RiskEnvelope";
import EngineStatusCard from "@/components/dashboard/EngineStatusCard";
import RobotControl from "@/components/dashboard/RobotControl";
import OpenPositionsTable from "@/components/dashboard/OpenPositionsTable";
import SignalFeed from "@/components/dashboard/SignalFeed";
import RiskNotice from "@/components/RiskNotice";
import { getDeskState, closeTrade } from "@/lib/server-fns";
import { fmtTime, money, signedMoney } from "@/lib/format";

export const Route = createFileRoute("/_authed/")({
  head: () => ({ meta: [{ title: "Command center — Quantum Scalper" }] }),
  component: CommandPage,
});

function CommandPage() {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getDeskState);
  const closePosition = useServerFn(closeTrade);

  const { data, isLoading } = useQuery({
    queryKey: ["desk-state"],
    queryFn: () => fetchState(),
    refetchInterval: 60000,
  });

  const close = useMutation({
    mutationFn: (id) => closePosition({ data: { id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["desk-state"] });
      queryClient.invalidateQueries({ queryKey: ["trades"] });
      toast.success("Position closed.");
    },
    onError: (error) => toast.error(error.message || "Could not close the position."),
  });

  const armed = Boolean(data?.config?.armed) && !data?.config?.kill_switch;

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Command center" title="Scalping desk" description="Loading the desk…" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="panel h-[104px] animate-pulse bg-secondary/30" />
          ))}
        </div>
        <div className="panel h-[320px] animate-pulse bg-secondary/20" />
      </div>
    );
  }

  const { config, account, openTrades, signals, curve, dataSource } = data;
  const capAmount = account.equity * (Number(config.daily_loss_cap_pct) / 100);
  const lossUsed = Math.min(0, account.realizedToday) * -1;
  const todayDelta = account.realizedToday;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Command center"
        title="Scalping desk"
        description="One account, one risk budget, every trade accounted for. Each setup is scored across trend, momentum, structure, volatility and session before a single order is considered."
        actions={
          <>
            <Link
              to="/engine"
              className="rounded-lg border border-border/70 px-3 py-2 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
            >
              Configure
            </Link>
            <RobotControl running={armed} mode={config.mode} />
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Account equity"
          value={money(account.equity)}
          sub={`Balance ${money(account.balance)} · ${config.mode} mode`}
        />
        <StatTile
          label="Today"
          value={signedMoney(account.realizedToday)}
          tone={account.realizedToday >= 0 ? "positive" : "negative"}
          sub={`${account.tradesToday} trades · floating ${signedMoney(account.openPnl)}`}
        />
        <StatTile
          label="Win rate"
          value={`${account.winRate}%`}
          sub={`${account.trades} closed trades`}
        />
        <StatTile
          label="Expectancy"
          value={`${account.expectancyR}R`}
          tone={account.expectancyR >= 0 ? "default" : "negative"}
          sub="Average result per trade"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        {curve.length > 1 ? (
          <EquityCurvePanel
            points={curve}
            note={`${curve.length} points · ${account.trades} closed trades`}
            change={signedMoney(account.realized)}
          />
        ) : (
          <section className="panel flex min-h-[300px] flex-col items-center justify-center p-8 text-center">
            <p className="text-[13px] text-foreground">No closed trades yet</p>
            <p className="mt-2 max-w-sm text-[12px] leading-relaxed text-muted-foreground">
              Press Start robot and it begins trading on its own. Every closed position is written to the
              journal and the equity curve builds from there.
            </p>
          </section>
        )}

        <div className="flex flex-col gap-4">
          <EngineStatusCard
            armed={armed}
            mode={config.mode === "live" ? "Live orders" : "Paper fills"}
            source={dataSource}
            lastTick={fmtTime(signals[0]?.evaluated_at)}
          />
          <RiskEnvelope
            halted={Boolean(config.kill_switch) || account.realizedToday <= -capAmount}
            items={[
              {
                label: "Daily loss cap",
                used: lossUsed,
                max: capAmount,
                display: `${money(lossUsed)} / ${money(capAmount)}`,
              },
              {
                label: "Open positions",
                used: openTrades.length,
                max: config.max_open_positions,
                display: `${openTrades.length} / ${config.max_open_positions}`,
              },
              {
                label: "Trades today",
                used: Number(config.max_trades_per_day) > 0 ? account.tradesToday : 0,
                max: Number(config.max_trades_per_day) > 0 ? config.max_trades_per_day : 1,
                display: Number(config.max_trades_per_day) > 0 ? `${account.tradesToday} / ${config.max_trades_per_day}` : `${account.tradesToday} · unlimited`,
              },
              {
                label: "Risk per trade",
                used: config.risk_per_trade_pct,
                max: 2,
                display: `${Number(config.risk_per_trade_pct).toFixed(2)}% / 2.00%`,
              },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        <OpenPositionsTable
          positions={openTrades.map((t) => ({ ...t, entry: t.entry_price }))}
          onClose={(p) => close.mutate(p.id)}
        />
        <SignalFeed
          signals={signals.map((s) => ({
            id: s.id,
            symbol: s.symbol,
            direction: s.direction,
            confidence: s.confidence,
            acted: s.acted,
            reason: s.acted ? s.reason : s.blocked_by || s.reason,
            time: fmtTime(s.evaluated_at),
          }))}
          threshold={config.min_confidence}
        />
      </div>

      <div className="flex items-center justify-between gap-4">
        <p className="text-[11px] text-muted-foreground">
          Today&apos;s net change {signedMoney(todayDelta)} · feed {dataSource}
        </p>
        <Link to="/broker" className="text-[11px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Broker connection
        </Link>
      </div>

      <RiskNotice />
    </div>
  );
}
