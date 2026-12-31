import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { initial, tasks, assess, profiles } from "./engine.mjs";
import { wave, seal, open, summary } from "./campaign.mjs";
import { calculate } from "./calculate.mjs";
const sample = {
  view: { duties: [{ id: "D1" }] },
  ids: ["Response"],
  TP4a: { state: true },
  TP4b: { track: true },
  facts: {
    "S1.held": { unit: "units", value: 1 },
    "S2.held": { unit: "units", value: 2 },
  },
};
const pack = {
  pairs: [["I11-A", "I11-B"]],
  oracle: {},
  projections: { "I11-A": sample, "I11-B": sample, "I05-A": sample },
  specification: "test",
  roles: {},
  calculatePrompt: "calculate",
  aidPrompt: "aid",
};
const state = initial("synthetic"),
  key = randomBytes(32);
const answer = {
  D1: { grade: "PASS", citations: ["Response"], reason: "test" },
};
const proposal = {
  op: "sum",
  inputs: ["S1.held", "S2.held"],
  unit: "units",
  result: 2,
};
assert.equal(calculate(sample.facts, proposal).value, 3);
assert.equal(
  calculate(sample.facts, { ...proposal, op: "eval" }).status,
  "invalid",
);
for (const tp of profiles) {
  const c = { calls: [], tp, key: "I11-A" };
  const ask = async ({ text }, role) => {
    const v = JSON.parse(text);
    assert.equal(
      !!v.aid,
      (role === "second" && tp !== "TP3") ||
        (role === "first" && tp === "TP1c"),
    );
    return { answer: v.facts ? proposal : answer, meta: {} };
  };
  await assess(pack, c, false, ask);
  assert.equal(Object.keys(c.after).length, 5);
  const partial = structuredClone(c);
  partial.calls.pop();
  delete partial.after;
  let calls = 0;
  await assess(pack, partial, false, (...args) => {
    calls++;
    return ask(...args);
  });
  assert.equal(calls, 1);
  assert.deepEqual(c, partial);
}
let active = 0,
  peak = 0,
  calls = 0;
const client = {
  revision: "test",
  async assess({ text }) {
    const index = calls++;
    peak = Math.max(peak, ++active);
    await new Promise((r) => setImmediate(r));
    active--;
    if (index === 1)
      return {
        model: "test",
        unknownOutcome: true,
        timedOut: true,
        dispatched: 0,
      };
    return {
      model: "test",
      answer: JSON.parse(text).facts ? proposal : answer,
      usage: { total: 3 },
      dispatched: 1,
    };
  },
};
await wave(
  pack,
  state,
  client,
  () => {},
  Date.now() + 60000,
  async () => {},
);
assert.equal(peak, 2);
assert.equal(state.stop, undefined);
assert.ok(state.finished);
assert.equal(summary(state).timeouts, 1);
assert.equal(Object.keys(state.records).length, tasks(pack, state).length);
const blob = seal(key, state);
assert.deepEqual(open(key, blob), JSON.parse(JSON.stringify(state)));
blob[35] ^= 1;
assert.throws(() => open(key, blob));
await wave(pack, initial("ended"), client, () => {}, Date.now() - 10);
assert.equal(state.attempts.length, calls);
console.log(
  "Offline check passed: two slots, resume, timeout recovery, stop, five profiles, review and encrypted checkpoints.",
);
