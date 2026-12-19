import { ShieldAlert } from "lucide-react";

export default function RiskNotice({ compact = false }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border/60 bg-secondary/20 px-4 py-3">
      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/80" />
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {compact
          ? "Simulated and historical results do not predict live performance."
          : "Scalping is leveraged and fast. Backtests and paper results do not predict live performance, and broker conditions (spread, slippage, execution) change outcomes. Run the engine only with capital you can afford to lose, and keep the daily loss cap on."}
      </p>
    </div>
  );
}
