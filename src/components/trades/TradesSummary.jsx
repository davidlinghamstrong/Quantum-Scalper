import StatTile from "@/components/dashboard/StatTile";
import RiskEnvelope from "@/components/dashboard/RiskEnvelope";
import { money, signedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export default function TradesSummary({ config, account, openTrades = [] }) {
  if (!config || !account) return null;

  const capAmount = account.equity * (Number(config.daily_loss_cap_pct || 0) / 100);
  const lossUsed = Math.min(0, account.realizedToday) * -1;
  const dayTotal = account.realizedToday + account.openPnl;
  const capHit = capAmount > 0 && account.realizedToday <= -capAmount;
  const halted = Boolean(config.kill_switch) || capHit;
  const running = Boolean(config.armed) && !halted;

  const status = config.kill_switch
    ? { label: "Kill switch on", tone: "border-rose-500/30 bg-rose-500/10 text-rose-300" }
    : capHit
      ? { label: "Daily cap reached", tone: "border-rose-500/30 bg-rose-500/10 text-rose-300" }
      : running
        ? { label: "Robot running", tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" }
        : { label: "Robot stopped", tone: "border-border/70 bg-secondary/40 text-muted-foreground" };

  return (
    <section className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-medium text-foreground">Live summary</h2>
        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.14em]", status.tone)}>
          {status.label}
        </span>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Balance"
          value={money(account.balance)}
          sub={`Equity ${money(account.equity)} · floating ${signedMoney(account.openPnl)}`}
        />
        <StatTile
          label="Today's profit"
          value={signedMoney(dayTotal)}
          tone={dayTotal >= 0 ? "positive" : "negative"}
          sub={`Closed ${signedMoney(account.realizedToday)} · floating ${signedMoney(account.openPnl)}`}
        />
        <StatTile
          label="Open positions"
          value={`${openTrades.length} / ${config.max_open_positions}`}
          sub={
            openTrades.length
              ? openTrades.map((t) => `${t.symbol} ${t.direction}`).join(" · ")
              : "No open positions"
          }
        />
        <StatTile
          label="Win rate"
          value={`${account.winRate}%`}
          sub={`${account.trades} closed · expectancy ${account.expectancyR}R`}
        />
      </div>

      <RiskEnvelope
        halted={halted}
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
    </section>
  );
}
