import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity as Pulse,
  LoaderCircle,
  Clock3,
  CircleCheck,
  AlertCircle,
  PauseCircle,
  ChevronDown,
} from "lucide-react";
import type { Activity, Task } from "../api/activity.ts";

export const activeTask = (t: Task) =>
  t.state === "queued" || t.state === "running";
const failedTask = (t: Task) => t.state === "failed" || t.state === "stopped";
export function useActivity() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["activity"],
    queryFn: async () => {
      const r = await fetch("/api/activity");
      if (!r.ok) throw Error("Activity unavailable");
      return (await r.json()) as Activity;
    },
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.data?.tasks.some(activeTask) ? 1200 : 5000,
  });
  const version = query.data?.version;
  const previous = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (version === undefined) return;
    if (previous.current !== undefined && version !== previous.current) {
      for (const key of ["paired", "blind", "runs", "report", "suite"])
        client.invalidateQueries({ queryKey: [key] });
    }
    previous.current = version;
  }, [version, client]);
  return query;
}

export function Meter({
  done,
  total,
  label,
}: {
  done: number;
  total: number;
  label: string;
}) {
  return (
    <div className="mtMeter">
      <div>
        <b>{label}</b>
        <span>
          {done} of {total} · {total ? Math.round((done / total) * 100) : 0}%
        </span>
      </div>
      <progress aria-label={label} max={total || 1} value={done} />
    </div>
  );
}
const icons = {
  running: LoaderCircle,
  queued: Clock3,
  done: CircleCheck,
  attention: AlertCircle,
  failed: AlertCircle,
  held: PauseCircle,
  ready: CircleCheck,
};
export function StatusPill({
  tone,
  children,
}: {
  tone: keyof typeof icons;
  children: React.ReactNode;
}) {
  const Icon = icons[tone];
  return (
    <span className={"mtStatus " + tone}>
      <Icon aria-hidden="true" />
      {children}
    </span>
  );
}
function Timer({ started }: { started: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
  return (
    <span>
      {Math.floor(seconds / 60)}m {String(seconds % 60).padStart(2, "0")}s
    </span>
  );
}
export function Tasks({
  tasks,
  showId = false,
}: {
  tasks: Task[];
  showId?: boolean;
}) {
  return (
    <ul className="mtTasks">
      {tasks.map((t) => (
        <li key={t.area + t.test + t.name}>
          <span>
            {showId ? t.test + " · " : ""}
            {t.name}
          </span>
          <StatusPill
            tone={
              failedTask(t)
                ? "failed"
                : t.state === "complete"
                  ? "done"
                  : t.state === "running"
                    ? "running"
                    : "queued"
            }
          >
            {
              {
                complete: "Complete",
                queued: "Queued",
                running: "Running",
                failed: "Failed",
                stopped: "Stopped",
              }[t.state]
            }
            {t.state === "running" && t.started && (
              <Timer started={t.started} />
            )}
          </StatusPill>
        </li>
      ))}
    </ul>
  );
}
export function ActivityMenu({
  data,
  error,
}: {
  data?: Activity;
  error: boolean;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const click = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node))
        box.current.open = false;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && box.current?.open) {
        box.current.open = false;
        box.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", click);
      document.removeEventListener("keydown", key);
    };
  }, []);
  const tasks = data?.tasks ?? [],
    busy = tasks.filter(activeTask),
    failed = tasks.filter(failedTask),
    running = busy.filter((t) => t.state === "running").length,
    queued = busy.length - running;
  const status = error
    ? "Unavailable"
    : !data
      ? "Checking"
      : busy.length
        ? [running && running + " running", queued && queued + " queued"]
            .filter(Boolean)
            .join(" · ")
        : failed.length
          ? "Needs attention"
          : "Idle";
  return (
    <details className="mtActivity" ref={box}>
      <summary>
        {busy.length && !error ? (
          <LoaderCircle className="mtSpin" />
        ) : (
          <Pulse />
        )}
        <span>Activity</span>
        <b aria-live="polite">{status}</b>
        <ChevronDown />
      </summary>
      <div className="mtPopover">
        <h2>Workbench activity</h2>
        {error ? (
          <p role="alert">
            Unable to confirm activity. Retrying automatically.
          </p>
        ) : !data ? (
          <p>Checking activity…</p>
        ) : (
          <>
            {!busy.length && <p>No calls are currently running or queued.</p>}
            {(
              [
                "matrix",
                "inventory",
                "oracle",
                "connection",
                "paired",
                "starter",
                "extended",
                "runs",
              ] as const
            ).map((area) => {
              const group = tasks.filter((t) => t.area === area);
              const active = group.some(activeTask);
              if (!active && !group.some(failedTask)) return null;
              return (
                <section key={area}>
                  <Meter
                    label={
                      {
                        inventory: "Oracle · Inventory reverification",
                        oracle: "Oracle · Live profile comparison",
                        paired: "Oracle · Two blind passes",
                        connection: "AUT connection",
                        matrix: "Network comparison",
                        starter: "Starter audit",
                        extended: "Extended audit",
                        runs: "Test runs · TP1",
                      }[area]
                    }
                    done={group.filter((t) => t.state === "complete").length}
                    total={group.length}
                  />
                  <Tasks
                    showId
                    tasks={group
                      .filter((t) => t.state !== "complete")
                      .sort(
                        (a, b) =>
                          Number(b.state === "running") -
                          Number(a.state === "running"),
                      )}
                  />
                </section>
              );
            })}
            {failed.length > 0 && (
              <p>Inspect failed or stopped work before retrying.</p>
            )}
            <p className="muted">
              Live calls from this workbench. Elapsed time includes provider
              wait. Queued steps include calls waiting for an earlier step.
            </p>
          </>
        )}
      </div>
    </details>
  );
}
