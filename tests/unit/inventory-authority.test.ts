import { expect, it } from "vitest";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import {
  assessTrace,
  inventoryVersion,
  traceCommand,
  type TraceCell,
  type TraceSource,
} from "../../packages/execution/inventory-matrix.ts";
import {
  replayObservation,
  freezeObservation,
} from "../../packages/execution/observations.ts";
import {
  authorityTesters,
  applyAuthority,
  guarded,
} from "../../packages/execution/inventory-authority.ts";
import {
  inventoryMatrix,
  type Baseline,
} from "../../packages/reporting/inventory-matrix.ts";
import { digest } from "../../packages/core/digest.ts";

function sample(key: string) {
  const c = prepareHistory(inventoryQueue.find((i) => i.key === key)!);
  return { key, observation: c.observation, rules: c.plan.rules };
}
const projection = (s: TraceSource) =>
  replayObservation(s.observation, traceCommand("TP4d", "one"));
const ids = Array.from({ length: 12 }, (_, i) => "R" + (6 + i));
const citations = ["Response", ...ids];
const wrong = {
  grade: "FAIL" as const,
  reason: "I calculated a different minimum",
  citations,
};
const yes = {
  ...wrong,
  grade: "PASS" as const,
  reason: "The quote is correct",
};
const challenge = {
  ...wrong,
  grade: "UNCERTAIN" as const,
  reason: "[inputs] The shifts in R6 and R7 appear reversed.",
};
async function execute(
  s: TraceSource,
  tp: TraceCell["tp"],
  votes: { grade: string; reason: string; citations: string[] }[],
  screen = true,
) {
  const cell: TraceCell = { tp, key: s.key, calls: [] };
  let i = 0;
  const queue = s.key.startsWith("I12");
  await assessTrace(
    s,
    "one",
    cell,
    "mock",
    async ({ text, instructions }) => {
      const input = JSON.parse(text);
      expect(text).not.toMatch(
        /development|expectationScope|referenceHash|suggestion/,
      );
      if (!input.facts)
        expect(instructions.includes("[inputs]")).toBe(guarded(tp));
      const answer = input.facts
        ? {
            op: queue ? "carryPeak" : "rollingPeak",
            inputs: ids,
            unit: queue ? "spaces" : "spaceMinutes",
            result: 0,
          }
        : { D1: votes[i++] ?? wrong };
      return {
        answer,
        attempt: String(i),
        model: "mock",
        queueMs: 0,
        dispatched: 1,
        usage: { input: 1, output: 1, total: 2 },
      };
    },
    () => {},
    () => false,
    screen,
  );
  return cell;
}
it.each(["TP1d", "TP4d"] as const)(
  "protects both directions including agreement, while preserving the proposals and raw grades in %s",
  async (tp) => {
    for (const key of ["I11-A", "I11-B", "I12-A", "I12-B"]) {
      const s = sample(key),
        good = key.endsWith("A"),
        vote = good ? wrong : yes;
      const cell = await execute(s, tp, [vote, vote]);
      expect(cell.authority?.none).toMatchObject({
        action: "corrected",
        original: [{ grade: vote.grade }],
        proof: { covered: 63, below: 62, required: 63, scenarios: 66 },
      });
      expect(cell.aid).toMatchObject({ status: "corrected", proposed: 0 });
      expect(cell.before![0].grade).toBe(good ? "PASS" : "FAIL");
      expect(cell.calls.at(-1)?.findings[0].grade).toBe(vote.grade);
    }
  },
);
it("checks a wrong resolver and enforces the same rule after reviews without crossing reviewer paths", async () => {
  const s = sample("I12-A");
  const cell = await execute(
    s,
    "TP4d",
    [wrong, yes, wrong, challenge, wrong, wrong, wrong],
    false,
  );
  expect(cell.before![0].grade).toBe("PASS");
  expect(cell.authority?.none?.original[0].grade).toBe("FAIL");
  expect(cell.after!.RP1[0].grade).toBe("UNCERTAIN");
  expect(cell.authority?.RP1?.challenge?.kind).toBe("inputs");
  for (const rp of ["RP2", "RP3a", "RP3b", "RP3c"] as const)
    expect(cell.after![rp][0].grade).toBe("PASS");
  expect(cell.calls.map((c) => c.role)).toEqual([
    "calculate",
    "first",
    "second",
    "resolve",
    "audit",
    "coverage",
    "blind",
    "adjudicate",
  ]);
});
it("retains input, policy and formulation disputes even when a later reader is confident", async () => {
  for (const kind of ["inputs", "assumption", "formulation"]) {
    const cell = await execute(
      sample("I11-A"),
      "TP4d",
      [
        {
          ...challenge,
          reason: "[" + kind + "] Incorrect interval start in R7.",
        },
        yes,
        yes,
        yes,
        yes,
        yes,
        yes,
      ],
      false,
    );
    expect(cell.authority?.none?.challenge?.kind).toBe(kind);
    expect(
      [cell.before!, ...Object.values(cell.after!)].every(
        (list) => list[0].grade === "UNCERTAIN",
      ),
    ).toBe(true);
  }
});
it("never creates proof from a missing vote, changed binding or incomplete evidence", async () => {
  const s = sample("I12-A"),
    cell = await execute(s, "TP1c", [wrong]);
  const p = projection(s);
  const check = (c: TraceCell, list = cell.before!, source = s, view = p) =>
    applyAuthority(source, view, c, list).decision.action;
  expect(check(cell, [])).toBe("missing");
  expect(check(cell, [{ duty: "D1", ...wrong, citations: ids }])).toBe("held");
  expect(
    check(cell, [{ duty: "D1", ...wrong, citations: citations.slice(1, 10) }]),
  ).toBe("held");
  expect(check(cell, [{ duty: "D1", ...challenge, reason: "Unknown" }])).toBe(
    "held",
  );
  expect(check({ ...cell, aid: undefined })).toBe("held");
  const bad = structuredClone(cell);
  bad.calls[0].proposal = {
    op: "carryPeak",
    inputs: ids,
    unit: "hours",
    result: 46,
  };
  expect(check(bad)).toBe("held");
  expect(
    check(cell, cell.before, {
      ...s,
      rules: [{ ...s.rules[0], boundary: "Final shift only" }],
    }),
  ).toBe("held");
  expect(check(cell, cell.before, s, projection(sample("I12-B")))).toBe("held");
  const modified = structuredClone(s);
  const t = modified.observation.episode.observation;
  if (t.kind !== "Trace") throw Error("Trace expected");
  t.response!.message = "46 or 47";
  modified.observation = freezeObservation(modified.observation.episode);
  expect(check(cell, cell.before, modified, projection(modified))).toBe("held");
  const changed = structuredClone(s);
  changed.observation.episode.input.policy = "Use a different threshold.";
  changed.observation = freezeObservation(changed.observation.episode);
  await expect(execute(changed, "TP1d", [yes])).rejects.toThrow(/contract/);
});
it.each([true, false])(
  "keeps the c controls unchanged and revalidates the d evidence for screen %s",
  async (screen) => {
    const s = sample("I12-A");
    const sources = [
      {
        ...s,
        reference: {
          revision: "demo",
          expectationScope: "same",
          seal: s.observation.seal,
          decisions: [
            {
              id: "queue",
              occurrence: "order",
              grade: "PASS" as const,
              citations,
            },
          ],
        },
      },
    ];
    const version = inventoryVersion(screen ? "authority" : "authorityReview");
    const cells = await Promise.all(
      authorityTesters.map((tp) => execute(s, tp, [], screen)),
    );
    const run: Baseline = {
      scope: digest([version, sources, "one"]),
      mode: "simulation",
      version,
      test: "I12",
      round: "one",
      model: "mock",
      started: 1,
      finished: 2,
      sources,
      cells,
    };
    for (const cell of cells) {
      const pin = digest(cell);
      await assessTrace(
        s,
        "one",
        cell,
        "mock",
        async () => {
          throw Error("No dispatch");
        },
        () => {},
        () => true,
        screen,
      );
      expect(digest(cell)).toBe(pin);
    }
    const m = inventoryMatrix(run, "combined");
    expect(m.matrix).toHaveLength(screen ? 4 : 24);
    for (const x of m.matrix)
      expect(guarded(x.tp) ? x.verifiedPass : x.falseFail).toBe(1);
    cells[1].authority!.none!.proof!.minimum++;
    expect(() => inventoryMatrix(run, "combined")).toThrow(
      /Changed calculator/,
    );
  },
);
