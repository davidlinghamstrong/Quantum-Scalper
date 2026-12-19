import { cn } from "@/lib/utils";

const TONES = {
  default: "text-foreground",
  positive: "text-emerald-400",
  negative: "text-rose-400",
  warning: "text-amber-400",
};

export default function StatTile({ label, value, sub, tone = "default", hint }) {
  return (
    <div className="panel relative overflow-hidden p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="eyebrow">{label}</p>
        {hint ? <span className="text-[10px] text-muted-foreground/80">{hint}</span> : null}
      </div>
      <p className={cn("num mt-3 text-[22px] font-medium leading-none tracking-tight", TONES[tone])}>{value}</p>
      {sub ? <p className="mt-2.5 text-[11.5px] leading-snug text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
