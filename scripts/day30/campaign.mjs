import assert from "node:assert/strict";
import { writeFileSync, mkdirSync, appendFileSync, renameSync } from "node:fs";
import { plan, rounds, simulate } from "./plan.mjs";
import { executeMatrix } from "./engine.mjs";
import { score, aggregate, markdown } from "./scores.mjs";

const mode = process.argv[2];
assert.ok(["check", "live"].includes(mode));
const sim = score(await simulate());
const runs = [];
const output = "local-runs/day30";
function save(name, text) {
  const path = output + "/" + name;
  writeFileSync(path + ".tmp", text);
  renameSync(path + ".tmp", path);
}
function report() {
  const summary = aggregate(sim, runs);
  const md = markdown(summary, runs);
  if (mode === "live") {
    mkdirSync(output, { recursive: true });
    save(
      "results.json",
      JSON.stringify({ simulation: sim, runs, summary }, null, 2) + "\n",
    );
    save("report.md", md);
  }
  return md;
}

async function campaign(tester) {
  for (let i = 0; i < rounds; i++) {
    const batch = plan(tester);
    const checkpoint = async (current) => {
      runs[i] = score(current);
      if (!current.pending.length || current.events.length % 6 === 0) report();
    };
    await executeMatrix(batch, { tester, stop: () => false, save: checkpoint });
    const r = runs[i];
    console.log(
      "Round %d of %d · %d reviews · %d calls",
      i + 1,
      rounds,
      r.reviews,
      r.calls,
    );
    if (r.status !== "complete")
      throw Error("Interrupted comparison. See recorded progress.");
  }
  if (runs.some((r) => r.reviews !== 36))
    throw Error("Missing reviews. Inspect the individual rounds.");
}
if (mode === "check") {
  await campaign();
  assert.equal(new Set(runs.map((r) => r.id)).size, rounds);
  assert.ok(
    runs.every(
      (r) =>
        r.reviews === 36 &&
        r.pairs.every(
          (p) =>
            p.processed === 6 && p.coverage === 10 && p.replies[5].excluded,
        ),
    ),
  );
  assert.deepEqual(
    aggregate(sim, runs).map((p) => p.matches),
    [15, 20, 20, 25, 25, 20],
  );
  const changed = structuredClone(sim);
  changed.pairs[0].replies[0].checks[0].review = "FAIL";
  const p = aggregate(sim, [sim, changed])[0];
  assert.equal(p.regressions, 1);
  assert.equal(p.variation.length, 1);
  const stopped = plan();
  await executeMatrix(stopped, { stop: () => true, save: async () => {} });
  assert.ok(score(stopped).pairs.every((p) => !p.qualified && !p.processed));
  assert.ok(
    !/["](raw|reason|message|evidence|note|model|reply)["]:/.test(
      JSON.stringify(runs),
    ),
  );
  console.log(
    "Offline checks passed, including changed grades and interruption.",
  );
} else {
  assert.equal(process.env.GITHUB_REPOSITORY, "leonard01/MeasureTrue-Preview");
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  try {
    const { liveAdapter } = await import("./client.mjs");
    const tester = liveAdapter();
    delete process.env.MT_TESTER_KEY;
    await campaign(tester);
  } catch {
    console.error(
      "Live run stopped. Check the protected configuration and partial counts before attempting another run.",
    );
    process.exitCode = 1;
  } finally {
    const summary = report();
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }
}
