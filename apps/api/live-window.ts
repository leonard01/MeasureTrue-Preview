import type { Tester } from "../../packages/execution/index.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import {
  newLiveRun,
  planLive,
  runLive,
} from "../../packages/oracle/live-window.ts";
import { liveComparison } from "../../packages/reporting/live-window.ts";
import type { liveWindowStore } from "../../packages/persistence/live-window.ts";
import type { activityTracker } from "./activity.ts";

export function windowService(
  store: Awaited<ReturnType<typeof liveWindowStore>>,
  activity: ReturnType<typeof activityTracker>,
  tester?: Tester,
) {
  let active: Promise<void> | undefined;
  let failed = false;
  const plan = planLive(true);
  const label = (j: (typeof plan)[number]) =>
    [j.profile, j.stage, j.pass].filter(Boolean).join(" · ");
  async function report(archive = false) {
    const run = await store.latest(archive);
    return {
      enabled:
        !!tester?.extract && !!tester?.revision && tester.tools === "none",
      active: !archive && !!active,
      failed: !archive && failed,
      planned: archive ? planLive().length : plan.length,
      run,
      comparison: run ? liveComparison(run) : null,
    };
  }
  async function start() {
    if (active) throw new Invalid("A live comparison is already running.");
    if (!tester?.extract || !tester.revision || tester.tools !== "none")
      throw new Invalid("Connect a managed reviewer.");
    const run = newLiveRun(tester.revision, true);
    failed = false;
    activity.clear("oracle");
    for (const j of plan) activity.add("oracle", j.test, label(j));
    active = runLive(run, tester.extract, store.save, (_, j) =>
      activity.start("oracle", j.test, label(j)),
    )
      .then(() => {})
      .catch(() => {
        failed = true;
      })
      .finally(() => {
        activity.finish("oracle");
        active = undefined;
      });
    return { id: run.id };
  }
  return { report, start, wait: () => active };
}
export type LiveReport = Awaited<
  ReturnType<ReturnType<typeof windowService>["report"]>
>;
