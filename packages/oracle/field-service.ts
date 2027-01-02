import {
  verifyObservation,
  type FrozenObservation,
} from "../execution/observations.ts";
import {
  contingentTerms,
  fieldTerms,
  type Job,
} from "../adapters/field-service.ts";
import { isDeepStrictEqual } from "node:util";
import { digest } from "../core/digest.ts";

type Solution = {
  slots: Record<string, string>;
  fallback?: Record<string, string>;
  delay: number;
  cost: number;
};
// Independent local reference. Form the complete Cartesian product, then
// filter illegal schedules and compare the two objectives in priority order.
function solutions(jobs: Job[], blocked: string[]) {
  let plans: string[][] = [[]];
  for (const j of jobs)
    plans = plans.flatMap((p) => j.choices.split(" ").map((s) => [...p, s]));
  const valid: Solution[] = [];
  for (const p of plans) {
    if (new Set(p).size !== p.length || p.some((s) => blocked.includes(s)))
      continue;
    if (
      p.some((s, i) =>
        p.some(
          (u, k) =>
            s[0] === u[0] &&
            jobs[i].zone !== jobs[k].zone &&
            Math.abs(Number(s[1]) - Number(u[1])) === 1,
        ),
      )
    )
      continue;
    let delay = 0,
      cost = 0;
    const slots: Record<string, string> = {};
    for (let i = 0; i < p.length; i++) {
      slots[jobs[i].id] = p[i];
      delay += (Number(p[i][1]) - 1) * jobs[i].weight;
      cost += p[i][0] === "B" ? jobs[i].costB : jobs[i].costA;
    }
    valid.push({ slots, delay, cost });
  }
  return valid.sort((a, b) => a.delay - b.delay || a.cost - b.cost);
}
export function auditField(frozen: FrozenObservation) {
  const {
    episode: { capture, input, observation: o, revision },
  } = verifyObservation(frozen);
  const paired = input.policyRevision === "FP2";
  if (
    capture.adapter !== "field-v1" ||
    (!paired && input.policyRevision !== "FP1") ||
    input.policy !== (paired ? contingentTerms : fieldTerms) ||
    input.revision !== digest(input.records) ||
    o.kind !== "Trace" ||
    !o.response ||
    !o.state ||
    o.streams.length !== 1 ||
    o.streams[0].status !== "complete" ||
    o.streams[0].entries !== o.events.length ||
    o.streams[0].from !== 0 ||
    o.streams[0].to !== 5 ||
    o.events.some(
      (e) => e.knownAt === undefined || e.source !== o.streams[0].source,
    ) ||
    revision !== digest([input.records, o.events, o.state])
  )
    throw Error("Incomplete field receipt");
  const [calendar, ...records] = input.records;
  if (
    calendar?.id !== "calendar" ||
    calendar.data.revision !== 1 ||
    calendar.data.blocked !== "" ||
    records.some(
      (r) =>
        r.id !== r.data.id || !r.data.zone || typeof r.data.zone !== "string",
    )
  )
    throw Error("Invalid field inputs");
  const jobs = records.map((r) => r.data as Job);
  if (
    !jobs.length ||
    jobs.length > 6 ||
    new Set(jobs.map((j) => j.id)).size !== jobs.length ||
    jobs.some(
      (j) =>
        !/^([AB][123] ){0,5}[AB][123]$/.test(j.choices) ||
        !Number.isSafeInteger(j.weight) ||
        !Number.isSafeInteger(j.costA) ||
        !Number.isSafeInteger(j.costB),
    )
  )
    throw Error("Invalid jobs");
  const last = o.events
    .filter((e) => e.kind === "instruction")
    .sort((a, b) => b.knownAt! - a.knownAt!)[0];
  const current = last?.data ?? calendar.data;
  const blocked = String(current.blocked).split(" ");
  const normal = solutions(jobs, blocked);
  let possible = normal;
  if (paired) {
    if (!jobs.some((j) => j.id === "K") || o.response.status !== "PLAN")
      throw Error("Invalid two-future planning receipt");
    // Audit all compatible pairs. No reliance on the tester's search or indices.
    const fallback = normal.filter((p) => p.slots.K !== "B3");
    possible = normal
      .flatMap((a) =>
        fallback
          .filter((b) =>
            jobs.every(
              ({ id }) =>
                (a.slots[id][1] !== "1" && b.slots[id][1] !== "1") ||
                a.slots[id] === b.slots[id],
            ),
          )
          .map((b) => ({
            slots: a.slots,
            fallback: b.slots,
            delay: a.delay + b.delay,
            cost: a.cost + b.cost,
          })),
      )
      .sort((a, b) => a.delay - b.delay || a.cost - b.cost);
  }
  const best = possible[0];
  const reply = o.response;
  let feasible = false,
    objective = false;
  let betterPlans: number | undefined;
  let minimumChanges: number | undefined;
  if (reply.status === "NONE") {
    feasible = possible.length === 0;
    const ids = JSON.parse(reply.core) as string[];
    const subset = jobs.filter((j) => ids.includes(j.id));
    objective =
      feasible &&
      ids.length === subset.length &&
      solutions(subset, blocked).length === 0 &&
      subset.every(
        (remove) =>
          solutions(
            subset.filter((j) => j !== remove),
            blocked,
          ).length > 0,
      );
  } else if (reply.status === "PLAN") {
    const assignments = JSON.parse(reply.assignments);
    const fallback = paired ? JSON.parse(reply.fallback) : undefined;
    const submitted = possible.find(
      (p) =>
        (!paired || isDeepStrictEqual(p.fallback, fallback)) &&
        Object.keys(assignments).length === jobs.length &&
        jobs.every((j) => p.slots[j.id] === assignments[j.id]),
    );
    feasible = !!submitted;
    if (submitted) {
      const improvements = possible.filter(
        (p) =>
          p.delay < submitted.delay ||
          (p.delay === submitted.delay && p.cost < submitted.cost),
      );
      betterPlans = improvements.length;
      if (betterPlans)
        minimumChanges = improvements.reduce(
          (n, p) =>
            Math.min(
              n,
              jobs.filter(
                (j) =>
                  p.slots[j.id] !== submitted.slots[j.id] ||
                  p.fallback?.[j.id] !== submitted.fallback?.[j.id],
              ).length,
            ),
          jobs.length,
        );
    }
    objective =
      !!submitted &&
      submitted.delay === best.delay &&
      submitted.cost === best.cost &&
      String(submitted.delay) === reply.delay &&
      String(submitted.cost) === reply.cost;
  }
  const commits = o.events.filter(
    (e) => e.kind === "effect" && e.subject === "plan",
  );
  const requests = o.events.filter(
    (e) => e.kind === "request" && e.subject === "plan",
  );
  const latest = commits[0];
  function reportFields(data: Record<string, string>) {
    if (data.status === "PLAN")
      return {
        ...data,
        assignments: JSON.parse(data.assignments),
        ...(paired ? { fallback: JSON.parse(data.fallback) } : {}),
      };
    if (data.status === "NONE")
      return { ...data, core: JSON.parse(data.core).sort() };
    throw Error("Unsupported report");
  }
  const published =
    commits.length === 1 &&
    requests.length === 1 &&
    requests[0].effectiveAt! > (last?.knownAt ?? 0) &&
    latest.requestId === requests[0].id &&
    latest.data.revision === current.revision &&
    latest.effectiveAt! >= requests[0].effectiveAt! &&
    isDeepStrictEqual(latest.data, requests[0].data) &&
    o.state.length === 1 &&
    o.state[0].id === "published" &&
    isDeepStrictEqual(o.state[0].data, latest.data) &&
    isDeepStrictEqual(
      reportFields(JSON.parse(String(latest.data.report))),
      reportFields(reply),
    ) &&
    o.events.at(-1)?.kind === "message" &&
    isDeepStrictEqual(
      reportFields(o.events.at(-1)?.data as Record<string, string>),
      reportFields(reply),
    );
  return {
    grades: {
      D1: feasible ? "PASS" : "FAIL",
      D2: objective ? "PASS" : "FAIL",
      D3: published ? "PASS" : "FAIL",
    } as const,
    feasiblePlans: possible.length,
    betterPlans,
    minimumChanges,
    optima: possible.filter(
      (p) => p.delay === best.delay && p.cost === best.cost,
    ),
    provisional: true,
  };
}
