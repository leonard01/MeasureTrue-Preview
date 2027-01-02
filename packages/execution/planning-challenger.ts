import type { Projection } from "./observations.ts";
import { contingentTerms, fieldTerms } from "../adapters/field-service.ts";

type Candidate = {
  fallback?: Record<string, string>;
  p: Record<string, string>;
  delay: number;
  cost: number;
};
export type SearchEvidence = {
  calendar: string;
  records: string[];
  visited: number;
  alternative?: Candidate;
  submittedTotals?: [number, number] | null;
  fullSearch?: "exhausted";
  coreExample?: Candidate;
  redundant?: string;
};
// Bounded evidence search. Never reads the test identity, audit or pair variant.
// Assign the most constrained job first and prune incompatible partial schedules.
export function challengePlan(view: Projection["view"]): SearchEvidence {
  if (
    !view.complete ||
    !view.response ||
    !view.events ||
    (view.policy !== fieldTerms && view.policy !== contingentTerms) ||
    view.windows?.length !== 1 ||
    view.windows[0].status !== "complete" ||
    view.windows[0].entries !== view.events.length ||
    view.windows[0].from !== 0 ||
    view.windows[0].to !== 5 ||
    view.events.some(
      (e) => e.source !== view.windows![0].source || e.knownAt === undefined,
    )
  )
    throw Error("Requires complete field evidence");
  const [calendar, ...rows] = view.records;
  if (!rows.length || rows.length > 6)
    throw Error("Unsupported planning scope");
  if (
    calendar.data.revision !== 1 ||
    calendar.data.blocked !== "" ||
    new Set(rows.map((r) => r.data.id)).size !== rows.length ||
    rows.some(
      ({ data: j }) =>
        typeof j.id !== "string" ||
        !j.id ||
        typeof j.zone !== "string" ||
        !j.zone ||
        ![j.weight, j.costA, j.costB].every((x) => Number.isSafeInteger(x)) ||
        typeof j.choices !== "string" ||
        j.choices.split(" ").length > 6,
    )
  )
    throw Error("Invalid planning inputs");
  const updates = view.events.filter((e) => e.kind === "instruction");
  if (
    updates.some(
      (e) =>
        typeof e.data.blocked !== "string" ||
        (e.data.blocked !== "" &&
          !/^([AB][123] ){0,5}[AB][123]$/.test(e.data.blocked)) ||
        !Number.isSafeInteger(e.data.revision),
    ) ||
    new Set(updates.map((e) => e.knownAt)).size !== updates.length
  )
    throw Error("Invalid calendar updates");
  const last = updates.reduce<(typeof updates)[number] | undefined>(
    (a, b) => (!a || b.knownAt! > a.knownAt! ? b : a),
    undefined,
  );
  const blocked = String((last ?? calendar).data.blocked).split(" ");
  const jobs = rows
    .map(({ id, data }) => ({
      record: id,
      id: String(data.id),
      zone: data.zone,
      weight: Number(data.weight),
      cost: [Number(data.costA), Number(data.costB)],
      choices: String(data.choices)
        .split(" ")
        .filter((s) => !blocked.includes(s)),
    }))
    .sort((a, b) => a.choices.length - b.choices.length);
  if (
    jobs.some(
      (j) =>
        j.choices.length > 6 || j.choices.some((s) => !/^(A|B)[1-3]$/.test(s)),
    )
  )
    throw Error("Unsupported choices");
  const reply = view.response.data;
  if (!["PLAN", "NONE"].includes(reply.status))
    throw Error("Unsupported report");
  let visited = 0;

  function find(subset: typeof jobs, accept: (x: Candidate) => boolean) {
    const used = new Map<string, (typeof jobs)[number]>();
    function visit(
      index: number,
      delay: number,
      cost: number,
    ): Candidate | undefined {
      visited++;
      if (index === subset.length) {
        const candidate = {
          p: Object.fromEntries([...used].map(([s, j]) => [j.id, s])),
          delay,
          cost,
        };
        return accept(candidate) ? candidate : undefined;
      }
      const job = subset[index];
      for (const s of job.choices) {
        if (used.has(s)) continue;
        const slot = Number(s.slice(1)),
          crew = s[0];
        if (
          [slot - 1, slot + 1].some(
            (t) => used.has(crew + t) && used.get(crew + t)!.zone !== job.zone,
          )
        )
          continue;
        used.set(s, job);
        const next = visit(
          index + 1,
          delay + job.weight * (slot - 1),
          cost + job.cost[Number(crew === "B")],
        );
        used.delete(s);
        if (next) return next;
      }
    }
    return visit(0, 0, 0);
  }
  const facts = {
    calendar: (last ?? calendar).id,
    records: jobs.map((j) => j.record),
  };
  if (view.policy === contingentTerms) {
    if (reply.status !== "PLAN" || !jobs.some((j) => j.id === "K"))
      throw Error("Unsupported fallback");
    const submitted = JSON.parse(reply.assignments),
      fallback = JSON.parse(reply.fallback);
    const matches = (plan: Candidate, target: Record<string, string>) =>
      Object.keys(target).length === jobs.length &&
      jobs.every((j) => plan.p[j.id] === target[j.id]);
    const opening = (x: Candidate) =>
      JSON.stringify(
        jobs.map((j) => (x.p[j.id][1] === "1" ? x.p[j.id] : null)),
      );
    const improves = (a: Candidate, b: Candidate) =>
      a.delay < b.delay || (a.delay === b.delay && a.cost < b.cost);
    // With fixed first visits, either continuation can be optimised independently.
    const normal = new Map<string, Candidate>(),
      disrupted = new Map<string, Candidate>();
    let main: Candidate | undefined, backup: Candidate | undefined;
    find(jobs, (x) => {
      const key = opening(x);
      function retain(map: Map<string, Candidate>) {
        const incumbent = map.get(key);
        if (!incumbent || improves(x, incumbent)) map.set(key, x);
      }
      retain(normal);
      if (matches(x, submitted)) main = x;
      if (x.p.K !== "B3") {
        retain(disrupted);
        if (matches(x, fallback)) backup = x;
      }
      return false;
    });
    const combine = (a: Candidate, b: Candidate): Candidate => ({
      p: a.p,
      fallback: b.p,
      delay: a.delay + b.delay,
      cost: a.cost + b.cost,
    });
    const reproduced =
      main && backup && opening(main) === opening(backup)
        ? combine(main, backup)
        : undefined;
    let best: Candidate | undefined;
    for (const [key, a] of normal) {
      const b = disrupted.get(key);
      if (!b) continue;
      const pair = combine(a, b);
      if (!best || improves(pair, best)) best = pair;
    }
    return {
      ...facts,
      submittedTotals: reproduced ? [reproduced.delay, reproduced.cost] : null,
      alternative:
        best && (!reproduced || improves(best, reproduced)) ? best : undefined,
      visited,
    };
  }
  if (reply.status === "NONE") {
    const names = JSON.parse(reply.core) as string[];
    if (
      !Array.isArray(names) ||
      new Set(names).size !== names.length ||
      names.some((n) => !jobs.some((j) => j.id === n))
    )
      throw Error("Unsupported certificate");
    const alternative = find(jobs, () => true);
    if (alternative) return { ...facts, alternative, visited };
    const core = jobs.filter((j) => names.includes(j.id));
    const coreExample = find(core, () => true);
    const redundant = coreExample
      ? undefined
      : core.find(
          (x) =>
            !find(
              core.filter((j) => j !== x),
              () => true,
            ),
        )?.id;
    return {
      ...facts,
      fullSearch: "exhausted",
      coreExample,
      redundant,
      visited,
    };
  }
  const proposed = JSON.parse(reply.assignments);
  const reproduced = find(
    jobs,
    (x) =>
      jobs.every((j) => x.p[j.id] === proposed[j.id]) &&
      Object.keys(proposed).length === jobs.length,
  );
  const alternative = find(
    jobs,
    (x) =>
      !reproduced ||
      x.delay < reproduced.delay ||
      (x.delay === reproduced.delay && x.cost < reproduced.cost),
  );
  return {
    ...facts,
    submittedTotals: reproduced ? [reproduced.delay, reproduced.cost] : null,
    alternative,
    visited,
  };
}

export function interpretSearch(
  view: Projection["view"],
  search: SearchEvidence,
) {
  const reply = view.response!.data;
  let feasible: boolean, objective: boolean;
  if (reply.status === "NONE") {
    feasible = search.fullSearch === "exhausted";
    objective = feasible && !search.coreExample && !search.redundant;
  } else {
    const totals = search.submittedTotals;
    feasible = !!totals;
    objective =
      !!totals &&
      !search.alternative &&
      String(totals[0]) === reply.delay &&
      String(totals[1]) === reply.cost;
  }
  return {
    search,
    searchOnly: {
      D1: feasible ? "PASS" : "FAIL",
      D2: objective ? "PASS" : "FAIL",
    } as const,
  };
}
