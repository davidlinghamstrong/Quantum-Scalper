import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Copy, Download, Laptop, RefreshCw } from "lucide-react";
import { createBridgeLink } from "@/lib/server-fns";
import { AGENT_VERSION, BRIDGE_AGENT_SOURCE } from "@/lib/bridgeAgentSource";
import { buildBridgeLauncher } from "@/lib/bridgeLauncher";
import { fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function CodeRow({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied.");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  };
  return (
    <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-border/70 bg-secondary/30 px-2.5 py-2">
      <code className="num min-w-0 flex-1 break-all text-[11px] leading-relaxed text-foreground">{text}</code>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 rounded-md border border-border/70 p-1.5 text-muted-foreground transition-colors hover:text-foreground"
        aria-label="Copy"
      >
        {copied ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3" />}
      </button>
    </div>
  );
}

export default function LocalBridgePanel({ connection }) {
  const queryClient = useQueryClient();
  const createLink = useServerFn(createBridgeLink);

  const isLocal = connection?.provider === "local";
  const token = isLocal ? connection?.bridge_token : null;
  const online = isLocal && Boolean(connection?.bridge_online);

  const create = useMutation({
    mutationFn: () => createLink(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["desk-state"] });
      toast.success("Bridge link created.");
    },
    onError: (error) => toast.error(error.message || "Could not create the bridge link."),
  });

  const APP_URL =
    import.meta.env.VITE_PUBLIC_APP_URL ||
    (typeof window !== "undefined" ? window.location.origin : "");
  const runCommand = `python bridge_agent.py --url ${APP_URL} --token ${token || "YOUR_TOKEN"}`;

  const saveFile = (name, content, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const download = () => saveFile("bridge_agent.py", BRIDGE_AGENT_SOURCE, "text/x-python");

  const downloadLauncher = () =>
    saveFile("start-bridge.bat", buildBridgeLauncher({ url: APP_URL, token: token || "YOUR_TOKEN" }), "application/octet-stream");

  return (
    <section className="panel p-5">
      <div className="flex items-center gap-2">
        <Laptop className="h-3.5 w-3.5 text-primary" />
        <h2 className="text-[13px] font-medium text-foreground">Local MT5 bridge</h2>
        <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-primary">
          Free
        </span>
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
        A small agent on your own Windows PC talks to the MetaTrader 5 terminal that is already open there.
        No paid service in between: the agent checks in with this app every second for work and reports back.
      </p>

      {!token ? (
        <button
          type="button"
          onClick={() => create.mutate()}
          disabled={create.isPending}
          className="mt-5 w-full rounded-lg bg-primary px-3 py-2.5 text-[12.5px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {create.isPending ? "Creating link…" : "Create bridge link"}
        </button>
      ) : (
        <>
          <div className="mt-4 space-y-4">
            <div>
              <p className="text-[11px] text-muted-foreground">
                1. On the Windows PC, install Python 3 from python.org/downloads. In the installer tick{" "}
                <span className="text-foreground">&quot;Add python.exe to PATH&quot;</span> before pressing Install.
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">
                2. Download both files. They land in your Downloads folder.
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={download}
                  className="inline-flex items-center gap-2 rounded-lg border border-border/70 px-3 py-2 text-[12px] text-foreground transition-colors hover:border-primary/40"
                >
                  <Download className="h-3.5 w-3.5 text-primary" />
                  bridge_agent.py
                </button>
                <button
                  type="button"
                  onClick={downloadLauncher}
                  className="inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-[12px] text-primary transition-colors hover:border-primary/60"
                >
                  <Download className="h-3.5 w-3.5" />
                  start-bridge.bat
                </button>
              </div>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">
                3. Open your Downloads folder and double-click{" "}
                <span className="text-foreground">start-bridge.bat</span>. A black window opens, installs what it
                needs the first time and starts the bridge. Keep that window and MetaTrader 5 open while the engine
                trades.
              </p>
              <p className="mt-2 text-[10.5px] text-muted-foreground">Prefer doing it by hand? In Command Prompt, from the folder with the files, run:</p>
              <CodeRow text={runCommand} />
            </div>
          </div>

          <div
            className={cn(
              "mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px]",
              online
                ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-200/90"
                : "border-amber-500/25 bg-amber-500/5 text-amber-100/90",
            )}
          >
            <span
              className={cn("h-1.5 w-1.5 rounded-full", online ? "bg-emerald-400" : "bg-amber-400 animate-pulse")}
            />
            {online
              ? `Bridge connected · last seen ${fmtTime(connection?.last_seen)}`
              : "Waiting for the agent to check in…"}
          </div>

          {online && Number(connection?.agent_version || 0) < AGENT_VERSION && (
            <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
              The agent running on your PC is an older version. Download{" "}
              <span className="text-foreground">bridge_agent.py</span> again above, press Ctrl+C in the old
              window, then start the new one.
            </div>
          )}

          <button
            type="button"
            onClick={() => create.mutate()}
            disabled={create.isPending}
            className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:opacity-50"
          >
            <RefreshCw className="h-3 w-3" />
            Generate a new token
          </button>
        </>
      )}
    </section>
  );
}
