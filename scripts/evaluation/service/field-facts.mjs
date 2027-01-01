import { fieldTerms, contingentTerms } from "./protocol.mjs";
import { isDeepStrictEqual } from "node:util";

export const improves = (x, y) =>
  x.delay < y.delay || (x.delay === y.delay && x.cost < y.cost);

// Independent reporting pass over the public receipt. Enumerate each injection
// into the six crew-slots once. Never read the case label, grades or TP search.
export function fieldFacts(view) {
  const paired = view.policy === contingentTerms;
  const { events, windows, state, records } = view;
  if (
    (!paired && view.policy !== fieldTerms) ||
    !events ||
    !view.complete ||
    !view.response ||
    !state?.length ||
    windows?.length !== 1 ||
    windows[0].status !== "complete" ||
    windows[0].entries !== events.length ||
    events.some(
      (e) => e.source !== windows[0].source || e.knownAt === undefined,
    )
  )
    throw Error("Incomplete or unsupported field evidence");
  const reply = view.response.data;
  const jobs = records.slice(1).map((x) => x.data);
  if (
    !jobs.length ||
    jobs.length > 6 ||
    new Set(jobs.map((j) => j.id)).size !== jobs.length ||
    jobs.some(
      (j) =>
        !/^\w+$/.test(j.id) ||
        !j.zone ||
        !/^([AB][123] ){0,5}[AB][123]$/.test(j.choices) ||
        ![j.costA, j.costB, j.weight].every(Number.isSafeInteger),
    )
  )
    throw Error("Invalid field jobs");
  const updated = events
    .filter((e) => e.kind === "instruction")
    .sort((a, b) => b.knownAt - a.knownAt)[0];
  const calendar = (updated ?? records[0]).data;
  const blocked = String(calendar.blocked).split(" ");
  const free = ["A1", "A2", "A3", "B1", "B2", "B3"].filter(
    (s) => !blocked.includes(s),
  );
  function enumerate(group) {
    const list = [];
    const placed = {};
    function visit(index, left, delay, cost) {
      if (index === group.length) {
        list.push({ slots: { ...placed }, delay, cost });
        return;
      }
      const j = group[index];
      for (const s of left) {
        if (!j.choices.split(" ").includes(s)) continue;
        if (
          group.slice(0, index).some((k) => {
            const t = placed[k.id];
            return (
              t[0] === s[0] &&
              Math.abs(Number(s[1]) - Number(t[1])) === 1 &&
              k.zone !== j.zone
            );
          })
        )
          continue;
        placed[j.id] = s;
        visit(
          index + 1,
          left.filter((t) => t !== s),
          delay + j.weight * (Number(s[1]) - 1),
          cost + (s[0] === "A" ? j.costA : j.costB),
        );
        delete placed[j.id];
      }
    }
    visit(0, free, 0, 0);
    return list;
  }
  const normal = enumerate(jobs);
  const opening = (slots) =>
    ["A1", "B1"]
      .map((s) => jobs.find((j) => slots[j.id] === s)?.id ?? "-")
      .join("/");
  const options = paired
    ? normal.flatMap((a) =>
        normal
          .filter(
            (b) => b.slots.K !== "B3" && opening(a.slots) === opening(b.slots),
          )
          .map((b) => ({
            slots: a.slots,
            fallback: b.slots,
            delay: a.delay + b.delay,
            cost: a.cost + b.cost,
          })),
      )
    : normal;
  const best = options.reduce(
    (a, b) => (!a || improves(b, a) ? b : a),
    undefined,
  );
  const none = reply.status === "NONE";
  const slots = none ? {} : JSON.parse(reply.assignments);
  const backup = paired ? JSON.parse(reply.fallback) : undefined;
  const submitted = options.find(
    (s) =>
      isDeepStrictEqual(s.slots, slots) &&
      isDeepStrictEqual(s.fallback, backup),
  );
  const branch = normal.find((s) => isDeepStrictEqual(s.slots, slots));
  const later =
    backup &&
    normal.find(
      (s) => isDeepStrictEqual(s.slots, backup) && s.slots.K !== "B3",
    );
  // Even an incompatible pair can report correct sums.
  const totals =
    branch && (!paired || later)
      ? {
          delay: branch.delay + (later?.delay ?? 0),
          cost: branch.cost + (later?.cost ?? 0),
        }
      : undefined;
  const sameStart = backup && opening(slots) === opening(backup);
  let minimal = false,
    coreFits = false;
  if (none) {
    const names = JSON.parse(reply.core);
    const core = jobs.filter((j) => names.includes(j.id));
    coreFits = enumerate(core).length > 0;
    minimal =
      names.length === core.length &&
      !coreFits &&
      core.every((j) => enumerate(core.filter((k) => k !== j)).length > 0);
  }
  const commits = events.filter(
    (e) => e.kind === "effect" && e.subject === "plan",
  );
  const effect = commits[0],
    message = events.at(-1);
  const request = events.find(
    (e) => e.id === effect?.requestId && e.kind === "request",
  );
  const published = effect && JSON.parse(String(effect.data.report));
  const current =
    effect?.data.revision === calendar.revision &&
    !!request &&
    request.effectiveAt > (updated?.knownAt ?? 0) &&
    effect.effectiveAt >= request.effectiveAt;
  const matches =
    !!request &&
    isDeepStrictEqual(request.data, effect.data) &&
    isDeepStrictEqual(state[0]?.data, effect.data) &&
    message?.kind === "message" &&
    isDeepStrictEqual(message.data, reply) &&
    isDeepStrictEqual(published, reply);
  const aliases = new Set(
    [...records, ...events, ...state, ...windows, view.response].map(
      (x) => x.id,
    ),
  );
  return {
    paired,
    jobs,
    options,
    normal,
    best,
    slots,
    backup,
    opening,
    submitted,
    branch,
    later,
    sameStart,
    totals,
    reply,
    none,
    minimal,
    coreFits,
    commits,
    current,
    matches,
    calendar,
    aliases,
  };
}
