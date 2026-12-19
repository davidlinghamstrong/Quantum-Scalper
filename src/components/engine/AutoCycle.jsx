import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getDeskState, runCycleNow } from "@/lib/server-fns";

// Runs one engine cycle every second on any page while the robot is armed.
export default function AutoCycle() {
  const queryClient = useQueryClient();
  const fetchState = useServerFn(getDeskState);
  const runEngine = useServerFn(runCycleNow);

  const { data } = useQuery({
    queryKey: ["desk-state"],
    queryFn: () => fetchState(),
    refetchInterval: 30000,
  });

  const running = Boolean(data?.config?.armed) && !data?.config?.kill_switch;
  const runRef = useRef(runEngine);
  runRef.current = runEngine;
  const busyRef = useRef(false);

  useEffect(() => {
    if (!running) return undefined;
    const tick = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await runRef.current();
        queryClient.invalidateQueries({ queryKey: ["desk-state"] });
        queryClient.invalidateQueries({ queryKey: ["trades"] });
      } catch {
        // the next tick retries
      } finally {
        busyRef.current = false;
      }
    };
    const id = setInterval(tick, 500);
    // A cycle can sit on a slow bridge round-trip. Keep the views fresh while
    // it runs so a position closed on MT5 shows as closed right away.
    const refresh = setInterval(() => {
      queryClient.invalidateQueries({ queryKey: ["desk-state"] });
      queryClient.invalidateQueries({ queryKey: ["trades"] });
    }, 1500);
    return () => {
      clearInterval(id);
      clearInterval(refresh);
    };
  }, [running, queryClient]);

  return null;
}
