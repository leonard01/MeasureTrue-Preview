import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { digest } from "../packages/core/digest.ts";
import { connect } from "../apps/api/provider.ts";
import {
  trial as controlTrial,
  auditTrial,
  auditJobs,
  testPlan,
  reviews,
  pairedPlan,
} from "../packages/veracity/rp1c-controls.ts";
import { repeatTrial, repeatJobs } from "../packages/veracity/rp1c-repeat.ts";
const repeat = process.argv.includes("--repeat");
const audit = process.argv.includes("--audit");
const trial = audit ? auditTrial : repeat ? repeatTrial : controlTrial;
if (!process.argv.includes("--live"))
  throw Error("Specify --live to run the fresh controls");
const dir = ".measuretrue/" + trial + "/";
mkdirSync(dir, { recursive: true });
function save(file, record) {
  const path = dir + file + ".json";
  const value = JSON.stringify(record, null, 2) + "\n";
  if (existsSync(path)) assert.equal(readFileSync(path, "utf8"), value);
  else writeFileSync(path, value, { flag: "wx" });
}
const read = (k) => JSON.parse(readFileSync(dir + k + ".json", "utf8"));
const reference = digest(
  JSON.parse(readFileSync("packages/veracity/rp1c-key.json", "utf8")),
);
const initial = audit ? auditJobs() : repeat ? repeatJobs() : testPlan();
save("manifest", { trial, reference, initial });
const { tester } = await connect();
const results = [],
  spans = [],
  models = new Set(),
  attempts = new Set();
const answer = (k) => results.find((r) => r.key === k).answer;
let stop = false;
async function run(name, jobs) {
  save(name, jobs);
  const queue = jobs.slice();
  async function worker() {
    while (queue.length && !stop) {
      const j = queue.shift();
      if (!existsSync(dir + j.key + ".json")) {
        const start = Date.now();
        const raw = await tester.assess(structuredClone(j.payload));
        save(j.key, {
          start,
          elapsedMs: Date.now() - start,
          hash: j.hash,
          raw,
        });
      }
      const { raw, start, elapsedMs, hash } = read(j.key);
      assert.equal(hash, digest(j.payload));
      if (raw.unknownOutcome) {
        stop = true;
        throw Error("Check unknown outcome in shared ledger");
      }
      assert.ok(raw.attempt && !attempts.has(raw.attempt));
      attempts.add(raw.attempt);
      models.add(raw.model);
      const value = raw.failure ? null : raw.answer;
      const metric = {
        elapsedMs,
        queueMs: raw.queueMs,
        tokens: raw.usage?.total ?? null,
        failed: !!raw.failure,
      };
      spans.push([start, start + elapsedMs]);
      const record = {
        key: j.key,
        hash,
        source: j.source,
        answer: value,
        metric,
      };
      results.push({ ...record, seal: digest(record) });
      console.log(j.key, elapsedMs, metric.tokens, raw.failure ?? "returned");
    }
  }
  await Promise.all([worker(), worker()]);
}
if (audit) await run("audit", initial);
else if (repeat) await run("repeats", initial);
else {
  await run("testers", initial);
  await run("reviewers", reviews(answer));
  await run("adjudicators", pairedPlan(answer));
}
assert.equal(models.size, 1);
save("results", {
  trial,
  reference,
  results,
  wallMs:
    Math.max(...spans.map((x) => x[1])) - Math.min(...spans.map((x) => x[0])),
});
