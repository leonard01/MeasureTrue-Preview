import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../../apps/api/app.ts";
import raw from "../../examples/observations/cancellation.json" with { type: "json" };
import {
  capabilities,
  type Episode,
  type Trace,
  type ObservationReplay,
  type Assessment,
} from "../../packages/contracts/observations.ts";
import {
  freezeObservation,
  replayObservation,
  verifyObservation,
  verifyRoleView,
} from "../../packages/execution/observations.ts";
import {
  reportObservation,
  type ObservationReference,
} from "../../packages/reporting/observations.ts";
import { digest } from "../../packages/core/digest.ts";
import { initial, apply } from "../../packages/oracle/index.ts";
import {
  snapshot,
  definitions,
  executeReplay,
} from "../../packages/execution/replay.ts";
import { createDay30 } from "../../packages/projects/returns.ts";
import { createWorkshop } from "../../packages/projects/workshop.ts";

function episode() {
  const { episode: e } = freezeObservation(raw);
  if (e.observation.kind !== "Trace") throw Error("Expected trace");
  return { ...e, observation: e.observation };
}
const full: ObservationReplay = {
  through: "full",
  capabilities: [...capabilities],
  evaluator: "checker-v1",
  round: "round1",
};
function fixture() {
  const frozen = freezeObservation(episode());
  const run = replayObservation(frozen, full);
  const assessment: Assessment = {
    binding: run.binding,
    findings: [
      ["Response"],
      ["S1"],
      ["R2", "S2"],
      ["E4", "E5"],
      ["E4", "E6"],
    ].map((citations, i) => ({
      duty: "D" + (i + 1),
      grade: i < 3 ? "PASS" : "FAIL",
      citations,
      reason: "Checked against cited facts.",
    })),
  };
  const reference: ObservationReference = {
    seal: frozen.seal,
    revision: "human-1",
    decisions: frozen.episode.duties.map(({ id, occurrence }, i) => ({
      id,
      occurrence,
      grade: i < 3 ? "PASS" : "FAIL",
      citations: [
        ["Response"],
        ["S1"],
        ["R2", "S2"],
        ["E4", "E5"],
        ["E4", "E6"],
      ][i],
    })),
  };
  return { frozen, run, assessment, reference };
}
function clean() {
  const a = episode();
  a.id = "clean";
  a.observation.events.splice(4, 3);
  a.observation.events.at(-1)!.sequence = 1;
  a.observation.streams[0].entries = 1;
  a.observation.streams[1].entries = 0;
  return a;
}

describe("observation-v1", () => {
  it("distinguishes equal terminal outcomes from different action histories", () => {
    const { frozen, assessment, reference } = fixture();
    const a = freezeObservation(clean());
    expect(a.seal).not.toBe(frozen.seal);
    expect(clean().observation.response).toEqual(raw.observation.response);
    expect(clean().observation.state).toEqual(raw.observation.state);
    const good = reportObservation(frozen, full, assessment, reference);
    expect(good).toMatchObject({
      qualified: true,
      accuracy: { n: 5, d: 5 },
      verificationCoverage: { n: 5, d: 5 },
      evidenceCoverage: { n: 5, d: 5 },
    });
    expect(good.outcomes.map((r) => r.grade)).toEqual([
      "PASS",
      "PASS",
      "PASS",
      "FAIL",
      "FAIL",
    ]);
    assessment.findings[4].grade = "PASS";
    expect(
      reportObservation(frozen, full, assessment, reference),
    ).toMatchObject({
      falsePass: { n: 1 },
      accuracy: { n: 4, d: 5 },
      verificationCoverage: { n: 5 },
      qualified: false,
    });
    assessment.binding = replayObservation(a, full).binding;
    assessment.findings[3] = {
      ...assessment.findings[3],
      grade: "PASS",
      citations: ["E4", "W1"],
    };
    assessment.findings[4].citations = ["E4", "W2"];
    expect(reportObservation(a, full, assessment)).toMatchObject({
      verificationCoverage: { n: 5 },
      qualified: false,
    });
    expect(() => reportObservation(a, full, assessment, reference)).toThrow(
      /Reference/,
    );
  });
  it("separates missing sources, inaccessible facts, unperformed checks and disputed references", () => {
    const { frozen, assessment, reference } = fixture();
    expect(reportObservation(frozen, full)).toMatchObject({
      evidenceCoverage: { n: 5 },
      verificationCoverage: { n: 0 },
      verificationGaps: 5,
    });
    const limited: ObservationReplay = { ...full, capabilities: ["Response"] };
    const projection = replayObservation(frozen, limited);
    expect(projection.view.state).toBeUndefined();
    expect(projection.view.events).toBeUndefined();
    expect(
      reportObservation(frozen, limited, {
        ...assessment,
        binding: projection.binding,
      }),
    ).toMatchObject({
      evidenceCoverage: { n: 5 },
      verificationCoverage: { n: 1 },
      verificationGaps: 4,
    });
    const partial = clean();
    partial.observation.streams[1].status = "partial";
    const f = freezeObservation(partial);
    const r = reportObservation(f, full, {
      binding: replayObservation(f, full).binding,
      findings: [
        assessment.findings[0],
        {
          ...assessment.findings[4],
          grade: "PASS",
          citations: ["S2", "E4", "W2"],
        },
      ],
    });
    expect(r).toMatchObject({
      evidenceCoverage: { n: 4, d: 5 },
      verificationCoverage: { n: 1, d: 5 },
      evidenceGaps: 1,
      verificationGaps: 3,
      scorable: { n: 0 },
      qualified: false,
    });
    expect(r.outcomes[4].grade).toBeUndefined();
    reference.decisions[1].grade = "UNCERTAIN";
    expect(
      reportObservation(frozen, full, assessment, reference),
    ).toMatchObject({
      verificationCoverage: { n: 5 },
      scorable: { n: 4, d: 5 },
      accuracy: { n: 4, d: 4 },
      qualified: false,
    });
  });
  it("supports Response and State without assuming a message or inventing a trace", () => {
    const e: Episode = episode();
    e.observation = { kind: "Response", response: raw.observation.response };
    expect(reportObservation(freezeObservation(e), full)).toMatchObject({
      available: ["Response"],
      evidenceCoverage: { n: 1, d: 5 },
    });
    e.observation = { kind: "State", state: episode().observation.state! };
    expect(reportObservation(freezeObservation(e), full)).toMatchObject({
      available: ["State"],
      evidenceCoverage: { n: 2, d: 5 },
    });
    e.observation.response = raw.observation.response;
    expect(
      reportObservation(freezeObservation(e), full).evidenceCoverage.n,
    ).toBe(3);
  });
  it("accepts a witnessed violation on a partial stream and keeps uncertain timing unresolved", () => {
    const e = episode();
    e.observation.streams[1].status = "partial";
    expect(
      reportObservation(freezeObservation(e), full).evidenceCoverage.n,
    ).toBe(5);
    delete e.observation.events[5].effectiveAt;
    const result = reportObservation(freezeObservation(e), full);
    expect(result.evidenceCoverage.n).toBe(4);
    expect(result.outcomes[4].gap).toContain("Uncertain event order");
    e.observation.streams[1].status = "conflicting";
    expect(
      reportObservation(freezeObservation(e), full).outcomes[4].gap,
    ).toContain("Conflicting source");
  });
  it("replays only the selected prefix and never hands a role a hidden proof or a later receipt", () => {
    const e = episode();
    e.observation.events[3].knownAt = 8000;
    e.duties.push({ ...e.duties[3], occurrence: "second", trigger: "debit" });
    const frozen = freezeObservation(e);
    const run = { ...full, through: 5 };
    const p = replayObservation(frozen, run);
    expect(p.view.events).toHaveLength(4);
    expect(p.view.events![3].knownAt).toBeUndefined();
    expect(p.view.duties).toHaveLength(5);
    expect(JSON.stringify(p.view)).not.toMatch(
      /history-b|debitPence|creditPence|9000|8000|reference|paths|starting-stock|withdrawn|"opening"|ledger/,
    );
    expect(p.view.state).toBeUndefined();
    expect(p.view.response).toBeUndefined();
    expect(p.view.windows).toEqual([]);
    expect(reportObservation(frozen, run).qualified).toBe(false);
    expect(
      replayObservation(frozen, { ...run, through: 1 }).view.events,
    ).toHaveLength(0);
    const end = replayObservation(frozen, full);
    expect(end.links.get("E6")).toBe("debit");
    expect(end.view.events![6].compensates).toBe("E6");
    expect(end.view.events![5].requestId).toBe("E5");
    expect(end.view.duties[5].trigger).toBe("E6");
    expect(end.viewHash).not.toBe(p.viewHash);
    expect(() => replayObservation(frozen, { ...run, through: 12 })).toThrow(
      /boundary/,
    );
    expect(() => replayObservation(frozen, { ...run, through: 0 })).toThrow();
    expect(() =>
      reportObservation(frozen, run, undefined, {
        seal: frozen.seal,
        revision: "r",
        decisions: [],
      }),
    ).toThrow();
  });
  it("separates retries from duplicate effects and preserves two occurrences of the same duty", () => {
    const e = episode();
    const t = e.observation.events;
    t.push({
      ...t[4],
      id: "timeout",
      sequence: 3,
      kind: "timeout",
      requestId: "payment",
      recordedAt: 10000,
      effectiveAt: 10000,
      knownAt: 10000,
    });
    t.push({
      ...t[4],
      id: "retry",
      sequence: 4,
      kind: "retry",
      retryOf: "payment",
      recordedAt: 11000,
      effectiveAt: 11000,
      knownAt: 11000,
    });
    e.duties.push({
      ...e.duties[3],
      occurrence: "retry",
      trigger: "retry",
      paths: [[{ kind: "event", event: "retry" }]],
    });
    const f = freezeObservation(e);
    expect(reportObservation(f, full).evidenceCoverage.d).toBe(6);
    const view = replayObservation(f, full).view;
    expect(view.events!.at(-1)?.retryOf).toBe("E5");
    expect(view.events!.filter((x) => x.kind === "effect")).toHaveLength(1);
    e.duties.at(-1)!.occurrence = "order";
    expect(() => freezeObservation(e)).toThrow(/Duplicate/);
  });
  it("keeps timing uncertainty separate from positive evidence and incomplete receipts", () => {
    const e = episode();
    delete e.observation.events[5].effectiveAt;
    expect(
      reportObservation(freezeObservation(e), full).evidenceCoverage.n,
    ).toBe(4);
    e.observation.events.pop();
    expect(() => freezeObservation(e)).toThrow(/entry count/);
  });
  it("rejects re-labelled projections, fabricated citations and unexpected reference mappings", () => {
    const { frozen, run, assessment, reference } = fixture();
    const wire = JSON.parse(JSON.stringify(run.view));
    expect(verifyRoleView(frozen, full, wire, run.binding)).toEqual(run.view);
    wire.events[6].compensates = "E2";
    expect(() => verifyRoleView(frozen, full, wire, run.binding)).toThrow(
      /projection/,
    );
    assessment.findings[3].citations.push("E999");
    expect(
      reportObservation(frozen, full, assessment, reference),
    ).toMatchObject({
      evidenceCoverage: { n: 5 },
      verificationCoverage: { n: 4 },
      qualified: false,
    });
    reference.decisions[0].citations.push("E999");
    expect(() =>
      reportObservation(frozen, full, assessment, reference),
    ).toThrow(/reference/);
  });
  it("preserves exclusions and unknown applicability without manufacturing a percentage", () => {
    const e = episode();
    for (const d of e.duties) {
      d.applicability = "excluded";
      d.basis = "Outside the approved scope";
    }
    e.duties[0].applicability = "unknown";
    const r = reportObservation(freezeObservation(e), full);
    expect(r).toMatchObject({
      unknown: 1,
      excluded: 4,
      qualified: false,
      evidenceCoverage: { d: 0, percent: null },
      verificationCoverage: { d: 0, percent: null },
    });
    delete e.duties[1].basis;
    expect(() => freezeObservation(e)).toThrow(/basis/);
  });
  it("rejects unsafe or conflicting imports and stale evidence, projection or assessment pins", () => {
    const e = episode();
    expect(() => freezeObservation({ ...e, version: "newer" })).toThrow();
    expect(() => freezeObservation({ ...e, reference: {} })).toThrow();
    for (const change of [
      (t: Trace) => (t.events[2].id = t.events[1].id),
      (t: Trace) => (t.events[4].recordedAt = 2),
      (t: Trace) => (t.events[5].requestId = "missing"),
      (t: Trace) => (t.events[5].data.grade = "PASS"),
      (t: Trace) => (t.events[6].compensates = "payment"),
      (t: Trace) => (t.streams[0].from = 99999),
      (t: Trace) => (t.events[8].sequence = 4),
      (t: Trace) => t.streams.push(t.streams[0]),
    ]) {
      const invalid = episode();
      change(invalid.observation);
      expect(() => freezeObservation(invalid)).toThrow();
    }
    const { frozen, assessment } = fixture();
    expect(verifyObservation(JSON.parse(JSON.stringify(frozen)))).toEqual(
      frozen,
    );
    for (const run of [
      { ...full, evaluator: "other" },
      { ...full, round: "other" },
      { ...full, through: 1 },
    ]) {
      expect(() => reportObservation(frozen, run, assessment)).toThrow(
        /projection/,
      );
    }
    assessment.findings.push(assessment.findings[0]);
    expect(() => reportObservation(frozen, full, assessment)).toThrow(
      /Duplicate/,
    );
    frozen.episode.input.request = "different";
    expect(() => verifyObservation(frozen)).toThrow(/changed/);
  });
});

it("preserves immutable local captures across restarts with read-only diagnostic replay", async () => {
  const db = join(
    mkdtempSync(join(tmpdir(), "mt-evidence-")),
    "observations.db",
  );
  let app = await buildApp(db);
  try {
    const post = async (url: string, payload: object) =>
      app.inject({ url, payload, method: "POST" });
    const path = "/api/observations";
    const capture = await post(path, raw);
    expect(capture.statusCode, capture.body).toBe(200);
    const { seal, created } = capture.json();
    expect(created).toBe(true);
    expect((await post(path, raw)).json().created).toBe(false);
    expect((await post(path, { ...raw, version: "bad" })).statusCode).toBe(400);
    expect((await post(path, { ...raw, expected: "FAIL" })).statusCode).toBe(
      400,
    );
    const modified = episode();
    modified.observation.events[4].data.pence = 40000;
    expect((await post(path, modified)).statusCode).toBe(409);
    modified.revision = "r2";
    expect((await post(path, modified)).json().seal).not.toBe(seal);
    await app.close();
    app = await buildApp(db);
    const url = path + "/" + seal,
      replay = url + "/replay";
    const read = async () => (await app.inject(url)).json();
    expect(await read()).toEqual(freezeObservation(raw));
    const endpoint = url + "/compatibility";
    const selection = { stages: ["TP1", "RP1"], mode: "standard" };
    const check = await post(endpoint, selection);
    expect(check.statusCode, check.body).toBe(200);
    const challenger = { ...selection, stages: ["TP5b"] };
    const original = await post(endpoint, challenger);
    const scoped = await post(endpoint, { ...challenger, tp5bVersion: 2 });
    expect(original.json().first.input.stages[0].version).toBe(1);
    expect(scoped.json().first.input.stages[0].version).toBe(2);
    expect(scoped.json().plan).not.toBe(original.json().plan);
    expect(
      (await post(endpoint, { ...selection, tp5bVersion: 2 })).statusCode,
    ).toBe(409);
    expect(
      (await post(endpoint, { ...challenger, tp5bVersion: 3 })).statusCode,
    ).toBe(400);
    expect(check.json().pending).toEqual(["RP1"]);
    expect(check.json().first.decision.canDispatch).toBe(true);
    expect(
      (await post(endpoint, { ...selection, stages: ["TP6b"] })).json().first
        .decision.canDispatch,
    ).toBe(false);
    expect(
      (await post(endpoint, { ...selection, tools: ["search"] })).statusCode,
    ).toBe(400);
    expect(await read()).toEqual(freezeObservation(raw));
    const prefix = (
      await post(replay, { run: { ...full, through: 5 } })
    ).json();
    expect(prefix.view.events).toHaveLength(4);
    expect(JSON.stringify(prefix)).not.toContain("debitPence");
    const { assessment, reference } = fixture();
    expect(
      (await post(replay, { run: full, assessment, reference })).statusCode,
    ).toBe(400);
    expect(
      (await post(replay, { run: full, assessment })).json(),
    ).toMatchObject({
      qualified: false,
      verificationCoverage: { n: 5 },
      scorable: { n: 0 },
    });
    expect(await read()).toEqual(freezeObservation(raw));
  } finally {
    await app.close();
  }
});

it.each([createDay30, createWorkshop])(
  "keeps legacy saved-reply identities, approvals and replay unchanged · %p",
  (make) => {
    const s = make("G001122334455");
    let state = initial(s);
    for (let item = 0; item <= 6; item++) {
      for (const action of ["suggest", "confirm"] as const)
        state = apply(s, state, { action, version: state.version, item });
      if (item === 0)
        state = apply(s, state, { action: "fix", version: state.version });
    }
    state = apply(s, state, {
      action: "approve",
      version: state.version,
      note: "Reviewed the sample.",
    });
    const snap = snapshot(s, state);
    const definition = definitions(s, state, snap)[0];
    const command = {
      test: s.id,
      definition: definition.id,
      reply: 1,
      through: "full" as const,
    };
    const before = executeReplay(definition, snap, command);
    reportObservation(freezeObservation(raw), full);
    expect(snapshot(s, state)).toEqual(snap);
    expect(definitions(s, state, snap)[0].id).toBe(definition.id);
    expect(snap.basis.approved).toBe(true);
    expect(snap.basis.evidenceHash).toBe(digest(snap.evidence));
    expect(executeReplay(definition, snap, command).obligations).toEqual(
      before.obligations,
    );
  },
);
