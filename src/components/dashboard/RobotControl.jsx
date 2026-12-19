import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Play, Square } from "lucide-react";
import { runCycleNow, saveConfig } from "@/lib/server-fns";
import { cn } from "@/lib/utils";

export default function RobotControl({ running, mode }) {
  const queryClient = useQueryClient();
  const saveFn = useServerFn(saveConfig);
  const runFn = useServerFn(runCycleNow);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["desk-state"] });
    queryClient.invalidateQueries({ queryKey: ["trades"] });
  };

  const start = useMutation({
    mutationFn: async () => {
      await saveFn({ data: { armed: true, kill_switch: false } });
      return runFn();
    },
    onSuccess: (result) => {
      invalidate();
      const opened = Number(result?.opened) || 0;
      toast.success(
        opened > 0
          ? `Robot started in ${mode || "paper"} mode: ${opened} trade${opened === 1 ? "" : "s"} opened. It keeps trading until you press Stop robot.`
          : `Robot started in ${mode || "paper"} mode. It checks the market every second and trades on its own until you press Stop robot.`,
      );
    },
    onError: (error) => {
      invalidate();
      toast.error(error.message || "Could not start the robot.");
    },
  });

  const stop = useMutation({
    mutationFn: () => saveFn({ data: { armed: false } }),
    onSuccess: () => {
      invalidate();
      toast.success("Robot stopped. No new trades will be opened.");
    },
    onError: (error) => toast.error(error.message || "Could not stop the robot."),
  });

  const busy = start.isPending || stop.isPending;

  return (
    <button
      type="button"
      onClick={() => (running ? stop.mutate() : start.mutate())}
      disabled={busy}
      className={cn(
        "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[12.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50",
        running ? "bg-rose-500 text-white" : "bg-primary text-primary-foreground",
      )}
    >
      {running ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      {busy ? (running ? "Stopping…" : "Starting…") : running ? "Stop robot" : "Start robot"}
    </button>
  );
}
