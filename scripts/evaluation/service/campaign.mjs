import fs from "node:fs";
import assert from "node:assert/strict";
import { brotliDecompressSync } from "node:zlib";
import { setTimeout as wait } from "node:timers/promises";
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
export async function wave(
  p,
  s,
  client,
  save,
  stop,
  mode = "live",
  rest = wait,
) {
  const model = client.revision;
  if (mode === "live") assert.equal(digest(model), p.model);
  assert.equal(s.reasoningVersion, reasoningVersion);
  assert.equal(s.scope, scope);
  let failures = 0;
  const send = async (input) => {
    let res = await client.assess(input);
    if (res.timedOut) {
      const event = {
        hash: digest(input),
        attempt: res.attempt,
        at: Date.now(),
        replaced: false,
      };
      s.timeouts.push(event);
      save();
      await rest(60000);
      if (!stop() && !s.stopped) {
        event.replaced = true;
        save();
        res = await client.assess(input);
        if (res.timedOut)
          s.timeouts.push({
            hash: event.hash,
            attempt: res.attempt,
            at: Date.now(),
            replaced: false,
          });
      }
    }
    if (res.unknownOutcome || res.dispatched !== 1 || res.model !== model)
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
        assert(previous.cells.every((c) => c.final));
        continue;
      }
      const run = await serviceWorker(payload, {
        mode,
        model,
        previous,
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
export async function live() {
  const env = process.env;
  assert.equal(env.SCOPE, scope);
  const { key, payload } = unpack(env.SERVICE_INPUT);
  delete env.SERVICE_INPUT;
  const part = Number(env.PART),
    deadline = Number(env.DEADLINE) * 1000;
  assert(Number.isSafeInteger(part) && part >= 1 && part <= 14);
  assert(Number.isSafeInteger(deadline) && deadline <= Date.now() + 43260000);
  const s =
    part === 1
      ? initial(env.GITHUB_RUN_ID, deadline)
      : open(key, fs.readFileSync("prior/checkpoint.bin"));
  assert.equal(s.part, part - 1);
  assert.equal(s.deadline, deadline);
  assert.equal(s.run, env.GITHUB_RUN_ID);
  assert.equal(s.scope, scope);
  assert(!s.finished && !s.stopped);
  s.part = part;
  const dir = "local-runs/service/";
  fs.mkdirSync(dir, { recursive: true });
  function save() {
    fs.writeFileSync(dir + "pending", seal(key, s), { mode: 0o600 });
    fs.renameSync(dir + "pending", dir + "checkpoint.bin");
  }
  const { liveAdapter } = await import("../../day30/client.mjs");
  const client = liveAdapter({ timeoutMs: 240000 });
  delete env.MT_TESTER_KEY;
  const until = Math.min(
    deadline - 330000,
    Date.now() + (part === 1 ? 3 : 56) * 60000,
  );
  save();
  try {
    await wave(payload, s, client, save, () => Date.now() >= until);
  } finally {
    save();
    const status = JSON.stringify(summary(s), null, 2);
    fs.writeFileSync(dir + "status.json", status);
    fs.appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      "Campaign checkpoint " + part + "\n\n```json\n" + status + "\n```\n",
    );
    fs.appendFileSync(
      env.GITHUB_OUTPUT,
      "more=" +
        (!s.stopped && !s.finished && Date.now() < deadline - 330000) +
        "\n",
    );
  }
  assert(!s.stopped);
}
