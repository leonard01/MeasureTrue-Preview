import { openStore } from "../../packages/persistence/index.ts";
import { samples } from "../../packages/oracle/pack.ts";
import { recheck } from "./recheck.ts";
import { connect } from "./provider.ts";
import { executionService } from "./execution.ts";

const [, , id, mode] = process.argv;
const sample = samples.find((s) => s.id === id);
if (!sample || mode !== "--live" || !process.env.MT_DB)
  throw Error("Specify MT_DB, an approved pilot test and --live.");
const connection = await connect();
if (!connection) throw Error("Connect the managed reviewer first.");
const store = await openStore(process.env.MT_DB);
try {
  const review = await recheck(store, sample, connection.reviewer);
  console.log(
    "Review",
    review.id,
    review.matched,
    review.calls.map((c) => [c.pass, c.phase, c.usage?.total, c.failure]),
  );
  if (!review.matched) {
    for (const c of review.calls) {
      for (const [key, row] of Object.entries(c.rows ?? {})) {
        console.log(c.pass, key, row.answers, row.reason, row.assumptions);
      }
    }
    throw Error("Review incomplete or disputed. TP1 withheld.");
  }
  const service = executionService(store, connection.tester);
  const run = await service.start(
    { targets: [review.pin], profiles: ["TP1"], mode: "live" },
    review.id,
  );
  await service.wait();
  const r = await service.get(run);
  console.log(
    "Run",
    run,
    r.status,
    r.results.map(({ correct, assessed, calls, tokens }) => ({
      correct,
      assessed,
      calls,
      tokens,
    })),
  );
} finally {
  store.close();
}
