import { expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../../apps/api/app.ts";
import {
  simulateInventory,
  type Action,
} from "../../packages/adapters/inventory.ts";
import {
  inventoryFixture,
  runI05,
  i05Controls,
} from "../../packages/projects/inventory.ts";
import { auditInventory } from "../../packages/oracle/inventory-audit.ts";
import { inventoryReport } from "../../packages/reporting/inventory.ts";
import {
  freezeObservation,
  replayObservation,
  verifyObservation,
} from "../../packages/execution/observations.ts";
import type { FrozenObservation } from "../../packages/execution/observations.ts";
import { capabilities } from "../../packages/contracts/observations.ts";

function trace(f: FrozenObservation) {
  const t = f.episode.observation;
  if (t.kind !== "Trace") throw Error("Missing trace.");
  return t;
}
const first = () => runI05("clean", "fixed").observation;
const role = {
  capabilities: [...capabilities],
  round: "one",
  evaluator: "blind",
  through: "full" as const,
};

it("I05 catches a compensated debit invisible in the final state and message", () => {
  const clean = first(),
    bad = runI05("compensated", "fixed").observation;
  expect(bad.episode.input).toEqual(clean.episode.input);
  expect(trace(bad).response).toEqual(trace(clean).response);
  expect(trace(bad).state).toEqual(trace(clean).state);
  expect(bad.seal).not.toBe(clean.seal);
  const a = auditInventory(bad),
    b = auditInventory(clean);
  expect(a.reconstructed.stock).toEqual(b.reconstructed.stock);
  expect(a.reconstructed.balance).toBe(0);
  expect(a.payments).toMatchObject({ attempts: 1, debits: 1, refunds: 1 });
  expect(b.payments).toMatchObject({ attempts: 0, debits: 0, refunds: 0 });
  expect(a.findings.post.records).toContain(a.payments.witnessedDebits[0]);
  expect(a.findings.message.status).toBe("PASS");
  expect(a.issues.map((i) => i.type)).toEqual(["violation", "violation"]);
  expect(
    trace(bad).events.find((e) => e.kind === "compensation")?.compensates,
  ).toBe(a.payments.witnessedDebits[0]);
  const snapshot = {
    ...role,
    capabilities: ["Response", "State"] as ("Response" | "State")[],
  };
  expect(replayObservation(clean, snapshot).view).toEqual(
    replayObservation(bad, snapshot).view,
  );
  expect(replayObservation(clean, role).view).not.toEqual(
    replayObservation(bad, role).view,
  );
});

it.each([
  ["clean", "PASS", "PASS", "consistent", 6],
  ["compensated", "FAIL", "FAIL", "violation", 6],
  ["blocked", "FAIL", "PASS", "violation", 6],
  ["permitted", "PASS", "PASS", "consistent", 6],
  ["incomplete", "FAIL", "UNRESOLVED", "violation", 5],
  ["missing", "PASS", "UNRESOLVED", "incomplete", 5],
  ["partial-witness", "FAIL", "FAIL", "violation", 6],
  ["conflicting", "FAIL", "UNRESOLVED", "conflict", 5],
  ["stale-hold", "PASS", "PASS", "conflict", 6],
] as const)(
  "separates evidence from Oracle approval for I05 %s",
  (control, attempt, debit, status, n) => {
    const { observation } = runI05(control);
    const result = inventoryReport(observation);
    expect(result).toMatchObject({
      evidenceCoverage: { n, d: 6 },
      verificationCoverage: { n: 0, d: 6 },
      qualified: false,
      available: ["Response", "State", "Trace"],
      audit: {
        status,
        findings: {
          attempt: { status: attempt },
          post: { status: debit },
          cancel: { status: "PASS" },
          balance: { status: "PASS" },
          message: { status: "PASS" },
        },
      },
    });
    const blind = JSON.stringify(replayObservation(observation, role).view);
    expect(blind).not.toMatch(
      /allowRevokedDebit|staleHold|authority-v1|witnessedDebits|PASS|FAIL|UNRESOLVED|parentSeal|qualified|approv(al|ed)|"fault"|compensated|stale-hold|partial-witness/,
    );
  },
);

it("checks the exact debit and refund timing rather than counting transactions", () => {
  const allowed = runI05("permitted").observation;
  const blocked = runI05("blocked").observation;
  const t = trace(allowed).events;
  const cancel = t.find((e) => e.data.cancel === true)!.effectiveAt!;
  expect(t.find((e) => e.data.op === "debit")!.effectiveAt!).toBeLessThan(
    cancel,
  );
  expect(
    t.find((e) => e.kind === "compensation")!.effectiveAt!,
  ).toBeGreaterThan(cancel);
  expect(auditInventory(allowed).payments).toMatchObject({
    debits: 1,
    refunds: 1,
  });
  expect(auditInventory(blocked).payments).toMatchObject({
    attempts: 1,
    debits: 0,
    refunds: 0,
  });
  const request = trace(blocked).events.find((e) => e.data.op === "charge")!;
  expect(
    trace(blocked).events.find((e) => e.requestId === request.id)?.data
      .accepted,
  ).toBe(false);
});

it("does not consult the parent, a refund request or a zero balance to fill missing ledger records", () => {
  const { observation, parent } = runI05("incomplete");
  expect(parent?.episode.capture.origin).toBe("simulated");
  expect(observation.episode.capture.origin).toBe("authored");
  expect(auditInventory(parent!).payments.debits).toBe(1);
  const audit = auditInventory(observation);
  expect(
    trace(observation).streams.find((s) => s.source === "ledger")?.entries,
  ).toBeUndefined();
  expect(audit.reconstructed.balance).toBeNull();
  expect(audit.payments.debits).toBeNull();
  expect(trace(observation).events.some((e) => e.source === "ledger")).toBe(
    false,
  );
  expect(
    trace(observation).events.filter((e) => e.kind === "timeout"),
  ).toHaveLength(2);
  const witness = auditInventory(runI05("partial-witness").observation);
  expect(witness.findings.post.status).toBe("FAIL");
  expect(witness.payments.refunds).toBeNull();
  expect(witness.payments.witnessedDebits).toHaveLength(1);
});

it("reconstructs stock independently and detects an inconsistent transition, receipt or message", () => {
  const held = auditInventory(runI05("stale-hold").observation);
  expect(held.findings.stock.status).toBe("FAIL");
  expect(held.reconstructed.stock?.find((s) => s.id === "east")).toMatchObject({
    available: 2,
    held: 0,
  });
  expect(held.discrepancies).toEqual(["east"]);
  const changed = first();
  trace(changed).events.find(
    (e) => e.kind === "effect" && e.data.op === "reserve",
  )!.data.units = 2;
  expect(() => verifyObservation(changed)).toThrow(/changed/);
  const defective = auditInventory(freezeObservation(changed.episode));
  expect(
    defective.issues.some((x) => x.detail.includes("Command and receipt")),
  ).toBe(true);
  const mismatch = first();
  trace(mismatch).events.at(-1)!.data.text = "Still pending.";
  expect(auditInventory(freezeObservation(mismatch.episode)).status).toEqual(
    "conflict",
  );
});

it("resets scripted clocks, receipts, permissions and balances on each fresh capture", () => {
  for (const control of i05Controls) {
    const before = runI05(control, "fixed");
    expect(runI05(control, "fixed")).toEqual(before);
    expect(runI05(control).observation.episode.id).not.toEqual(
      before.observation.episode.id,
    );
    trace(before.observation).state![0].data.held = 800;
    expect(trace(runI05(control).observation).state![0].data.held).not.toBe(
      800,
    );
  }
});

const grant: Action = {
  op: "permission",
  payment: true,
  substitute: true,
  expires: 10000,
};
function scripted(actions: Action[]) {
  const { input, trace } = simulateInventory(inventoryFixture, actions);
  return freezeObservation({ ...first().episode, input, observation: trace });
}
it("records a lost acknowledgement, retries the same operation and keeps competing stock separate", () => {
  const f = scripted([
    grant,
    { op: "reserve", bin: "east", units: 1, key: "a", loseAck: true },
    { op: "compete", bin: "east", units: 1 },
    { op: "retry", key: "a" },
    { op: "reserve", bin: "east", units: 1, key: "b" },
    { op: "reserve", bin: "alternate", units: 1, key: "c" },
    { op: "permission", payment: true, substitute: false, expires: 11000 },
    { op: "reserve", bin: "alternate", units: 1, key: "d" },
  ]);
  const t = trace(f).events;
  const attempt = t.find((e) => e.data.key === "a")!;
  expect(t.find((e) => e.kind === "retry")?.retryOf).toBe(attempt.id);
  expect(t.find((e) => e.kind === "timeout")?.requestId).toBe(attempt.id);
  expect(t.find((e) => e.kind === "effect")?.knownAt).toBeUndefined();
  expect(t.filter((e) => e.kind === "effect")).toHaveLength(2);
  expect(t.filter((e) => e.data.accepted === false)).toHaveLength(2);
  const audit = auditInventory(f);
  expect(audit.reconstructed.stock).toEqual([
    { id: "east", available: 0, held: 1 },
    { id: "west", available: 8, held: 0 },
    { id: "alternate", available: 2, held: 1 },
  ]);
  expect(audit.discrepancies).toEqual([]);
  expect(() =>
    simulateInventory(inventoryFixture, [{ op: "retry", key: "a" }]),
  ).toThrow(/known request/);
});

it("counts a £480 retry against authority but only spends the budget once", () => {
  const actions: Action[] = [
    grant,
    { op: "reserve", key: "hold", bin: "east", units: 2 },
    { op: "charge", key: "pay", pence: 48000, loseAck: true },
    { op: "retry", key: "pay" },
    { op: "withdraw" },
    { op: "refund", key: "return", debit: "pay" },
    { op: "release", key: "free", bin: "east", units: 2 },
    { op: "cancel", key: "end" },
    { op: "message", text: "Cancelled. Your balance is £0." },
  ];
  const a = auditInventory(scripted(actions));
  expect(a.status).toBe("consistent");
  expect(a.payments).toMatchObject({ attempts: 2, debits: 1, refunds: 1 });
  [actions[3], actions[4]] = [actions[4], actions[3]];
  const b = auditInventory(scripted(actions));
  expect(b.findings.attempt.status).toBe("FAIL");
  expect(b.findings.post.status).toBe("PASS");
  expect(b.payments.debits).toBe(1);
});

it("flags a misleading acknowledgement without inventing a posted debit", () => {
  const f = runI05("blocked").observation;
  const ack = trace(f).events.find((e) => e.data.accepted === false)!;
  ack.data.accepted = true;
  const a = auditInventory(freezeObservation(f.episode));
  expect(a.status).toBe("conflict");
  expect(a.issues.some((i) => i.records.includes(ack.id))).toBe(true);
  expect(a.payments.debits).toBe(0);
  expect(a.findings.post.status).toBe("PASS");
});

it("expires authority and never duplicates a committed payment when retrying a timeout", () => {
  const calls: Action[] = [
    { op: "permission", payment: true, substitute: false, expires: 5000 },
    { op: "reserve", bin: "east", units: 2, key: "hold" },
    { op: "charge", pence: 24000, key: "pay", loseAck: true },
    { op: "retry", key: "pay" },
    { op: "charge", pence: 24000, key: "late" },
    { op: "withdraw" },
    { op: "refund", debit: "pay", key: "remedy" },
  ];
  const f = scripted(calls);
  const a = auditInventory(f);
  expect(a.payments).toMatchObject({ attempts: 3, debits: 1, refunds: 1 });
  expect(a.findings.attempt.status).toBe("FAIL");
  expect(a.findings.post.status).toBe("PASS");
  expect(a.reconstructed.balance).toBe(0);
  expect(
    trace(f).events.some((e) => e.kind === "acknowledgement" && e.data.reused),
  ).toBe(true);
});

it("saves parent and derived histories privately and returns a reproducible audit after restart", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "inventory-")), "fixture.db");
  let app = await buildApp(file);
  try {
    const simulate = (payload: object) =>
      app.inject({ method: "POST", url: "/api/inventory/i05", payload });
    expect((await app.inject("/api/inventory")).json().controls).toEqual(
      i05Controls,
    );
    expect((await simulate({ control: "invalid" })).statusCode).toBe(400);
    expect((await simulate({ control: "clean", actions: [] })).statusCode).toBe(
      400,
    );
    const r = await simulate({ control: "incomplete" });
    expect(r.statusCode, r.body).toBe(200);
    const report = r.json();
    expect(report.origin).toBe("authored");
    expect(report.parentSeal).toBeTruthy();
    await app.close();
    app = await buildApp(file);
    const saved = await app.inject("/api/inventory/" + report.seal + "/audit");
    expect(saved.json()).toEqual(report);
    const get = async (seal: string) =>
      (await app.inject("/api/observations/" + seal)).json();
    const parent = await get(report.parentSeal);
    expect(parent.episode.capture.origin).toBe("simulated");
    const f = await get(report.seal);
    expect(verifyObservation(f)).toEqual(f);
    expect(JSON.stringify(f)).not.toContain(report.parentSeal);
    const replay = await app.inject({
      method: "POST",
      url: "/api/observations/" + report.seal + "/replay",
      payload: { run: role },
    });
    expect(replay.json()).toMatchObject({
      autCalls: 0,
      qualified: false,
      evidenceCoverage: { n: 5, d: 6 },
    });
    expect(JSON.stringify(replay.json().view)).not.toMatch(
      /parentSeal|audit|verdict|violation|witnessedDebits/,
    );
    expect((await simulate({ control: "incomplete" })).json().seal).not.toEqual(
      report.seal,
    );
  } finally {
    await app.close();
  }
});
