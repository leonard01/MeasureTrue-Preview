// Run once against the eight pinned synthetic replies. No live calls on read.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import { samples } from "../packages/oracle/pack.ts";
import { sourceEvidence, digest } from "../packages/oracle/evidence.ts";
import {
  establish,
  proseInput,
  checkSnapshot,
  checkClaims,
  factsVersion,
} from "../packages/veracity/facts-first.ts";
import { connect } from "../apps/api/provider.ts";
if (!process.argv.includes("--live"))
  throw Error("Specify --live for eight fresh calls using the shared adapter");
const dir = ".measuretrue/" + factsVersion + "-adapter";
const output = dir + "/result.json";
mkdirSync(dir, { recursive: true });
function checkpoint(path, value) {
  if (existsSync(path))
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), value);
  else
    writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
const snapshots = ["T08", "T09"].map((id) =>
  establish(
    id,
    sourceEvidence(
      samples.find((s) => s.id === id),
      true,
    ),
  ),
);
const code = digest(
  [
    "packages/veracity/facts-first.ts",
    "packages/execution/facts-first.ts",
    "packages/veracity/independence.ts",
    "scripts/facts-first.mjs",
  ].map((f) => readFileSync(f, "utf8").replaceAll("\r\n", "\n")),
);
checkpoint(dir + "/plan.json", { code, snapshots });
// Both snapshots are fixed on disk before loading any reply.
const data = JSON.parse(
  readFileSync("packages/veracity/observations.json", "utf8"),
);
const { tester } = await connect();
const pending = data.rows.map(({ id, input, hash }) => {
  assert.equal(digest(input), hash);
  const snapshot = snapshots.find((s) => s.id === id.slice(0, 3));
  checkSnapshot(snapshot, id.slice(0, 3), input.evidence);
  const request = proseInput(input.evidence.reply);
  return { id, hash, snapshot, request, reply: input.evidence.reply };
});
assert.equal(new Set(pending.map((p) => p.id)).size, 8);
const results = new Map();
let stop = false;
async function worker() {
  while (!stop && pending.length) {
    const { id, hash, snapshot, request, reply } = pending.shift();
    const path = dir + "/" + id + ".json";
    if (!existsSync(path)) {
      const start = Date.now();
      const response = await tester.assess(request);
      checkpoint(path, {
        request,
        hash,
        snapshot: snapshot.hash,
        elapsedMs: Date.now() - start,
        response,
      });
    }
    const prior = JSON.parse(readFileSync(path, "utf8"));
    assert.ok(
      isDeepStrictEqual(prior.request, request) &&
        prior.hash === hash &&
        prior.snapshot === snapshot.hash,
    );
    const { response, elapsedMs } = prior;
    if (response.unknownOutcome) {
      stop = true;
      throw Error("Resolve the shared provider outcome before continuing");
    }
    const answer = response.answer ?? null;
    const metric = {
      elapsedMs,
      queueMs: response.queueMs,
      tokens: response.usage?.total ?? null,
      failed: !!response.failure,
    };
    results.set(id, {
      id,
      hash,
      snapshot: snapshot.hash,
      request: digest(request),
      answer,
      metric,
    });
    console.log(id, checkClaims(snapshot, reply, answer), metric);
  }
}
await Promise.all([worker(), worker()]);
const rows = data.rows.map(({ id }) => results.get(id));
assert.ok(rows.every(Boolean));
checkpoint(output, {
  version: factsVersion,
  code,
  snapshots,
  rows,
});
