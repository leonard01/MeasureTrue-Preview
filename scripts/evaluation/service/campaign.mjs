import fs from "node:fs";
import assert from "node:assert/strict";
import { brotliDecompressSync } from "node:zlib";

import { seal, open } from "../inventory/campaign.mjs";
import { digest } from "./digest.mjs";
import { serviceWorker } from "./service-worker.mjs";
import { fieldFacts } from "./field-facts.mjs";
import { verifyReason, reasoningVersion } from "./field-reasoning.mjs";

export const scope =
  "f1a1b434472da08ece77875f7ec094331f1720c2614018b47245637099378eba";
export function unpack(encoded) {
  const { secret, payload } = JSON.parse(
    brotliDecompressSync(Buffer.from(encoded, "base64")),
  );
  const key = Buffer.from(secret, "base64");
  assert.equal(key.length, 32);
  assert.equal(digest(payload), scope);
  assert.equal(payload.groups.length, 16);
  assert.equal(payload.views.length, 80);
  assert.equal(payload.groups.flatMap((g) => g.tasks).length, 548);
  return { payload, key };
}
export function materialise(p, g) {
  const histories = g.refs.map((i) => p.views[i]);
  const views = histories.map((h) => h.view);
  const tasks = g.tasks.map(([history, tp]) => ({
    history,
    tp,
    hash: digest([histories[history].seal, tp, g.round, views[history]]),
  }));
  return {
    method: g.method,
    version: g.version,
    assignments: g.assignments,
    views,
    tasks,
  };
}
export const initial = (run, deadline) => ({
  run,
  scope,
  deadline,
  part: 0,
  runs: [],
  timeouts: [],
  retired: 0,
  audit: [],
  reasoningVersion,
});
function audit(s, p) {
  s.audit = [];
  const facts = new Map();
  for (const [index, run] of s.runs.entries()) {
    const g = p.groups[index];
    if (!g.field) continue;
    for (const [i, cell] of run.cells.entries()) {
      if (!cell.final) continue;
      const [history, tp] = g.tasks[i],
        ref = g.refs[history],
        view = p.views[ref].view;
      if (!facts.has(ref)) facts.set(ref, fieldFacts(view));
      for (const { id } of view.duties) {
        const finding = cell.final.find((f) => f.duty === id);
        s.audit.push({
          index,
          i,
          tp,
          duty: id,
          ...verifyReason(facts.get(ref), finding),
        });
      }
    }
  }
}
export function summary(s) {
  const cells = s.runs.flatMap((r) => r.cells),
    calls = cells.flatMap((c) => c.calls);
  const totals = {};
  for (const a of s.audit) totals[a.status] = (totals[a.status] ?? 0) + 1;
  return {
    scope,
    part: s.part,
    groups: s.runs.filter((r) => r.finished).length,
    paths: cells.filter((c) => c.final).length,
    planned: 548,
    quarantined: cells.filter((c) => c.quarantined).length,
    remainingSlots: 2 - s.retired,
    attempts: calls.length + s.timeouts.filter((a) => a.replaced).length,
    timeouts: s.timeouts.length,
    unconfirmed: calls.filter((c) => c.unknown || !c.end).length,
    errors: calls.filter((c) => c.error).length,
    tokens: calls.reduce((n, c) => n + (c.usage?.total ?? 0), 0),
    explanationChecks: s.audit.length,
    explanations: totals,
    finished: !!s.finished,
    stopped: !!s.stopped,
  };
}
export async function wave(p, s, client, save, stop, mode = "live") {
  const model = client.revision;
  if (mode === "live") assert.equal(digest(model), p.model);
  assert.equal(s.reasoningVersion, reasoningVersion);
  assert.equal(s.scope, scope);
  assert(!s.stopped && s.retired >= 0 && s.retired < 2);
  assert.equal(
    s.retired,
    s.runs.flatMap((r) => r.cells).filter((c) => c.quarantined).length,
  );
  let failures = 0;
  const send = async (input) => {
    const res = await client.assess(input);
    if (res.model !== model || (!res.unknownOutcome && res.dispatched !== 1))
      s.stopped = true;
    failures = res.failure || !res.usage ? failures + 1 : 0;
    if (failures >= 5) s.stopped = true;
    return res;
  };
  try {
    for (const [index, g] of p.groups.entries()) {
      if (stop() || s.stopped) break;
      const payload = materialise(p, g);
      const previous = s.runs[index];
      if (previous?.finished) {
        assert.equal(previous.scope, digest([payload, mode, model]));
        assert(previous.cells.every((c) => c.final || c.quarantined));
        continue;
      }
      const run = await serviceWorker(payload, {
        mode,
        model,
        previous,
        slots: 2 - s.retired,
        isolate: (c) => {
          if (c.timedOut)
            s.timeouts.push({
              hash: c.hash,
              attempt: c.attempt,
              at: c.end,
              replaced: false,
            });
          if (++s.retired >= 2) s.stopped = true;
        },
        drain: true,
        send,
        stop: () => s.stopped || stop(),
        save: (r) => {
          s.runs[index] = r;
          save();
        },
      });
      if (!run.finished) break;
    }
    s.finished =
      s.runs.length === p.groups.length && s.runs.every((r) => r.finished);
  } catch (e) {
    s.stopped = true;
    throw e;
  } finally {
    audit(s, p);
    save();
  }
}
// A job can be retried by GitHub after its upload succeeded. Authenticate and
// forward that checkpoint without calling the provider a second time.
export function validateCheckpoint(s, env, part) {
  assert.equal(s.part, part);
  assert.equal(s.deadline, Number(env.DEADLINE) * 1000);
  assert.equal(s.run, env.GITHUB_RUN_ID);
  assert.equal(s.scope, scope);
  assert.equal(s.reasoningVersion, reasoningVersion);
  assert.equal(!!s.drill, env.DRILL === "true");
  assert(!s.stopped);
  assert.equal(
    s.retired,
    s.runs.flatMap((r) => r.cells).filter((c) => c.quarantined).length,
  );
  assert(s.retired < 2);
}
export function repairInterrupted(s, p) {
  assert(!s.stopped);
  for (const r of s.runs)
    for (const cell of r.cells) {
      const c = cell.calls.at(-1);
      if (!c || c.end) continue;
      assert(!r.finished && !cell.final && !cell.quarantined);
      c.end = Date.now();
      c.error = "Unconfirmed outcome";
      c.unknown = true;
      c.interrupted = true;
      c.seal = digest(c);
      cell.quarantined = true;
      if (++s.retired >= 2) s.stopped = true;
    }
  audit(s, p);
}
function output(s) {
  const status = JSON.stringify(summary(s), null, 2);
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    "Campaign checkpoint " + s.part + "\n\n```json\n" + status + "\n```\n",
  );
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    "more=" +
      (!s.drill &&
        !s.stopped &&
        !s.finished &&
        Date.now() < s.deadline - 330000) +
      "\n",
  );
}
const dir = "local-runs/service/";
export function restore(rescue = false) {
  const env = process.env;
  const { key, payload } = unpack(env.SERVICE_INPUT);
  assert.equal(env.SCOPE, scope);
  const src = rescue ? dir : "recovered/";
  const s = open(key, fs.readFileSync(src + "checkpoint.bin"));
  validateCheckpoint(s, env, Number(env.PART));
  if (rescue) {
    repairInterrupted(s, payload);
    fs.writeFileSync(dir + "checkpoint.bin", seal(key, s), { mode: 0o600 });
    fs.writeFileSync(dir + "status.json", JSON.stringify(summary(s)));
    assert(!s.stopped);
  } else {
    assert.deepEqual(
      summary(s),
      JSON.parse(fs.readFileSync(src + "status.json")),
    );
    if (s.drill) assert(s.drillPassed);
    output(s);
    console.log("Authenticated cumulative checkpoint. No repeated dispatch.");
  }
}
export async function live() {
  const env = process.env;
  assert.equal(env.SCOPE, scope);
  const { key, payload } = unpack(env.SERVICE_INPUT);
  delete env.SERVICE_INPUT;
  const part = Number(env.PART),
    deadline = Number(env.DEADLINE) * 1000;
  assert(Number.isSafeInteger(part) && part >= 1 && part <= 14);
  assert(Number.isSafeInteger(deadline) && deadline <= Date.now() + 43260000);
  const drill = env.DRILL === "true";
  const s =
    part === 1
      ? { ...initial(env.GITHUB_RUN_ID, deadline), drill }
      : open(key, fs.readFileSync("prior/checkpoint.bin"));
  validateCheckpoint(s, env, part - 1);
  assert(!s.finished);
  s.part = part;
  fs.mkdirSync(dir, { recursive: true });
  function save() {
    fs.writeFileSync(dir + "pending", seal(key, s), { mode: 0o600 });
    fs.renameSync(dir + "pending", dir + "checkpoint.bin");
  }
  save();
  try {
    if (drill) {
      assert(!env.MT_TESTER_KEY && part === 1);
      let sent = 0;
      const client = {
        revision: "fixture",
        async assess({ text }) {
          if (++sent === 1)
            return {
              attempt: "fault",
              model: "fixture",
              unknownOutcome: true,
              dispatched: 0,
            };
          const { requested } = JSON.parse(text);
          return {
            model: "fixture",
            attempt: "scripted",
            dispatched: 1,
            usage: { input: 0, output: 0, total: 0 },
            answer: Object.fromEntries(
              requested.map((d) => [
                d,
                {
                  grade: "PASS",
                  citations: ["Response"],
                  reason: "Scripted drill.",
                },
              ]),
            ),
          };
        },
      };
      await wave(payload, s, client, save, () => sent >= 9, "fixture");
      assert.equal(s.retired, 1);
      assert(summary(s).paths > 0);
      s.drillPassed = true;
    } else {
      const { liveAdapter } = await import("../../day30/client.mjs");
      const client = liveAdapter({ timeoutMs: 240000 });
      delete env.MT_TESTER_KEY;
      const until = Math.min(
        deadline - 330000,
        Date.now() + (part === 1 ? 3 : 56) * 60000,
      );
      await wave(payload, s, client, save, () => Date.now() >= until);
    }
  } finally {
    save();
    fs.writeFileSync(dir + "status.json", JSON.stringify(summary(s), null, 2));
    output(s);
  }
  assert(!s.stopped);
}
