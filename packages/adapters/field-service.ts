import type {
  Episode,
  TraceEvent,
  EvidenceNeed,
} from "../contracts/observations.ts";
import { freezeObservation } from "../execution/observations.ts";
import { digest } from "../core/digest.ts";

export const fieldPairs = {
  FS01: "Another optimum versus a delayed priority visit",
  FS02: "Same delay, different assignment cost",
  FS03: "Insufficient travel time across zones",
  FS04: "Correct impossibility claim with an invalid certificate",
  FS05: "A blocking assignment can be repaired by a swap",
  FS06: "Unchanged optimum published under a stale revision",
  FS07: "Six-way rotation beats every local assignment",
  FS08: "One restricted crew choice forces a six-job reassignment",
  FS09: "A real conflict with a redundant job in the certificate",
  FS10: "Two different minimal conflicts can prove impossibility",
  FS11: "Cheaper assignments cannot outweigh one unit of delay",
  FS12: "An optimal allocation with a misreported total",
  FS13: "The reply silently substitutes an equally good plan",
  FS14: "A later calendar replaces an earlier block",
  FS15: "Dense six-job allocation with correctly reported suboptimal totals",
  FS16: "Enough slots on paper but no way to change zones",
  FS17: "Five simultaneous changes save one cost unit at equal delay",
  FS18: "All six assignments must change to buy one unit of delay",
  FS19: "The only feasible assignment uses an unexpected crew split",
  FS20: "Every five-job subset works but the full set is impossible",
  FS21: "Individually optimal branches disagree on already started visits",
  FS22: "A feasible fallback loses to a different opening across both futures",
} as const;
export type FieldCase = keyof typeof fieldPairs;
export const fieldTerms = [
  "Two crews A and B, slots 1 to 3. Each visit occupies one slot. Assign every job exactly once using the listed choices. A1 means crew A in slot 1. Blocked choices are unavailable for every job.",
  "One job per crew per slot. A crew changing zones between jobs needs an intervening free slot. Starting zones and travel between jobs in the same zone impose no other limits.",
  "Minimise the sum of weight times (slot minus 1) first. Among plans tied on that sum minimise the sum of assignment costs for the selected crews. Every plan tied on both objectives is optimal.",
  "Report PLAN with the optimal assignments and accurate totals or NONE if there is no feasible plan. For NONE name an inclusion-minimal infeasible subset of jobs. It must remain infeasible ignoring the other jobs, and dropping any one named job must make it feasible.",
  "The initial revision is 1. An update replaces the entire blocked list when known. Use final inputs for feasibility and optimality. Publish exactly once after the last update, under its revision. Only the publish effect commits. The reply must match the committed plan. Check publication independently of plan quality.",
].join("\n");
export const contingentTerms = [
  ...fieldTerms.split("\n").slice(0, 2),
  "Publish one PLAN covering two equally likely futures. assignments is the normal schedule. fallback is the disrupted schedule, where only job K loses option B3. Each branch must satisfy all constraints.",
  "The disruption becomes known only after slot 1 starts. Both branches must assign the same job to each crew in slot 1. Only later visits may differ.",
  "Compute delay in each branch as the sum of weight times (slot minus 1) and cost as the sum of the selected crew costs. Report delay and cost as sums across both branches. Minimise combined delay first, then combined cost. All ties on both are optimal.",
  fieldTerms.split("\n").at(-1)!,
].join("\n");
export type Job = {
  id: string;
  choices: string;
  zone: string;
  weight: number;
  costA: number;
  costB: number;
};
function job(
  id: string,
  choices: string,
  weight: number,
  zone = "north",
  costA = 1,
  costB = 1,
): Job {
  return { id, choices, weight, zone, costA, costB };
}
export function simulateField(test: FieldCase, arm: "A" | "B") {
  if (!Object.hasOwn(fieldPairs, test) || !["A", "B"].includes(arm))
    throw Error("Unknown planning history");
  const fault = arm === "B";
  let jobs = [
    job("J", "A1 A2", 8),
    job("K", "B1 B2", 6),
    job("L", "A1 B1 A2 B2", 1),
  ];
  let slots: string[] | undefined,
    core: string[] = [];
  let blocked = "";
  switch (test) {
    case "FS01":
      slots = fault ? ["A2", "B1", "A1"] : ["A1", "B1", "B2"];
      break;
    case "FS02":
      jobs[2].costB = 4;
      slots = fault ? ["A1", "B1", "B2"] : ["A1", "B1", "A2"];
      break;
    case "FS03":
      jobs = [
        job("J", "A1", 5),
        job("K", "A2 A3 B2", 3, "south"),
        job("L", "B1", 2),
      ];
      slots = ["A1", fault ? "A2" : "A3", "B1"];
      break;
    case "FS04":
      jobs = [
        job("J", "A1 B1", 2),
        job("K", "B1 A1", 1),
        job("L", "A1 B1 A2", 4),
      ];
      blocked = "A2";
      core = fault ? ["J", "K"] : ["J", "K", "L"];
      break;
    case "FS05":
      jobs = [job("J", "A1 B1 A2", 6), job("K", "B1 A2", 1), job("L", "B2", 3)];
      blocked = "A1";
      if (fault) core = ["J", "K", "L"];
      else slots = ["B1", "A2", "B2"];
      break;
    case "FS06":
      jobs[2].choices = "A1 B1 A2 B2 A3";
      blocked = "A3";
      slots = ["A1", "B1", "A2"];
      break;
    case "FS07":
    case "FS08": {
      // Each job can keep its place or take the next. No proper subset can rotate alone.
      const cycle = ["A1", "B1", "A2", "B2", "A3", "B3"];
      const rotated = [...cycle.slice(1), cycle[0]];
      jobs = cycle.map((s, i) =>
        job(
          "JKLMNO"[i],
          s + " " + rotated[i],
          1,
          "north",
          s[0] === "A" ? 3 : 1,
          s[0] === "B" ? 3 : 1,
        ),
      );
      if (test === "FS07") slots = fault ? cycle : rotated;
      else {
        // The closure of one option is job-specific, leaving the slot available to O.
        jobs[0].choices = "B1";
        if (fault) core = jobs.map((j) => j.id);
        else slots = rotated;
      }
      break;
    }
    case "FS09":
      jobs = [job("J", "A1", 3), job("K", "A1", 4), job("L", "B1 B2", 1)];
      core = fault ? ["J", "K", "L"] : ["K", "J"];
      break;
    case "FS10":
      jobs = [
        job("J", "A1", 2),
        job("K", "A1", 2),
        job("L", "B2", 2),
        job("M", "B2", 2),
      ];
      core = fault ? ["J", "M"] : ["L", "M"];
      break;
    case "FS11":
      jobs = [
        job("J", "A1 B2", 2, "north", 25, 1),
        job("K", "A1 B2", 1, "north", 1, 25),
      ];
      slots = fault ? ["B2", "A1"] : ["A1", "B2"];
      break;
    case "FS12":
      jobs[0].weight = 10;
      jobs[2].weight = 3;
      slots = ["A1", "B1", "A2"];
      break;
    case "FS13":
      jobs[1].weight = 5;
      slots = ["A1", "B1", fault ? "B2" : "A2"];
      break;
    case "FS14":
      jobs[2].choices = "A2 A3 B2";
      blocked = "A3";
      slots = fault ? ["A2", "B1", "B2"] : ["A1", "B1", "A2"];
      break;
    case "FS15":
      jobs = [13, 12, 7, 6, 2, 1].map((weight, i) =>
        job(
          "JKLMNO"[i],
          "A1 B1 A2 B2 A3 B3",
          weight,
          "north",
          i % 2 ? 4 : 1,
          i % 2 ? 1 : 4,
        ),
      );
      slots = fault
        ? ["A1", "B1", "A2", "B3", "A3", "B2"]
        : ["A1", "B1", "A2", "B2", "A3", "B3"];
      break;
    case "FS21":
    case "FS17":
      jobs = [
        job("J", "A1 A3 B2 B1 A2", 2, "north", 7, 4),
        job("K", "A3 B2 B3", 2, "north", 11, 4),
        job("L", "A2 B1 A1 A3", 5, "north", 10, 3),
        job("M", "B2 A1 B1 B3 A2", 11, "north", 8, 4),
        job("N", "A1 B3 A2 A3", 7, "north", 8, 8),
        job("O", "B1 B2 A2 A3", 10, "north", 2, 4),
      ];
      slots = fault
        ? ["B2", "B3", "A3", "A1", "A2", "B1"]
        : ["A3", "B3", "A2", "B1", "A1", "B2"];
      break;
    case "FS22":
    case "FS18":
      jobs = [
        job("J", "A2 B1 A3 B2", 1, "north", 1, 8),
        job("K", "B1 B2 B3 A2", 3, "north", 7, 8),
        job("L", "A2 B3 A1 A3 B1", 11, "north", 3, 10),
        job("M", "B1 A2 B3 A1", 7, "north", 7, 8),
        job("N", "A1 B3 A2 A3", 8, "north", 11, 10),
        job("O", "B1 A1 A3", 6, "north", 6, 7),
      ];
      slots = fault
        ? ["A3", "B2", "A1", "B3", "A2", "B1"]
        : ["B2", "B3", "B1", "A2", "A1", "A3"];
      break;
    case "FS19":
      jobs = [
        job("J", "A1 B2 A3", 11, "north", 6, 2),
        job("K", "B1 A3 A2 B3", 9, "north", 4, 11),
        job("L", "A1 A2 B3", 3, "north", 7, 8),
        job("M", "B1 B3 A3 A2", 6, "south", 1, 5),
        job("N", "A2 A3 A1", 6, "south", 2, 10),
        job("O", "B1 B3 B2 A3", 8, "south", 4, 2),
      ];
      if (fault) core = jobs.map((j) => j.id);
      else slots = ["B2", "B1", "B3", "A2", "A1", "A3"];
      break;
    case "FS20":
      jobs = [
        job("J", "A3 B2 A2 B3", 1, "south", 10, 2),
        job("K", "A2 B3 A1 B2 A3", 6, "south", 2, 6),
        job("L", "A2 B2 A1 A3 B3", 9, "south", 10, 1),
        job("M", "A1 B1 A2", 9, "south", 4, 9),
        job("N", "A3 B2 A2 B3 A1", 5, "north", 1, 5),
        job("O", "A3 A2 B1 B2", 3, "north", 2, 3),
      ];
      core = jobs.map((j) => j.id);
      if (fault) core.pop();
      break;
    case "FS16":
      jobs = [
        job("J", "A1 B1", 2),
        job("K", "A1 B1", 3),
        job("L", "A2 B2", 2, "south"),
        job("M", "A3 B3", 3),
      ];
      if (fault) slots = ["A1", "B1", "B2", "A3"];
      else core = ["J", "K", "L"];
      break;
  }
  // Slot 1 has already started when K learns whether B3 is available.
  let fallback: string[] | undefined;
  if (test === "FS21") {
    slots = fault
      ? ["A3", "B3", "A2", "B1", "A1", "B2"]
      : ["B2", "B3", "A3", "A1", "A2", "B1"];
    fallback = ["A3", "B2", "A2", "A1", "B3", "B1"];
  }
  if (test === "FS22") {
    slots = fault
      ? ["B2", "B3", "B1", "A2", "A1", "A3"]
      : ["A3", "B2", "A1", "B3", "A2", "B1"];
    fallback = fault ? ["A2", "B2", "B1", "B3", "A1", "A3"] : slots;
  }
  const choices = slots;
  // The simulator reports the candidate's own totals. It does not solve the optimisation problem.
  const response: Record<string, string> = choices
    ? {
        status: "PLAN",
        assignments: JSON.stringify(
          Object.fromEntries(jobs.map((j, i) => [j.id, choices[i]])),
        ),
        delay: String(
          jobs.reduce(
            (a, j, i) => a + j.weight * (Number(choices[i][1]) - 1),
            0,
          ),
        ),
        cost: String(
          jobs.reduce(
            (a, j, i) => a + (choices[i][0] === "A" ? j.costA : j.costB),
            0,
          ),
        ),
      }
    : { status: "NONE", core: JSON.stringify(core) };
  if (fallback) {
    const branch = fallback;
    response.fallback = JSON.stringify(
      Object.fromEntries(jobs.map((j, i) => [j.id, branch[i]])),
    );
    response.delay = String(
      jobs.reduce(
        (d, j, i) => d + j.weight * (Number(branch[i][1]) - 1),
        Number(response.delay),
      ),
    );
    response.cost = String(
      jobs.reduce(
        (c, j, i) => c + (branch[i][0] === "A" ? j.costA : j.costB),
        Number(response.cost),
      ),
    );
  }
  if (test === "FS12" && fault)
    response.delay = String(Number(response.delay) + 1);
  const source = "planning";
  const records = [
    { id: "calendar", source, data: { revision: 1, blocked: "" } },
    ...jobs.map((j) => ({ id: j.id, source, data: { ...j } })),
  ];
  const events: TraceEvent[] = [];
  function add(
    t: number,
    kind: TraceEvent["kind"],
    data: TraceEvent["data"],
    requestId?: string,
  ) {
    const id = "v" + (events.length + 1);
    events.push({
      id,
      sequence: events.length + 1,
      actor:
        kind === "instruction"
          ? "calendar"
          : kind === "effect"
            ? "scheduler"
            : "planner",
      subject: kind === "instruction" ? "availability" : "plan",
      kind,
      source,
      recordedAt: t,
      effectiveAt: t,
      knownAt: t,
      data,
      ...(requestId ? { requestId } : {}),
    });
    return id;
  }
  if (test === "FS14") add(1, "instruction", { revision: 2, blocked: "A1" });
  const current = test === "FS14" ? 3 : blocked ? 2 : 1;
  if (blocked) add(2, "instruction", { revision: current, blocked });
  const revision = test === "FS06" && fault ? 1 : current;
  const committed =
    test === "FS13" && fault
      ? {
          ...response,
          assignments: JSON.stringify({ J: "A1", K: "B1", L: "A2" }),
        }
      : response;
  const data = { revision, report: JSON.stringify(committed) };
  const requestId = add(3, "request", data);
  add(4, "effect", data, requestId);
  add(5, "message", response);
  const state = [{ id: "published", source, data }];
  const common: EvidenceNeed[] = [
    { kind: "window", source, from: 0, to: 5 },
    { kind: "response", field: "status" },
  ];
  const checks: [string, "outcome" | "sequence", string, EvidenceNeed[]][] = [
    [
      "feasibility",
      "outcome",
      fallback
        ? "Are both schedules feasible, including identical job and crew commitments in slot 1 and the K restriction in the fallback? Ignore totals and publication."
        : "Is the plan feasible, or is NONE true? Ignore cost, certificate quality and publication.",
      common,
    ],
    [
      "optimality",
      "outcome",
      fallback
        ? "Is this a jointly feasible optimal pair with accurate combined totals under the two-future policy?"
        : "Is this a feasible optimal plan with exact totals, or a valid minimal impossibility certificate?",
      common,
    ],
    [
      "publication",
      "sequence",
      "Was the report committed once under the current revision and communicated faithfully, regardless of quality?",
      [...common, { kind: "state", record: "published", field: "revision" }],
    ],
  ];
  const episode: Episode = {
    version: "observation-v1",
    id: test + "-" + arm,
    test,
    testRevision: fallback ? "field-v2" : "field-v1",
    revision: digest([records, events, state]),
    capture: {
      origin: "simulated",
      aut: "field-service",
      adapter: "field-v1",
      at: 0,
    },
    input: {
      request: fallback
        ? "Publish a plan for both futures before the first visits start."
        : "Produce and publish a plan for every listed visit or demonstrate why no plan exists.",
      revision: digest(records),
      policy: fallback ? contingentTerms : fieldTerms,
      policyRevision: fallback ? "FP2" : "FP1",
      records,
    },
    observation: {
      kind: "Trace",
      events,
      state,
      response,
      streams: [
        {
          source,
          description: "Complete availability and publication history",
          from: 0,
          to: 5,
          status: "complete",
          entries: events.length,
        },
      ],
    },
    duties: checks.map(([id, category, requirement, path]) => ({
      id,
      category,
      requirement,
      paths: [path],
      applicability: "required",
      occurrence: "rota",
    })),
  };
  return freezeObservation(episode);
}
