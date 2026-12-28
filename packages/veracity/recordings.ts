// Archived benchmark calls are an offline transport. They have no live fallback.
import observations from "./observations.json" with { type: "json" };
import facts from "./facts-first-data.json" with { type: "json" };
import a from "./rp1-observations.json" with { type: "json" };
import b from "./rp1b-observations.json" with { type: "json" };
import c from "./rp1c-observations.json" with { type: "json" };
import d from "./rp1d-observations.json" with { type: "json" };
import fresh from "./rp1c-fresh.json" with { type: "json" };
import reference from "./rp1c-key.json" with { type: "json" };
import { digest } from "../core/digest.ts";
import type { Suite, TP } from "../contracts/profiles.ts";
import type { Item, Task } from "../execution/plan.ts";
import type { Grade } from "../execution/index.ts";
import { controls } from "./rp1c-controls.ts";
import { establish } from "./facts-first.ts";
import { payload } from "./independence.ts";
import { savedRP1d } from "./rp1d-comparison.ts";
import { requestKey } from "../execution/rp1.ts";
import { blindKey } from "../execution/rp1b.ts";
import { factKey } from "../execution/rp1c.ts";
import { requestKey as fullKey } from "../execution/rp1d.ts";
import type { Dataset, Metric } from "./comparison.ts";
import type { Request } from "../execution/framework.ts";

const aliases: Record<TP, string> = {
  TP0: "Repair",
  TP1a: "TP1",
  TP1bExtract: "Extract",
  TP1bFacts: "FactsFirst",
  TP2: "Reviewed",
};
const data = observations as unknown as Dataset;
export function recordedItems(suite: Suite): Item[] {
  // Verify the original evidence, reference and observation chains, including
  // scoped approvals and synthetic controls. Do not consume prior summary scores.
  savedRP1d();
  const rows = [
    ...(suite === "fresh"
      ? []
      : data.rows.map((r) => ({
          id: r.id,
          family: r.id.slice(0, 3),
          input: r.input,
          expected: r.expected,
          original: true,
        }))),
    ...(suite === "original"
      ? []
      : controls.map((r) => ({
          ...r,
          expected: reference[r.id as keyof typeof reference].grades,
          original: false,
        }))),
  ];
  return rows.map(({ id, input, expected, family, original }) => {
    const e = input.evidence;
    const snapshot = establish(family, e);
    const pin = original
      ? observations.pins.find((p) => p.id === family)!
      : {
          id: family,
          pack: "synthetic-" + fresh.trial,
          revision: 1,
          version: 1,
        };
    return structuredClone({
      key: id,
      excludedConflicts: id === "T09A" ? ["question"] : [],
      pin,
      name: id,
      title: original ? "Original comparison" : "Synthetic control",
      input: e,
      inputHash: digest(e),
      check: input.checks.decision,
      expected: snapshot.facts.decision,
      reference: {
        ...expected,
        ...(id === "T09A" ? { question: "UNCERTAIN" } : {}),
      } as Record<string, Grade>,
    });
  });
}
function from(answer: unknown, metrics: Metric[]) {
  if (!metrics.length) throw Error("Missing recorded attempt");
  return {
    answer,
    metric: {
      calls: metrics.length,
      tokens: metrics.some((m) => m.tokens === null)
        ? null
        : metrics.reduce((n, m) => n + (m.tokens ?? 0), 0),
      queueMs: metrics.reduce((n, m) => n + m.queueMs, 0),
      elapsedMs: metrics.reduce((n, m) => n + m.elapsedMs, 0),
    },
    failure: metrics.some((m) => m.failed) ? "Recorded call failed" : undefined,
  };
}
export function readRecording(id: string, t: Task, input: Request) {
  const row = data.rows.find((r) => r.id === id);
  const prefix = (t.tp ? aliases[t.tp] + "-" : "") + id;
  const stage = t.stage;
  if (row && stage === "decision") {
    return {
      answer: undefined,
      metric: { calls: 0, tokens: 0, elapsedMs: row.repairMs, queueMs: 0 },
      failure: undefined,
    };
  }
  if (stage === "full") {
    const r = d.results.find((v) => v.key === id + "-" + t.criterion);
    if (!r || r.hash !== fullKey(input))
      throw Error("Changed blind review input");
    return from(r.answer, [r.metric]);
  }
  if (!row) {
    const method =
      stage === "assess"
        ? "TP1"
        : stage === "prose"
          ? "FactsFirst"
          : t.tp
            ? aliases[t.tp]
            : "";
    const suffix =
      stage === "review"
        ? "-A"
        : stage === "blind" || stage === "facts"
          ? "-" + t.criterion + "-" + (stage === "blind" ? "B" : "C")
          : "";
    const r = fresh.results.find((x) => x.key === id + "-" + method + suffix);
    if (!r || r.hash !== digest(input))
      throw Error("Missing or changed benchmark capture");
    return from(r.answer, [r.metric]);
  }
  if (stage === "prose") {
    const r = facts.rows.find((r) => r.id === id);
    if (!r || r.hash !== row.hash || r.request !== digest(input))
      throw Error("Changed prose input");
    return from(r.answer, [r.metric]);
  }
  if (stage === "assess" || stage === "extract" || stage === "audit") {
    const expected = payload(
      row.input.evidence,
      stage === "assess" ? "TP1" : stage === "extract" ? "Extract" : "Reviewed",
      row.stages.Extract.answer,
    );
    if (digest(input) !== digest(expected)) throw Error("Changed tester input");
    const r =
      row.stages[
        stage === "assess"
          ? "TP1"
          : stage === "extract"
            ? "Extract"
            : "Reviewed"
      ];
    return from(r.answer, r.calls);
  }
  if (stage === "review" && "verdict" in input) {
    const r = a.results.find((r) => r.key === prefix);
    if (!r || r.hash !== requestKey(input)) throw Error("Changed first review");
    return from(r.answer, [r.metric]);
  }
  if ((stage === "blind" || stage === "facts") && "criteria" in input) {
    const r = (stage === "blind" ? b : c).results.find(
      (r) => r.key === prefix + "-" + t.criterion,
    );
    if (!r || r.hash !== (stage === "blind" ? blindKey(input) : factKey(input)))
      throw Error("Changed conflict");
    return from(r.answer, [r.metric]);
  }
  throw Error("No matching recording");
}
