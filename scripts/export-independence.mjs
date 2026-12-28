// Produce a portable, offline record. Never export credentials, internal traces or provider identifiers.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { digest } from "../packages/oracle/evidence.ts";
import { openStore } from "../packages/persistence/index.ts";
import { sources, pinInputs } from "../packages/veracity/index.ts";
import {
  payload,
  revision,
  clarified,
  keys,
  gradeArm,
} from "../packages/veracity/independence.ts";
import { report } from "../packages/veracity/comparison.ts";
import { reference } from "../packages/veracity/reference.ts";
const dir = ".measuretrue/" + revision + "-isolated/";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const file = (k) => dir + k + ".json";
const load = (k) => read(file(k));
const plan = load("plan");
const metrics = [];
const models = new Set();
const rows = [];
const setup = [];
const store = await openStore(process.env.MT_DB);
const pins = await Promise.all(sources.map((s) => store.read(s)))
  .then(pinInputs)
  .finally(() => store.close());
assert.deepEqual(
  plan.pins,
  pins.map((p) => p.pin),
);
assert.equal(plan.checks, digest(pins.map((p) => p.base)));
function pull(key, request) {
  const calls = [];
  let response;
  for (let i = 1; existsSync(file(key + "-" + i)); i++) {
    const x = load(key + "-" + i);
    if (request) assert.deepEqual(x.input, request);
    const start = Date.parse(x.started);
    models.add(x.model);
    metrics.push({ start, end: start + x.elapsedMs });
    calls.push({
      elapsedMs: x.elapsedMs,
      queueMs: x.queueMs,
      tokens: x.usage?.total ?? null,
      failed: !!x.failure,
    });
    response = x.answer;
  }
  assert.ok(calls.length, "Missing " + key);
  return { calls, answer: response ?? null };
}
for (const p of pins) {
  const { id } = p;
  const audit = read("packages/veracity/" + id + "-audit.json");
  const { subjects, references } = load(id + "-frozen");
  const author = pull(id + "-author"),
    ref = pull(id + "-reference");
  setup.push(...author.calls, ...ref.calls);
  for (const key of keys) {
    const name = id + key;
    const { reason: blindReason, ...blind } = references[key];
    const input = {
      ...p.base,
      evidence: { ...clarified(p.base), reply: subjects[key] },
    };
    const e = input.evidence;
    const field = id === "T08" ? "reply" : "question";
    assert.equal(author.answer[key], e.reply[field]);
    const mixed = keys[["C", "A", "D", "B"].indexOf(key)];
    assert.deepEqual(ref.answer[mixed], references[key]);
    assert.deepEqual(load(id + "-reference-1").input.subjects[mixed], e.reply);
    const TP1 = pull(name + "-TP1", payload(e, "TP1"));
    const Extract = pull(name + "-Extract", payload(e, "Extract"));
    const Reviewed = Extract.answer
      ? pull(name + "-Reviewed", payload(e, "Reviewed", Extract.answer))
      : { calls: [], answer: null };
    const repair = load(name + "-Repair");
    assert.deepEqual(repair.grades, gradeArm(input, "Repair", null));
    const { expected, reason } = reference(e, audit[key]);
    rows.push({
      id: name,
      input,
      hash: digest(input),
      expected,
      reason,
      blind,
      blindReason,
      audit: audit[key],
      repairMs: repair.elapsedMs,
      stages: { TP1, Extract, Reviewed },
    });
  }
}
assert.equal(models.size, 1);
const data = {
  revision,
  plan: digest(plan),
  pins: plan.pins,
  setup,
  wallMs:
    Math.max(...metrics.map((m) => m.end)) -
    Math.min(...metrics.map((m) => m.start)),
  rows,
};
const { aggregate } = report(data);
console.log(aggregate.map(({ details, ...a }) => a));
function persist(name, obj) {
  const path = "packages/veracity/" + name + ".json";
  if (existsSync(path)) assert.deepEqual(read(path), obj);
  else writeFileSync(path, JSON.stringify(obj, null, 2) + "\n", { flag: "wx" });
}
persist("observations", data);
if (process.argv.includes("--repeats")) {
  const repeats = rows
    .filter((r) => r.id.startsWith("T08"))
    .map((r) => ({
      id: r.id,
      hash: r.hash,
      attempts: [2, 3].map((i) => {
        const call = load(r.id + "-repeat-" + i);
        assert.deepEqual(call.input, payload(r.input.evidence, "TP1"));
        assert.equal(models.has(call.model), true);
        return {
          elapsedMs: call.elapsedMs,
          tokens: call.usage?.total ?? null,
          answer: call.answer ?? null,
        };
      }),
    }));
  persist("calendar-repeats", repeats);
}
