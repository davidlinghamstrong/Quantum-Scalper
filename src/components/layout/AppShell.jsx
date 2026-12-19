import { Link, useRouterState } from "@tanstack/react-router";
import { Activity, Cpu, FlaskConical, LayoutDashboard, LogOut, Plug } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import AutoCycle from "@/components/engine/AutoCycle";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Command", icon: LayoutDashboard },
  { to: "/engine", label: "Engine", icon: Cpu },
  { to: "/backtest", label: "Backtest", icon: FlaskConical },
  { to: "/trades", label: "Trades", icon: Activity },
  { to: "/broker", label: "Broker", icon: Plug },
];

function Mark() {
  return (
    <span className="relative flex h-9 w-9 items-center justify-center rounded-[10px] border border-primary/25 bg-primary/10">
      <span className="absolute inset-[6px] rounded-full border border-primary/25" />
      <span className="h-1.5 w-1.5 rounded-full bg-primary shadow-[0_0_12px_hsl(var(--primary)/0.9)]" />
    </span>
  );
}

export default function AppShell({ children }) {
  const { user, logout } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (to) => (to === "/" ? pathname === "/" : pathname.startsWith(to));
  const initials = (user?.full_name || user?.email || "Q").slice(0, 1).toUpperCase();

  return (
    <div className="min-h-screen">
      <AutoCycle />
      <div className="mx-auto flex w-full max-w-[1560px]">
        <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-border/60 px-4 py-6 lg:flex">
          <Link to="/" className="flex items-center gap-3 px-2">
            <Mark />
            <span className="flex flex-col leading-none">
              <span className="text-[13px] font-semibold tracking-tight text-foreground">Quantum Scalper</span>
              <span className="mt-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">MT5 engine</span>
            </span>
          </Link>

          <nav className="mt-9 flex flex-col gap-1">
            {NAV.map(({ to, label, icon: Icon }) => {
              const active = isActive(to);
              return (
                <Link
                  key={to}
                  to={to}
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition-colors",
                    active
                      ? "bg-secondary text-foreground"
                      : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                  )}
                >
                  <Icon className={cn("h-4 w-4", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                  {label}
                  {active ? <span className="ml-auto h-1 w-1 rounded-full bg-primary" /> : null}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto rounded-lg border border-border/60 bg-secondary/30 p-3">
            <p className="eyebrow">Session</p>
            <p className="mt-2 truncate text-[12px] text-foreground">{user?.full_name || user?.email || "Operator"}</p>
            <button
              type="button"
              onClick={() => logout()}
              className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/60 bg-background/85 px-4 py-3 backdrop-blur-xl sm:px-6 lg:px-8">
            <Link to="/" className="flex items-center gap-2.5 lg:hidden">
              <Mark />
              <span className="text-[13px] font-semibold tracking-tight">Quantum Scalper</span>
            </Link>
            <div className="ml-auto flex items-center gap-3">
              <span className="hidden items-center gap-2 rounded-full border border-border/70 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-muted-foreground sm:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                Paper mode
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border/70 bg-secondary text-[12px] font-medium text-foreground">
                {initials}
              </span>
            </div>
          </header>

          <nav className="no-scrollbar flex gap-1 overflow-x-auto border-b border-border/60 px-3 py-2 lg:hidden">
            {NAV.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                className={cn(
                  "shrink-0 rounded-md px-3 py-1.5 text-[12px] transition-colors",
                  isActive(to) ? "bg-secondary text-foreground" : "text-muted-foreground",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>

          <main className="flex-1 px-4 pb-20 pt-6 sm:px-6 lg:px-8 lg:pt-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
