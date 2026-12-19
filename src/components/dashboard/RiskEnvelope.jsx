import { cn } from "@/lib/utils";

export default function RiskEnvelope({ items, halted }) {
  return (
    <section className="panel p-5">
      <header className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-foreground">Risk envelope</h2>
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.14em]",
            halted
              ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
              : "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
          )}
        >
          {halted ? "Halted" : "Within limits"}
        </span>
      </header>

      <div className="mt-5 space-y-4">
        {items.map((item) => {
          const pct = item.max > 0 ? Math.min(100, Math.round((item.used / item.max) * 100)) : 0;
          const hot = pct >= 80;
          return (
            <div key={item.label}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11.5px] text-muted-foreground">{item.label}</span>
                <span className="num text-[11.5px] text-foreground">{item.display}</span>
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className={cn("h-full rounded-full transition-all", hot ? "bg-amber-400" : "bg-primary/70")}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
