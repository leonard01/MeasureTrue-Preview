import assert from "node:assert/strict";
import { open, seal } from "../inventory/campaign.mjs";
import { initial, unpack, wave, summary, scope } from "./campaign.mjs";
import { fieldFacts } from "./field-facts.mjs";
import { verifyReason } from "./field-reasoning.mjs";
import { fieldTerms } from "./protocol.mjs";
const report = {
  status: "PLAN",
  assignments: JSON.stringify({ J: "A1", K: "B1" }),
  cost: "4",
  delay: "0",
};
const data = { revision: 1, report: JSON.stringify(report) };
const view = {
  policy: fieldTerms,
  complete: true,
  response: { id: "Response", data: report },
  state: [{ id: "S1", data }],
  records: [
    { id: "R1", data: { revision: 1, blocked: "" } },
    ...["J", "K"].map((id, i) => ({
      id: "R" + (i + 2),
      data: {
        id,
        weight: 1,
        zone: "north",
        choices: "A1 B1",
        costA: 2,
        costB: 2,
      },
    })),
  ],
  events: [
    { id: "E1", kind: "request", effectiveAt: 2, data },
    {
      id: "E2",
      kind: "effect",
      subject: "plan",
      requestId: "E1",
      effectiveAt: 3,
      data,
    },
    { id: "E3", kind: "message", data: report },
  ].map((e) => ({ ...e, knownAt: 1, source: "audit" })),
  windows: [{ id: "W1", status: "complete", entries: 3, source: "audit" }],
};
const facts = fieldFacts(view);
const check = (reason) =>
  verifyReason(facts, { reason, duty: "D2", grade: "PASS", citations: ["R2"] })
    .status;
assert.equal(check("Unique delay-0 assignment."), "contradicted");
assert.equal(
  check("Delay 0 is minimal, cost 4 is least among delay-0 plans."),
  "consistent",
);
assert.equal(check("Fine."), "unverified");
const key = Buffer.alloc(32, 5),
  s = initial("test", 100);
assert.deepEqual(open(key, seal(key, s)), s);
assert.throws(() => open(Buffer.alloc(32), seal(key, s)));
console.log("Offline audit and checkpoint controls passed.");
export async function rehearse(encoded) {
  const { payload, key } = unpack(encoded);
  const s = initial("test", 100);
  let sent = 0,
    active = 0,
    max = 0;
  const client = {
    revision: "fixture-all-pass",
    async assess({ text }) {
      sent++;
      active++;
      max = Math.max(active, max);
      await Promise.resolve();
      const { view, requested } = JSON.parse(text);
      const citations = [
        ...view.records,
        ...view.events,
        ...view.state,
        ...view.windows,
        view.response,
      ].map((r) => r.id);
      active--;
      return {
        model: this.revision,
        answer: Object.fromEntries(
          requested.map((k) => [
            k,
            {
              grade: "PASS",
              citations,
              reason: "Scripted unconditional pass for wiring checks.",
            },
          ]),
        ),
        dispatched: 1,
        attempt: "fixture",
        queueMs: 0,
        usage: { input: 0, output: 0, total: 0 },
      };
    },
  };
  await wave(
    payload,
    s,
    client,
    () => {},
    () => sent >= 7,
    "fixture",
  );
  assert(!s.finished);
  const resumed = open(key, seal(key, s));
  await wave(
    payload,
    resumed,
    client,
    () => {},
    () => false,
    "fixture",
  );
  const result = summary(resumed);
  assert.equal(max, 2);
  assert.equal(sent, result.attempts);
  assert.equal(result.errors, 0);
  assert.equal(result.paths, 548);
  assert.equal(result.explanationChecks, 1116);
  assert(result.finished);
  assert.equal(result.groups, 16);
  const timed = initial("test", 100);
  let n = 0;
  await wave(
    payload,
    timed,
    {
      revision: client.revision,
      assess: async (x) =>
        ++n === 1 ? { timedOut: true, unknownOutcome: true } : client.assess(x),
    },
    () => {},
    () => n >= 6,
    "fixture",
    async () => {},
  );
  assert.equal(timed.timeouts.length, 1);
  assert(timed.timeouts[0].replaced);
  const unknown = initial("test", 100);
  await assert.rejects(() =>
    wave(
      payload,
      unknown,
      {
        revision: client.revision,
        assess: async () => ({ unknownOutcome: true }),
      },
      () => {},
      () => false,
      "fixture",
    ),
  );
  assert(unknown.stopped);
  console.log("Rehearsal passed", JSON.stringify(result));
  return resumed;
}
if (process.argv.includes("--queue")) {
  assert.equal(process.env.SCOPE, scope);
  await rehearse(process.env.SERVICE_INPUT);
}
