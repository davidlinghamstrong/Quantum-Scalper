import { cn } from "@/lib/utils";

export default function SignalFeed({ signals = [], threshold = 62 }) {
  return (
    <section className="panel flex flex-col">
      <header className="flex items-center justify-between border-b border-border/60 px-5 py-4">
        <h2 className="text-[13px] font-medium text-foreground">Signal tape</h2>
        <span className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">threshold {threshold}</span>
      </header>

      {signals.length === 0 ? (
        <div className="px-5 py-12 text-center text-[12.5px] text-muted-foreground">No signals evaluated yet.</div>
      ) : (
        <ul className="divide-y divide-border/40">
          {signals.map((s) => {
            const pass = Number(s.confidence) >= threshold;
            return (
              <li key={s.id} className="flex items-center gap-3 px-5 py-3">
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    s.direction === "long" ? "bg-emerald-400" : "bg-rose-400",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-medium text-foreground">{s.symbol}</span>
                    <span className="text-[10.5px] uppercase tracking-[0.1em] text-muted-foreground">{s.direction}</span>
                    {s.acted ? (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[9.5px] uppercase tracking-[0.1em] text-primary">
                        taken
                      </span>
                    ) : null}
                  </div>
                  {s.reason ? <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{s.reason}</p> : null}
                </div>
                <div className="text-right">
                  <p className={cn("num text-[12px]", pass ? "text-foreground" : "text-muted-foreground")}>{s.confidence}</p>
                  <p className="num text-[9.5px] text-muted-foreground/80">{s.time}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
