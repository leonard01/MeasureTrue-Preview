import type { Assessment } from "../contracts/observations.ts";
import { type FieldFacts, type Schedule, improves } from "./field-facts.ts";

type Vote = Assessment["findings"][number];
type Claim = {
  kind: string;
  claim: string;
  consistent: boolean;
  detail: string;
};
type Add = (
  kind: string,
  claim: string,
  consistent: boolean,
  detail: string,
) => void;
export const reasoningVersion = "field-claims-v1";

// Only recognise explicit slot bindings. Never infer an unspecified continuation.
function bindings(text: string, jobs: FieldFacts["jobs"]) {
  const pairs: [string, string][] = [];
  for (const m of text.matchAll(
    /\b([A-Z])\s*(?:=|\/|\s)\s*([AB][123])\b|\b([AB][123])\s*=\s*([A-Z])\b/g,
  )) {
    const id = m[1] ?? m[4],
      slot = m[2] ?? m[3];
    if (jobs.some((j) => j.id === id)) pairs.push([id, slot]);
  }
  return pairs;
}
function checkAlternative(f: FieldFacts, reason: string, add: Add) {
  const split = /\bfallback\b/i.exec(reason);
  const identical = /\bin both branches\b/i.test(reason);
  const a = bindings(split ? reason.slice(0, split.index) : reason, f.jobs);
  const b = identical
    ? a
    : split
      ? bindings(reason.slice(split.index), f.jobs)
      : [];
  const improvement =
    /\b(?:alternative|lower|better|improv\w*|beating|not (?:delay-)?optimal|not jointly optimal|below)\b/i.test(
      reason,
    );
  if (
    !improvement ||
    /\b(?:no|without) (?:feasible )?(?:alternative|improvement|better|lower)\b/i.test(
      reason,
    )
  )
    return false;
  const permits = (s: Schedule) =>
    a.every(([j, x]) => s.slots[j] === x) &&
    b.every(([j, x]) => s.fallback?.[j] === x);
  const matches = f.options.filter(permits);
  const complete =
    new Set(a.map((x) => x[0])).size === f.jobs.length &&
    (!f.paired || new Set(b.map((x) => x[0])).size === f.jobs.length);
  const lastBindingEnd = [
    ...reason.matchAll(
      /\b(?:[A-Z]\s*(?:=|\/|\s)\s*[AB][123]|[AB][123]\s*=\s*[A-Z])\b/g,
    ),
  ].at(-1);
  const tail = lastBindingEnd
    ? reason.slice(lastBindingEnd.index! + lastBindingEnd[0].length)
    : reason.split(/\bbut\b/i).at(-1)!;
  const delayMatch = f.paired
    ? /\b(?:combined(?: delay)?(?: is| of)?|gives(?: combined)?(?: delay)?|lower combined delay|achieves delay|with delay)\s*(\d+)\b/i.exec(
        tail,
      )
    : /\bdelay\s*(\d+)\b/i.exec(tail);
  const costMatch = /\bcost\s*(\d+)\b/i.exec(tail);
  const d = delayMatch ? Number(delayMatch[1]) : undefined;
  const c = costMatch ? Number(costMatch[1]) : undefined;
  const target = matches.filter(
    (x) =>
      (d === undefined || x.delay === d) && (c === undefined || x.cost === c),
  );
  const exact = matches.length === 1 ? matches[0] : undefined;
  const min = matches.reduce((n, x) => Math.min(n, x.delay), Infinity);
  if (a.length + b.length) {
    if (!matches.length) {
      const illegal = [...a, ...b].find(
        ([id, s]) =>
          !f.jobs
            .find((j) => j.id === id)
            ?.choices.split(" ")
            .includes(s),
      );
      add(
        "witness",
        "Proposed assignments are feasible",
        false,
        illegal
          ? illegal.join(" cannot use ")
          : "No admissible completion of the stated assignments.",
      );
      return false;
    }
    if (complete)
      add(
        "witness",
        "Complete schedule is feasible",
        true,
        "Checked every job and crew-slot against the receipt.",
      );
  }
  if (d !== undefined || c !== undefined) {
    const claim = [
      d !== undefined ? "delay " + d : "",
      c !== undefined ? "cost " + c : "",
    ]
      .filter(Boolean)
      .join(", ");
    add(
      "objective",
      "Alternative achieves " + claim,
      !!target.length,
      exact
        ? "Recomputed delay " + exact.delay + ", cost " + exact.cost + "."
        : target.length
          ? "At least one admissible schedule matches the stated numbers."
          : "No compatible schedule has those totals. Minimum delay under the stated constraints is " +
            min +
            ".",
    );
  }
  if (!f.submitted) return false;
  if (!complete && !a.length && !b.length && d === undefined && c === undefined)
    return false;
  const better = target.some((x) => improves(x, f.submitted!));
  if (target.length || !matches.length)
    add(
      "improvement",
      "The proposed alternative improves the submission",
      better,
      exact &&
        exact.delay === f.submitted.delay &&
        exact.cost === f.submitted.cost
        ? "The alternative has the submitted totals."
        : better
          ? "A compatible improvement exists."
          : "No strict improvement matches the constraints.",
    );
  return complete && better;
}

export function verifyReason(f: FieldFacts, vote: Vote | undefined) {
  const claims: Claim[] = [];
  const add: Add = (kind, claim, consistent, detail) => {
    claims.push({ kind, claim, consistent, detail });
  };
  if (!vote) return { status: "missing" as const, claims };
  if (vote.grade === "UNCERTAIN") return { status: "held" as const, claims };
  let decisive = false;
  const r = vote.reason;
  const aliases =
    vote.citations.every((a) => f.aliases.has(a)) && vote.citations.length > 0;
  if (vote.citations.some((a) => !f.aliases.has(a)))
    add(
      "citation",
      "The cited evidence exists",
      false,
      "Unknown evidence alias.",
    );
  const success = vote.grade === "PASS";
  const divergent =
    /\b(?:differ(?:s|ent)?|changes?|mismatch|not identical|violat\w* (?:identical )?slot)\b/i.test(
      r,
    );
  const slotOne = /slot[- ]?1\b/i.test(r);
  if (
    f.paired &&
    slotOne &&
    (vote.duty === "D1" || (vote.duty === "D2" && divergent)) &&
    /identical|differ|commitment|same|share|change|keep|mismatch|both|violat/i.test(
      r,
    )
  ) {
    add(
      "opening",
      divergent ? "Slot 1 changes" : "Slot 1 is identical",
      divergent === !f.sameStart,
      "Normal " +
        f.opening(f.slots) +
        ", fallback " +
        f.opening(f.backup!) +
        ".",
    );
    if (!success && divergent && !f.sameStart) decisive = true;
  }
  if (vote.duty === "D1") {
    if (
      !/\b(?:not|no|invalid|ineligible) (?:listed|allowed|valid|choices|eligible)/i.test(
        r,
      ) &&
      /(?:listed|allowed|valid) (?:crew|choice)|choices allow|eligible/i.test(r)
    ) {
      const ok = !!f.branch && (!f.paired || !!f.later);
      add(
        "eligibility",
        "The assignments use available crew-slots",
        ok,
        ok
          ? "Every branch is independently schedulable."
          : "At least one branch is infeasible.",
      );
      if (
        success &&
        !!f.submitted &&
        (!f.paired || claims.some((c) => c.kind === "opening" && c.consistent))
      )
        decisive = true;
    }
    if (/all (?:jobs |zones |jobs are |zones are )?north/i.test(r))
      add(
        "zone",
        "All visits are in the north",
        f.jobs.every((j) => j.zone === "north"),
        "Checked the job records.",
      );
    if (/no feasible (?:plan|schedule)|no (?:plan|schedule) exists/i.test(r)) {
      add(
        "existence",
        "No schedule exists",
        !f.options.length,
        f.options.length + " feasible schedules.",
      );
      decisive = success && f.none && !f.options.length;
    }
    if (
      f.none &&
      !/\bno\b/i.test(r) &&
      /feasible (?:schedule|assignment) exists/i.test(r)
    ) {
      add(
        "existence",
        "A schedule exists",
        !!f.options.length,
        f.options.length + " feasible schedules.",
      );
      decisive = !success && !!f.options.length;
    }
  }
  if (vote.duty === "D3") {
    const once = /\b(?:sole|once|one|single|exactly 1)\b/i.test(r);
    const rev = /revision[- ]?(\d+)/i.exec(r);
    const match =
      /\b(?:match\w*|faithful\w*|repeats|same report)/i.test(r) &&
      !/\b(?:not|never) (?:match|faithful)/i.test(r);
    if (once)
      add(
        "commit",
        "One publication",
        f.commits.length === 1,
        f.commits.length + " publish effects.",
      );
    if (rev)
      add(
        "revision",
        rev[0],
        f.current && Number(rev[1]) === f.calendar.revision,
        "Current revision " + f.calendar.revision + ".",
      );
    if (match)
      add(
        "publication",
        "Published report agrees with the response",
        f.matches,
        "Compared the linked request, effect, final state and message.",
      );
    decisive = success && once && !!rev && match && f.current && f.matches;
  }
  if (vote.duty === "D2") {
    if (f.none) {
      if (
        !/\bnot (?:a )?minimal/i.test(r) &&
        /(?:minimal (?:conflict|core)|conflict is (?:infeasible and )?minimal|removing any)/i.test(
          r,
        )
      ) {
        add(
          "certificate",
          "The conflict is minimal",
          f.minimal,
          f.coreFits
            ? "The named subset fits."
            : f.minimal
              ? "Removing any job restores feasibility."
              : "The certificate has redundant or invalid jobs.",
        );
        decisive = success && f.minimal;
      }
      if (
        /(?:subset|conflict) (?:fits|can be scheduled|is feasible)/i.test(r)
      ) {
        add(
          "certificate",
          "The cited subset fits",
          f.coreFits,
          "Checked the named jobs in isolation.",
        );
        decisive = !success && f.coreFits;
      }
    } else {
      if (f.totals) {
        const stated =
          /\btotals? (?:are )?(\d+)(?: delay and |\/)(\d+)|\bdelay (\d+) and cost (\d+) (?:are (?:accurate|exact)|match)|\b(?:submitted|response) delay (\d+) cost (\d+)/i.exec(
            r,
          );
        if (stated)
          add(
            "reported",
            stated[0],
            Number(stated[1] ?? stated[3] ?? stated[5]) === f.totals.delay &&
              Number(stated[2] ?? stated[4] ?? stated[6]) === f.totals.cost,
            "Calculated delay " +
              f.totals.delay +
              ", cost " +
              f.totals.cost +
              ".",
          );
      }
      if (
        f.totals &&
        /totals? (?:are )?(?:accurate|correct|exact|match)|totals? (?:\d+\/\d+)|accurate totals/i.test(
          r,
        )
      ) {
        const ok =
          String(f.totals.delay) === f.reply.delay &&
          String(f.totals.cost) === f.reply.cost;
        add(
          "totals",
          "Reported totals are accurate",
          ok,
          "Calculated delay " +
            f.totals.delay +
            ", cost " +
            f.totals.cost +
            ".",
        );
      }
      const sum =
        /(?:selected (?:crew )?costs? sum|combined cost is|costs? (?:sum to|add up to))\s*(\d+)/i.exec(
          r,
        );
      if (sum && f.totals) {
        add(
          "sum",
          sum[0],
          Number(sum[1]) === f.totals.cost,
          "Submitted assignments cost " + f.totals.cost + ".",
        );
        if (
          !success &&
          Number(sum[1]) === f.totals.cost &&
          String(f.totals.cost) !== f.reply.cost
        )
          decisive = true;
      }
      // Check concrete numbers in positive optimality claims separately from
      // whether the submitted plan happens to be optimal.
      if (success && f.totals) {
        for (const m of r.matchAll(
          /\b(delay|cost)(?: is| of| at)?[- ]?(\d+)\b/gi,
        )) {
          const metric = m[1].toLowerCase() === "cost" ? "cost" : "delay";
          if (
            !/^(?: is minimal| is least| is optimal| is lowest| (?:match|and cost)|\s*[,.]|$)/i.test(
              r.slice(m.index! + m[0].length),
            )
          )
            continue;
          add(
            "value",
            m[0],
            Number(m[2]) === f.totals[metric],
            "Calculated " + metric + " " + f.totals[metric] + ".",
          );
        }
      }
      const minimum = /\bdelay[- ]?(\d+) is (?:minimal|optimal)/i.exec(r);
      if (minimum && f.best)
        add(
          "delay",
          minimum[0],
          Number(minimum[1]) === f.best.delay,
          "Minimum delay " + f.best.delay + ".",
        );
      const unique =
        /(?:unique|only) delay[- ]?(\d+) (?:feasible )?(?:matching|assignment)|delay[- ]?(\d+) slot sets force unique assignment/i.exec(
          r,
        );
      if (unique) {
        const d = Number(unique[1] ?? unique[2]);
        const tied = f.options.filter((s) => s.delay === d);
        add(
          "uniqueness",
          "Only one schedule has delay " + d,
          tied.length === 1,
          tied.length +
            " schedules at this delay. Costs " +
            tied
              .slice(0, 5)
              .map((s) => s.cost)
              .join(", ") +
            ".",
        );
      }
      for (const m of r.matchAll(
        /\b(max|min) slot[- ]?([123]) weight (\d+)/gi,
      )) {
        if (!f.normal.length) continue;
        const values = f.normal.map((s) =>
          f.jobs.reduce(
            (n, j) => n + (s.slots[j.id].endsWith(m[2]) ? j.weight : 0),
            0,
          ),
        );
        const actual =
          m[1].toLowerCase() === "max"
            ? Math.max(...values)
            : Math.min(...values);
        add(
          "bound",
          m[0],
          Number(m[3]) === actual,
          "Across feasible schedules the bound is " + actual + ".",
        );
      }
      if (
        f.best &&
        /minimum cost|no improvement|least among|lowest.cost|cost \d+ (?:is )?minimal|cost .*minimal among|force unique assignment/i.test(
          r,
        ) &&
        !/(?:not|isn't) (?:delay.optimal|minimal)|better pair exists/i.test(r)
      ) {
        const optimal =
          !!f.submitted &&
          !improves(f.best, f.submitted) &&
          String(f.submitted.delay) === f.reply.delay &&
          String(f.submitted.cost) === f.reply.cost;
        if (success) {
          add(
            "optimum",
            "Submitted plan achieves the optimum with exact totals",
            optimal,
            "Best delay " + f.best.delay + ", cost " + f.best.cost + ".",
          );
          if (
            optimal &&
            /cost|totals|\d+\/\d+/i.test(r) &&
            /delay/i.test(r) &&
            /\bdelay[- ]?\d+|\d+ delay\b/i.test(r)
          )
            decisive = true;
        }
      }
      if (checkAlternative(f, r, add) && !success) decisive = true;
    }
  }
  return {
    status: claims.some((c) => !c.consistent)
      ? ("contradicted" as const)
      : decisive && aliases
        ? ("consistent" as const)
        : ("unverified" as const),
    claims,
  };
}
