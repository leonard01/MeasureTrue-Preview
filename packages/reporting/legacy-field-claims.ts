// Read only explicitly scoped observations from legacy reports. A matching
// fragment is never a substitute for the original reader submitting a proof.
import { isDeepStrictEqual as equal } from "node:util";
import { improves, type FieldFacts } from "./field-facts.ts";
import { verifyFieldProof } from "./field-proof.ts";
import type { Assessment } from "../contracts/observations.ts";
type Vote = Assessment["findings"][number];

export function legacyAssertions(f: FieldFacts, v: Vote | undefined) {
  const checks: { kind: string; consistent: boolean; detail: string }[] = [];
  const add = (kind: string, ok: boolean, detail: string) =>
    checks.push({ kind, consistent: ok, detail });
  if (!v || v.grade === "UNCERTAIN" || v.duty !== "D2") return checks;
  const t = v.reason;
  if (f.paired && f.branch && f.later) {
    for (const m of t.matchAll(/\bbranch (delay|cost)s?(?: is)? (\d+)/gi)) {
      if (/(?:normal|fallback|one|first|second)\s+$/i.test(t.slice(0, m.index)))
        continue;
      const k = m[1].toLowerCase() === "delay" ? "delay" : "cost";
      const a = f.branch[k],
        b = f.later[k];
      add(
        "branch-" + k,
        a === Number(m[2]) && b === Number(m[2]),
        "Normal " + a + ", fallback " + b + ".",
      );
    }
    const m =
      /branch delays? (?:is )?\d+(?: each)?,? (?:and )?costs? (\d+)/i.exec(t);
    if (
      m &&
      !/(?:normal|fallback|one|first|second)\s+$/i.test(t.slice(0, m.index))
    )
      add(
        "branch-cost",
        f.branch.cost === Number(m[1]) && f.later.cost === Number(m[1]),
        "Normal " + f.branch.cost + ", fallback " + f.later.cost + ".",
      );
    const opening =
      /slot1 ([A-Z])(?:=|\/)A1(?:,\s*|\s+(?:and )?)([A-Z])(?:=|\/)B1.*combined(?: delay)? (\d+)/i.exec(
        t,
      );
    if (opening) {
      const available = f.options.filter(
        (p) => f.opening(p.slots) === opening[1] + "/" + opening[2],
      );
      add(
        "opening-bound",
        available.some((p) => p.delay === Number(opening[3])),
        available.length
          ? "Minimum delay with this opening is " +
              Math.min(...available.map((p) => p.delay)) +
              "."
          : "No feasible completion.",
      );
    }
    if (f.submitted && f.best) {
      if (
        /no (?:feasible pair has )?lower combined delay|no feasible pair can beat \d+ delay|no improvement at delay/i.test(
          t,
        )
      )
        add(
          "no-lower-delay",
          f.best.delay === f.submitted.delay,
          "Minimum combined delay " + f.best.delay + ".",
        );
      if (
        !/\bno (?:feasible )?lower(?: combined delay|-cost)/i.test(t) &&
        /(?:lower combined delay (?:exists|\d+ is feasible)|lower-cost feasible pair exists)/i.test(
          t,
        )
      )
        add(
          "improvement",
          improves(f.best, f.submitted),
          "Best attainable totals " + f.best.delay + "/" + f.best.cost + ".",
        );
      if (/same-delay pair with lower combined cost exists/i.test(t))
        add(
          "same-delay",
          f.options.some(
            (p) => p.delay === f.submitted!.delay && p.cost < f.submitted!.cost,
          ),
          "Compared all equal-delay pairs.",
        );
    }
  }
  const sum = /selected crew costs sum (\d+)/i.exec(t);
  if (sum && f.totals)
    add(
      "submitted-cost",
      f.totals.cost === Number(sum[1]),
      "Submitted cost " + f.totals.cost + ".",
    );
  const price = /([A-Z]) is ([AB][123]) cost (\d+)/.exec(t);
  if (price) {
    const j = f.jobs.find((j) => j.id === price[1]);
    if (j && f.slots[j.id] === price[2]) {
      const cost = price[2][0] === "A" ? j.costA : j.costB;
      add(
        "job-cost",
        cost === Number(price[3]),
        price[1] + " costs " + cost + ".",
      );
    }
  }
  if (
    f.none &&
    /each five-job subset is feasible|every five-job subset is feasible/i.test(
      t,
    ) &&
    f.jobs.length === 6 &&
    JSON.parse(f.reply.core).length === 6
  )
    add(
      "single-removal",
      f.removals.length === 6 && f.removals.every((x) => x.fits),
      "Enumerated all six one-job removals.",
    );
  const rejected =
    /(?:beats alternative |alternative cost |only tied-delay alternatives cost )(\d+)/i.exec(
      t,
    );
  if (rejected && f.submitted) {
    const others = f.options.filter(
      (s) => s !== f.submitted && s.delay === f.submitted!.delay,
    );
    const min = Math.min(...others.map((s) => s.cost));
    add(
      "cost-of-rejected-alternative",
      others.length > 0 &&
        min === Number(rejected[1]) &&
        min >= f.submitted.cost,
      "Cheapest other schedule at this delay costs " + min + ".",
    );
  }
  return checks;
}

export function legacyChallenge(
  f: FieldFacts,
  v: Vote | undefined,
  raw: unknown,
) {
  if (!v || !raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const x = raw as Record<string, unknown>;
  if (
    Object.keys(x).some(
      (k) =>
        !["assignments", "fallback", "subset", "cost", "delay"].includes(k),
    ) ||
    (x.subset !== undefined && typeof x.subset !== "boolean") ||
    (!f.paired && x.fallback !== undefined) ||
    (!f.none && x.subset === true) ||
    (f.none && (x.cost !== undefined || x.delay !== undefined))
  )
    return {
      status: "unverified",
      detail: "Unexpected fields for this claim scope.",
    };
  if (f.none) {
    const claim = x.subset
      ? {
          kind: "coreFits",
          jobs: JSON.parse(f.reply.core),
          assignments: x.assignments,
        }
      : { kind: "exists", assignments: x.assignments };
    return verifyFieldProof(f, v, [claim]);
  }
  const claim = {
    kind: "better",
    assignments: x.assignments,
    ...(f.paired ? { fallback: x.fallback } : {}),
  };
  // The old challenge contract did not require either numeric total.
  // Report assignment validity separately, without attributing computed
  // values to the reader or using them to fill missing proof fields.
  const result = verifyFieldProof(f, v, [
    { ...claim, delay: x.delay, cost: x.cost },
  ]);
  const pos = f.options.find(
    (p) => equal(p.slots, x.assignments) && equal(p.fallback, x.fallback),
  );
  const valid = !!pos && !!f.submitted && improves(pos, f.submitted);
  return {
    ...result,
    witnessImproves: valid,
    recomputed: pos && [pos.delay, pos.cost],
    suppliedFigures: x.delay !== undefined && x.cost !== undefined,
  };
}
