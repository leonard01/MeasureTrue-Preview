import { openStore } from "../../packages/persistence/index.ts";
import { batches } from "../../packages/oracle/pack.ts";
import { reviewProvider } from "./provider.ts";
import { pairedRunner } from "./paired-run.ts";
const store = await openStore(process.env.MT_DB ?? ".measuretrue/reviews.db");
const { samples } = batches.extended;
try {
  if (process.argv.includes("--run") || process.argv.includes("--resume")) {
    const run = pairedRunner(store, await reviewProvider());
    await run.start(
      samples.map((s) => s.id),
      process.argv.includes("--run"),
    );
    await run.wait();
  }
  for (const sample of samples) {
    const r = (await store.rounds(sample)).at(-1);
    console.log(
      sample.id,
      r?.status,
      r?.calls.map((c) => [
        c.pass,
        c.phase,
        c.usage?.total,
        c.failure ?? "saved",
      ]),
    );
    if (r?.status === "incomplete") process.exitCode = 1;
  }
} finally {
  store.close();
}
