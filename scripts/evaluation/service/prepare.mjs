// Runs before any driver credentials are provisioned. Only inspect artifacts
// from this run. Claims and final checkpoints are immutable across attempts.
import assert from "node:assert/strict";
import fs from "node:fs";
import { eligible, limit } from "./watchdog.mjs";
const e = process.env;
const base =
  "https://api.github.com/repos/leonard01/MeasureTrue-Preview/actions/runs/" +
  e.GITHUB_RUN_ID;
async function read(path) {
  const r = await fetch(base + path, {
    headers: { Authorization: "Bearer " + e.GH_TOKEN },
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  assert(r.ok);
  return r.json();
}
const run = await read("");
assert(eligible(run, e.GITHUB_SHA, Date.now()));
assert.equal(run.run_attempt, Number(e.GITHUB_RUN_ATTEMPT));
assert(run.run_attempt <= limit);
assert.equal(
  run.display_title,
  e.DRILL === "true" ? "Service v2 recovery drill" : "Service v2 live",
);
const { artifacts } = await read("/artifacts?per_page=100");
const has = (n) => artifacts.some((a) => a.name === n && !a.expired);
const part = Number(e.PART);
assert(Number.isInteger(part) && part >= 1 && part <= 14);
assert(!has("blocked-" + part), "Checkpoint requires inspection");
const reuse = has("service-" + part);
assert(
  !has("claim-" + part) || reuse,
  "Previous runner lost after claiming work. Delivery uncertain.",
);
assert(!has("service-" + (part + 1)), "Later checkpoint already exists");
assert(part === 1 || has("service-" + (part - 1)));
fs.appendFileSync(e.GITHUB_OUTPUT, "reuse=" + reuse + "\n");
fs.appendFileSync(
  e.GITHUB_ENV,
  "DEADLINE=" + (Math.floor(Date.parse(run.created_at) / 1000) + 43200) + "\n",
);
fs.writeFileSync(
  "claim.txt",
  JSON.stringify({ id: e.GITHUB_RUN_ID, part, attempt: run.run_attempt }),
);
