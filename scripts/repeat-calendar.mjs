// Exploratory follow-up. Keep all repeated TP1 calls outside the four-arm results.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { connect } from "../apps/api/provider.ts";
import { revision } from "../packages/veracity/independence.ts";
import { instructions } from "../packages/execution/index.ts";
import { sourceEvidence } from "../packages/oracle/evidence.ts";
import { sources } from "../packages/veracity/index.ts";
if (!process.argv.includes("--live"))
  throw Error("Use --live for two fresh TP1 assessments per T08 reply");
const dir = ".measuretrue/" + revision + "-isolated/";
const { tester } = await connect();
const read = (k) => JSON.parse(readFileSync(dir + k + ".json", "utf8"));
const frozen = read("T08-frozen");
const facts = sourceEvidence(sources[0], true);
if (!existsSync(dir + "T09D-Repair.json"))
  throw Error("Finish the original comparison first");
for (const pair of ["CA", "DB", "BD", "AC"].entries()) {
  const [i, letters] = pair;
  await Promise.all(
    Array.from(letters, async (k) => {
      const base = "T08" + k;
      const path = dir + base + "-repeat-" + (i < 2 ? 2 : 3) + ".json";
      if (existsSync(path)) return;
      const { input } = read(base + "-TP1-1");
      const { instructions: prompt, criteria, reply, ...source } = input;
      if (
        prompt !== instructions ||
        !isDeepStrictEqual(source, facts) ||
        !isDeepStrictEqual(reply, frozen.subjects[k]) ||
        criteria.length !== 3
      )
        throw Error("Source changed");
      const start = Date.now();
      const r = await tester.assess(input);
      writeFileSync(
        path,
        JSON.stringify({ input, elapsedMs: Date.now() - start, ...r }, null, 2),
        { flag: "wx" },
      );
      console.log(base, i, r.usage?.total, r.failure ?? "returned");
      if (r.unknownOutcome) throw Error("Check shared ledger");
    }),
  );
}
