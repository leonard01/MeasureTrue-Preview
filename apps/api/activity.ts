// Per-workbench progress. Timings include time awaiting a managed provider slot.
// Only operation labels and counters cross this boundary, never prompts or answers.
export type Area =
  | "inventory"
  | "oracle"
  | "paired"
  | "starter"
  | "extended"
  | "runs"
  | "connection"
  | "matrix";
export type Task = {
  area: Area;
  test: string;
  name: string;
  state: "queued" | "running" | "complete" | "failed" | "stopped";
  started?: number;
  elapsed?: number;
};
export function activityTracker() {
  const tasks = new Map<string, Task>();
  let version = 0;
  const key = (a: Area, test: string, name: string) =>
    [a, test, name].join("/");
  function add(area: Area, test: string, name: string, done = false) {
    tasks.set(key(area, test, name), {
      area,
      test,
      name,
      state: done ? "complete" : "queued",
    });
    version++;
  }
  function start(area: Area, test: string, name: string) {
    const t = tasks.get(key(area, test, name))!;
    t.started = Date.now();
    t.state = "running";
    version++;
    return (success: boolean) => {
      t.state = success ? "complete" : "failed";
      t.elapsed = Date.now() - t.started!;
      version++;
    };
  }
  function clear(area: Area, test?: string) {
    for (const [id, t] of tasks)
      if (t.area === area && (!test || test === t.test)) tasks.delete(id);
    version++;
  }
  function finish(area: Area, test?: string) {
    for (const t of tasks.values())
      if (
        t.area === area &&
        (!test || test === t.test) &&
        ["queued", "running"].includes(t.state)
      )
        t.state = "stopped";
    version++;
  }
  function snapshot() {
    return {
      version,
      now: Date.now(),
      tasks: Array.from(tasks.values(), (t) => ({ ...t })),
    };
  }
  return { add, start, clear, finish, snapshot };
}
export type Activity = ReturnType<
  ReturnType<typeof activityTracker>["snapshot"]
>;
