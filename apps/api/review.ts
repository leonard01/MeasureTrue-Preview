import { openStore } from "../../packages/persistence/index.ts";
import { auditor } from "./audit.ts";
import { reviewProvider } from "./provider.ts";
import { needsReview } from "../../packages/contracts/blind.ts";
import { batches } from "../../packages/oracle/pack.ts";
const store = await openStore(process.env.MT_DB ?? ".measuretrue/reviews.db");
try {
  const audit = auditor(
    store,
    await reviewProvider(),
    process.argv.includes("--extended") ? batches.extended : batches.starter,
  );
  const before = await audit.report();
  if (process.argv.includes("--run")) {
    await audit.start(before.key);
    await audit.wait();
  }
  const report = await audit.report();
  console.log(
    JSON.stringify({
      ready: report.ready,
      enabled: report.enabled,
      status: report.run?.status,
      pins: report.run?.pins,
      calls: report.run?.calls.map(
        ({ test, phase, elapsedMs, usage, failure }) => ({
          test,
          phase,
          elapsedMs,
          usage,
          failure,
        }),
      ),
      count: report.comparisons.length,
      differences: report.comparisons.filter(needsReview),
    }),
  );
  if (report.run?.status === "incomplete") process.exitCode = 1;
} finally {
  store.close();
}
