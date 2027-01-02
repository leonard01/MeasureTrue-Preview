import hosted from "./day30-live.json" with { type: "json" };
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import { history, type Batch } from "../execution/matrix.ts";
import {
  networks,
  prompts,
  reviewPrompts,
  workshopInstructions,
} from "../execution/networks.ts";
import { instructions } from "../execution/index.ts";
import { resources } from "./verification.ts";
import { elapsed, matrixReport } from "./matrix.ts";
import type { Series } from "../execution/series.ts";
import type { Study, Scope, Trial } from "./consistency.ts";

// Sanitised runs from MeasureTrue-Preview Actions 52532885647. This fixture has
// no prompts, raw answers, local approval IDs or authority to create a default.
export function day30Study(): Study {
  const first = hosted[0];
  if (
    hosted.length !== 5 ||
    new Set(hosted.map((t) => t.id)).size !== 5 ||
    hosted.some(
      (t) =>
        t.mode !== "live" ||
        t.scope !== first.scope ||
        t.network !== first.network,
    )
  )
    throw new Invalid("Inconsistent Day 30 recording.");
  return {
    id: "day30-live",
    status: "complete",
    mode: "live",
    rounds: 5,
    trials: hosted,
    tests: [
      {
        test: "Day 30",
        title: "Final-day refund",
        revision: 2,
        scope: first.scope,
        evidence: first.scope,
        approval: first.scope,
        network: first.network,
        model: "Not recorded",
        tools: "none",
        prompts: "Not recorded",
        scoring: "Hosted Day 30",
        profiles: Object.fromEntries(
          first.pairs.map((p) => [p.id, first.network]),
        ),
        replies: first.pairs[0].replies,
      },
    ],
  };
}

function scope(plan: Batch["plan"], policy?: Series["policy"]): Scope {
  const { source, cmd, model, graphs } = plan;
  const m = source.meta;
  const config = networks(cmd.mode, model, m.workshop);
  const known = [
    config.version,
    config.withFacts,
    config.expanded,
    digest(config.graphs.filter((g) => g.rp !== "RP3c")),
  ].includes(cmd.network);
  return {
    test: m.test,
    title: m.title,
    revision: m.pin.revision,
    scope: m.scope,
    evidence: m.evidence,
    approval: digest([m.pin, m.reference]),
    model,
    tools: policy?.tools ?? "none",
    scoring: policy?.scoring ?? "last-supported-assessment-v1",
    network: cmd.network,
    // Legacy runs only have a composite fingerprint. Never assign today's prompts to an unknown version.
    prompts: known
      ? digest([
          m.workshop ? workshopInstructions : instructions,
          prompts,
          ...(cmd.reviewers.some((r) => r.startsWith("RP3"))
            ? [reviewPrompts]
            : []),
        ])
      : "Unresolved protocol " + cmd.network,
    profiles: Object.fromEntries(graphs.map((g) => [g.id, g.version])),
    replies: source.items.map((v, i) => ({
      name: source.references[i].name,
      excluded: source.references[i].excluded,
      issues: 0,
      result: "Pending",
      checks: v.input.criteria.map((c) => ({
        id: c.id,
        reference: v.reference[c.id],
      })),
    })),
  };
}
function trial(b: Batch): Trial {
  const r = matrixReport(b);
  function testerWork(tp: string) {
    const events = r.events.filter(
      (e) =>
        e.tp === tp &&
        e.role !== "audit" &&
        e.role !== "coverage" &&
        e.role !== "blind" &&
        e.role !== "adjudicate" &&
        e.role !== "recheck",
    );
    const u = resources(events.map((e) => e.work));
    return {
      calls: u.calls,
      tokens: u.tokens,
      elapsedMs: r.cmd.mode === "simulation" ? u.stageMs : elapsed(events),
    };
  }
  return {
    id: b.id,
    status: r.status,
    tokens: r.usage.tokens,
    calls: r.usage.calls,
    pairs: r.pairs.map((p) => ({
      id: p.graph.id,
      testerWork: testerWork(p.graph.tp),
      reviewWork: resources(
        r.events
          .filter(
            (e) =>
              e.tp === p.graph.tp &&
              (e.role === p.graph.review ||
                (p.graph.wording && e.role === "recheck") ||
                (p.graph.review === "blind" && e.role === "adjudicate")),
          )
          .map((e) => e.work),
      ),
      qualified: p.qualified,
      elapsedMs: p.usage.elapsedMs,
      tokens: p.usage.tokens,
      cost: p.usage.cost,
      replies: p.replies.map((v, i) => {
        const { testing, reviews } = history(
          p.graph,
          i,
          r.events,
          b.plan.source.items[i].input,
        );
        return {
          name: v.name,
          excluded: v.excluded,
          issues: v.issues.length,
          result: v.result,
          testerFailure: testing.some((e) => !!e.failure),
          reviewFailure: reviews.some((e) => !!e.failure),
          checks: v.duties.map((d) => ({
            id: d.id,
            reference: d.reference,
            branches: p.graph.tp.startsWith("TP3")
              ? testing
                  .slice(0, 2)
                  .map((e) =>
                    e.failure || (!p.graph.validation && e.warnings.length)
                      ? undefined
                      : e.findings[d.id]?.grade,
                  )
              : undefined,
            resolved: testing.some((e) => e.role === "resolve"),
            tester: d.initial?.grade,
            review: d.final?.grade,
          })),
        };
      }),
    })),
  };
}
export function singleStudy(b: Batch): Study {
  return {
    id: b.id,
    status: b.status,
    mode: b.plan.cmd.mode,
    rounds: 1,
    tests: [scope(b.plan)],
    trials: [trial(b)],
  };
}
export async function batchStudy(
  s: Series,
  ids: string[],
  load: (index: number) => Promise<Batch>,
): Promise<Study> {
  const trials: Trial[] = [];
  for (const [i, id] of ids.entries()) {
    const b = await load(i);
    if (b.id !== id || b.hash !== digest(s.plans[i % s.plans.length]))
      throw new Invalid("Trial does not match the selected plan.");
    trials.push(trial(b));
  }
  return {
    id: s.id,
    status: s.status,
    rounds: s.cmd.rounds,
    mode: s.cmd.mode,
    tests: s.plans.map((p) => scope(p, s.policy)),
    trials,
  };
}
