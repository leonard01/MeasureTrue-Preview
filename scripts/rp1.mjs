// Opt-in live run. RP1d reviews each check before any comparison with a tester.
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { connect } from "../apps/api/provider.ts";
import * as full from "../packages/execution/rp1d.ts";
import * as review from "../packages/execution/rp1.ts";
import * as facts from "../packages/execution/rp1c.ts";
import * as blind from "../packages/execution/rp1b.ts";
import { reviewJobs } from "../packages/veracity/rp1-pilot.ts";
import { digest } from "../packages/core/digest.ts";
if (!process.argv.includes("--live"))
  throw Error("Use --live to run RP1 against the pinned comparison");
const adjudication = process.argv.includes("--adjudicate");
const computed = process.argv.includes("--facts");
if (computed && !adjudication) throw Error("--facts requires --adjudicate");
const all = process.argv.includes("--full-review");
if (all && adjudication) throw Error("Use --full-review alone for RP1d");
const [rpVersion, resolve, requestKey] = all
  ? [full.version, full.adjudicate, full.requestKey]
  : computed
    ? [facts.version, facts.adjudicate, facts.factKey]
    : adjudication
      ? [blind.version, blind.adjudicate, blind.blindKey]
      : [review.rpVersion, review.resolve, review.requestKey];
const { tester } = await connect();
const dir = ".measuretrue/" + rpVersion + "/";
mkdirSync(dir, { recursive: true });
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
function save(path, data) {
  if (existsSync(path))
    assert.deepEqual(read(path), JSON.parse(JSON.stringify(data)));
  else
    writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
}
const jobs = all
  ? (await import("../packages/veracity/rp1d-pilot.ts")).fullReviewJobs()
  : computed
    ? (await import("../packages/veracity/rp1c-pilot.ts")).factJobs()
    : adjudication
      ? (await import("../packages/veracity/rp1b-pilot.ts")).adjudicationJobs()
      : reviewJobs();
const protocol = all
  ? digest(jobs.map((j) => [j.key, j.source, j.hash]))
  : digest(
      readFileSync(
        computed
          ? "packages/execution/rp1c.ts"
          : adjudication
            ? "packages/execution/rp1b.ts"
            : "packages/execution/rp1.ts",
        "utf8",
      ).replaceAll("\r\n", "\n"),
    );
const plan = { version: rpVersion, protocol, jobs };
save(dir + "plan.json", plan);
const queue = jobs.slice();
const models = new Set(),
  attempts = new Set();
let stop = false;
async function worker() {
  while (!stop && queue.length) {
    const job = queue.shift();
    const file = dir + job.key + ".json";
    if (!existsSync(file)) {
      const start = Date.now();
      const response = await tester.assess(structuredClone(job.payload));
      save(file, {
        start,
        elapsedMs: Date.now() - start,
        hash: job.hash,
        response,
      });
    }
    const row = read(file);
    assert.equal(row.hash, requestKey(job.payload));
    const r = row.response;
    if (r.unknownOutcome) {
      stop = true;
      throw Error("Resolve unknown outcome with the shared ledger");
    }
    models.add(r.model);
    assert.ok(!attempts.has(r.attempt));
    attempts.add(r.attempt);
    const findings = resolve(job.payload, r.failure ? null : r.answer);
    save(dir + job.key + "-pair.json", {
      key: job.key,
      hash: job.hash,
      findings,
    });
    console.log(
      job.key,
      r.usage?.total,
      row.elapsedMs,
      r.failure ??
        Object.values(findings)
          .map((v) => v.action)
          .join("/"),
    );
  }
}
await Promise.all([worker(), worker()]);
assert.equal(models.size, 1);
const timings = [];
const results = jobs.map((job) => {
  const { response: r, elapsedMs, start, hash } = read(dir + job.key + ".json");
  timings.push([start, start + elapsedMs]);
  const pair = read(dir + job.key + "-pair.json");
  return {
    key: job.key,
    hash,
    source: job.source,
    answer: r.answer ?? null,
    pair: digest(pair.findings),
    metric: {
      elapsedMs,
      queueMs: r.queueMs,
      tokens: r.usage?.total ?? null,
      failed: !!r.failure,
    },
  };
});
const wallMs =
  Math.max(...timings.map((t) => t[1])) - Math.min(...timings.map((t) => t[0]));
save(dir + "results.json", { version: rpVersion, protocol, wallMs, results });
