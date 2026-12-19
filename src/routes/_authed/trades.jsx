import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import PageHeader from "@/components/layout/PageHeader";
import TradesSummary from "@/components/trades/TradesSummary";
import { priceDecimals } from "@/components/dashboard/OpenPositionsTable";
import { closeTrade, getDeskState } from "@/lib/server-fns";
import { base44 } from "@/api/base44Client";
import { fmtTime, num, signedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/trades")({
  head: () => ({ meta: [{ title: "Trades — Quantum Scalper" }] }),
  component: TradesPage,
});

const TABS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "closed", label: "Closed" },
];

function TradesPage() {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getDeskState);
  const closeFn = useServerFn(closeTrade);
  const [tab, setTab] = useState("all");

  const desk = useQuery({ queryKey: ["desk-state"], queryFn: () => fetchState(), refetchInterval: 15000 });

  const filter = tab === "all" ? {} : { status: tab };
  const trades = useInfiniteQuery({
    queryKey: ["trades", tab],
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      base44.entities.Trade.filter(filter, { sort: "-opened_at", limit: 25, cursor: pageParam }),
    getNextPageParam: (last) => (last?.has_more ? last.next_cursor : undefined),
  });

  const close = useMutation({
    mutationFn: (id) => closeFn({ data: { id } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trades"] });
      queryClient.invalidateQueries({ queryKey: ["desk-state"] });
      toast.success("Position closed.");
    },
    onError: (error) => toast.error(error.message || "Could not close the position."),
  });

  const rows = (trades.data?.pages ?? []).flatMap((p) => p.items ?? []);
  const account = desk.data?.account;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Journal"
        title="Trade journal"
        description="Every position the engine has taken, with the confidence that justified it and the reason it ended."
      />

      {desk.data ? (
        <TradesSummary
          config={desk.data.config}
          account={account}
          openTrades={desk.data.openTrades}
        />
      ) : null}

      <section className="panel overflow-hidden">
        <header className="flex items-center gap-1 border-b border-border/60 px-4 py-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "rounded-md px-3 py-1.5 text-[11.5px] transition-colors",
                tab === t.id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </header>

        {trades.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-9 animate-pulse rounded bg-secondary/40" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <p className="text-[12.5px] text-muted-foreground">Nothing here yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead>
                <tr className="border-b border-border/50">
                  {["Opened", "Symbol", "Side", "Lots", "Entry", "Exit", "P/L", "R", "Conf", "Exit reason", ""].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-2.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const d = priceDecimals(t.symbol);
                  const win = Number(t.pnl) > 0;
                  return (
                    <tr key={t.id} className="border-b border-border/40 last:border-0 hover:bg-secondary/30">
                      <td className="num px-4 py-2.5 text-[11.5px] text-muted-foreground">
                        {t.opened_at ? new Date(t.opened_at).toISOString().slice(5, 16).replace("T", " ") : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-[12px] font-medium text-foreground">{t.symbol}</td>
                      <td className={cn("px-4 py-2.5 text-[11.5px]", t.direction === "long" ? "text-emerald-300" : "text-rose-300")}>
                        {t.direction}
                      </td>
                      <td className="num px-4 py-2.5 text-[11.5px] text-muted-foreground">{num(t.lots)}</td>
                      <td className="num px-4 py-2.5 text-[11.5px] text-foreground">{num(t.entry_price, d)}</td>
                      <td className="num px-4 py-2.5 text-[11.5px] text-muted-foreground">
                        {t.exit_price ? num(t.exit_price, d) : "—"}
                      </td>
                      <td className={cn("num px-4 py-2.5 text-[11.5px]", win ? "text-emerald-400" : Number(t.pnl) < 0 ? "text-rose-400" : "text-muted-foreground")}>
                        {t.status === "closed" ? signedMoney(t.pnl) : "open"}
                      </td>
                      <td className="num px-4 py-2.5 text-[11.5px] text-muted-foreground">
                        {t.status === "closed" ? num(t.r_multiple) : "—"}
                      </td>
                      <td className="num px-4 py-2.5 text-[11.5px] text-muted-foreground">{t.confidence ?? "—"}</td>
                      <td className="px-4 py-2.5 text-[10.5px] uppercase tracking-[0.1em] text-muted-foreground">
                        {t.exit_reason ? String(t.exit_reason).replace("_", " ") : "—"}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {t.status === "open" ? (
                          <button
                            type="button"
                            onClick={() => close.mutate(t.id)}
                            disabled={close.isPending}
                            className="rounded border border-border/70 px-2 py-1 text-[10.5px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
                          >
                            Close
                          </button>
                        ) : (
                          <span className="text-[10.5px] text-muted-foreground/60">
                            {t.closed_at ? fmtTime(t.closed_at) : ""}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {trades.hasNextPage ? (
          <div className="border-t border-border/60 p-3 text-center">
            <button
              type="button"
              onClick={() => trades.fetchNextPage()}
              disabled={trades.isFetchingNextPage}
              className="rounded-md border border-border/70 px-3 py-1.5 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
            >
              {trades.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
