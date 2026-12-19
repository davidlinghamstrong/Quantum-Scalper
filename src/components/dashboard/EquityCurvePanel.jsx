import { ClientOnly } from "@tanstack/react-router";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border/80 bg-popover px-3 py-2 shadow-xl">
      <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className="num mt-1 text-[13px] text-foreground">
        ${Number(payload[0].value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </p>
    </div>
  );
}

export default function EquityCurvePanel({ points, note, change }) {
  return (
    <section className="panel flex flex-col p-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[13px] font-medium text-foreground">Equity curve</h2>
          <p className="mt-1 text-[11.5px] text-muted-foreground">{note}</p>
        </div>
        {change ? <span className="num text-[12.5px] text-emerald-400">{change}</span> : null}
      </header>

      <div className="mt-6 h-[248px] w-full">
        <ClientOnly fallback={<div className="h-full w-full rounded-lg bg-secondary/40" />}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 4, right: 6, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(158 62% 52%)" stopOpacity={0.26} />
                  <stop offset="100%" stopColor="hsl(158 62% 52%)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="hsl(210 12% 15%)" strokeDasharray="3 4" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "hsl(210 10% 50%)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                minTickGap={44}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fill: "hsl(210 10% 50%)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={56}
                domain={["dataMin - 30", "dataMax + 30"]}
                tickFormatter={(v) => `${Math.round(v / 100) / 10}k`}
              />
              <Tooltip content={<ChartTip />} cursor={{ stroke: "hsl(210 12% 24%)" }} />
              <Area
                type="monotone"
                dataKey="equity"
                stroke="hsl(158 62% 52%)"
                strokeWidth={1.6}
                fill="url(#equityFill)"
                dot={false}
                activeDot={{ r: 3, fill: "hsl(158 62% 52%)", stroke: "hsl(210 16% 4%)", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ClientOnly>
      </div>
    </section>
  );
}
