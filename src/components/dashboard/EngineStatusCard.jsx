import { cn } from "@/lib/utils";

export default function EngineStatusCard({ armed, mode, source, lastTick }) {
  return (
    <section className="panel relative overflow-hidden p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-foreground">Engine</h2>
        <span className="flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          <span className="relative flex h-1.5 w-1.5">
            {armed ? (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/70" />
            ) : null}
            <span className={cn("relative h-1.5 w-1.5 rounded-full", armed ? "bg-emerald-400" : "bg-muted-foreground/60")} />
          </span>
          {armed ? "Armed" : "Disarmed"}
        </span>
      </div>

      <dl className="mt-5 space-y-2.5 text-[11.5px]">
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Execution</dt>
          <dd className="text-foreground">{mode}</dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Price feed</dt>
          <dd className="max-w-[62%] truncate text-right text-foreground">{source}</dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Last check</dt>
          <dd className="num text-foreground">{lastTick}</dd>
        </div>
      </dl>

      <p className="mt-5 rounded-lg border border-border/60 bg-secondary/20 px-3 py-2.5 text-center text-[10.5px] leading-relaxed text-muted-foreground">
        {armed
          ? "The robot checks the market every second and trades until you stop it."
          : "Press Start robot and it trades on its own until you stop it."}
      </p>
    </section>
  );
}
