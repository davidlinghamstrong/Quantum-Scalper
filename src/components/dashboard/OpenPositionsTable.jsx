import { cn } from "@/lib/utils";

export function priceDecimals(symbol = "") {
  if (symbol.includes("JPY")) return 3;
  if (symbol.startsWith("XAU") || symbol.startsWith("XAG")) return 2;
  return 5;
}

const HEAD = ["Symbol", "Side", "Lots", "Entry", "Stop", "Target", "P/L"];

export default function OpenPositionsTable({ positions = [], onClose }) {
  return (
    <section className="panel overflow-hidden">
      <header className="flex items-center justify-between border-b border-border/60 px-5 py-4">
        <h2 className="text-[13px] font-medium text-foreground">Open positions</h2>
        <span className="num text-[11px] text-muted-foreground">{positions.length}</span>
      </header>

      {positions.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-[12.5px] text-muted-foreground">No open positions. The engine is flat.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left">
            <thead>
              <tr className="border-b border-border/50">
                {HEAD.map((h) => (
                  <th
                    key={h}
                    className={cn(
                      "px-5 py-2.5 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground",
                      h !== "Symbol" && h !== "Side" && "text-right",
                    )}
                  >
                    {h}
                  </th>
                ))}
                {onClose ? <th className="px-5 py-2.5" /> : null}
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => {
                const d = priceDecimals(p.symbol);
                const up = Number(p.pnl) >= 0;
                return (
                  <tr key={p.id} className="border-b border-border/40 last:border-0 hover:bg-secondary/30">
                    <td className="px-5 py-3 text-[12.5px] font-medium text-foreground">{p.symbol}</td>
                    <td className="px-5 py-3">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] uppercase tracking-[0.1em]",
                          p.direction === "long"
                            ? "bg-emerald-500/10 text-emerald-300"
                            : "bg-rose-500/10 text-rose-300",
                        )}
                      >
                        {p.direction}
                      </span>
                    </td>
                    <td className="num px-5 py-3 text-right text-[12px] text-muted-foreground">{Number(p.lots).toFixed(2)}</td>
                    <td className="num px-5 py-3 text-right text-[12px] text-foreground">{Number(p.entry).toFixed(d)}</td>
                    <td className="num px-5 py-3 text-right text-[12px] text-muted-foreground">
                      {p.stop_loss ? Number(p.stop_loss).toFixed(d) : "—"}
                    </td>
                    <td className="num px-5 py-3 text-right text-[12px] text-muted-foreground">
                      {p.take_profit ? Number(p.take_profit).toFixed(d) : "—"}
                    </td>
                    <td className={cn("num px-5 py-3 text-right text-[12px]", up ? "text-emerald-400" : "text-rose-400")}>
                      {up ? "+" : ""}
                      {Number(p.pnl ?? 0).toFixed(2)}
                    </td>
                    {onClose ? (
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onClose(p)}
                          className="rounded border border-border/70 px-2 py-1 text-[10.5px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                        >
                          Close
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
