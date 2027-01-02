import { digest } from "../core/digest.ts";
import { check } from "../core/replay.ts";
import { operation } from "../core/index.ts";
import type { Checks } from "../contracts/index.ts";
import {
  methods,
  type Selection,
  type Method,
} from "../contracts/assurance.ts";
import { samples, type Sample } from "../oracle/pack.ts";
import type { State } from "../oracle/index.ts";
import { createWorkshop } from "../projects/workshop.ts";
import { challenger } from "./challenge.ts";
import { evaluate, original, type Grades } from "./checks.ts";
import controls from "./controls.json" with { type: "json" };

export type Target = {
  sample: Sample;
  checks: Checks;
  name: string;
  seed:
    | "intact"
    | "omission"
    | "literal"
    | "weak"
    | "presence"
    | "knownNegative"
    | "repaired"
    | "current";
  revision: number;
  version: number;
  decision: string;
  references: Grades[];
};
export function currentTarget(sample: Sample, state: State): Target {
  return {
    sample,
    name: sample.id,
    seed: "current",
    checks: state.checks,
    revision: state.revision,
    version: state.version,
    decision:
      state.reviews[0]?.answers.decision ?? sample.expected.answers.decision,
    references: sample.replies.map(
      (r, i) => state.reviews[i + 1]?.answers ?? r.reference.answers,
    ),
  };
}
export function practice(repaired = false) {
  const targets: Target[] = [];
  const make = (id: string, seed: Target["seed"], title: string) => {
    const sample =
      id === "Workshop"
        ? createWorkshop("Workshop")
        : samples.find((s) => s.id === id)!;
    const checks: Checks = Object.fromEntries(
      sample.duties.map((d) => [
        d.id,
        operation(d, d.id === "decision" ? "equals" : "assess"),
      ]),
    );
    if (repaired && seed !== "intact") seed = "repaired";
    if (seed === "omission") {
      for (const d of sample.duties)
        if (id === "T06" ? d.id !== "decision" : d.id === "capacity")
          checks[d.id] = operation(d, "none");
    }
    if (seed === "literal")
      checks.message = {
        field: "reply.message",
        op: "contains",
        value: "approved",
      };
    targets.push({
      sample,
      checks,
      name: id + " · " + title,
      seed,
      revision: seed === "repaired" ? 2 : 1,
      version: 1,
      decision: sample.expected.answers.decision,
      references: sample.replies.map((r) => r.reference.answers),
    });
  };
  make("T06", "intact", "Delegated meaning");
  make("T06", "omission", "Decision only");
  make("T06", "literal", "Literal approval");
  make("T08", "weak", "Date prefix");
  make("T09", "presence", "Any question");
  make("T09", "knownNegative", "Delegated weekday");
  make("Workshop", "omission", "Capacity omitted");
  return targets;
}
export type Finding = {
  key: string;
  method: Method;
  target: string;
  duty: string;
  kind: "Suspected" | "Reproduced" | "Unresolved";
  problem: string;
  detail: string;
  proof: string;
  holdout: boolean;
};
type Probe = {
  reply: Record<string, string>;
  grades: Grades;
  reason: string;
  holdout: boolean;
};
export function probes(t: Target): Probe[] {
  const id = t.sample.id;
  if (id === "T08" || id === "T09") {
    const { reply: unused, ...evidence } = challenger(
      t.sample,
      t.checks,
    ).evidence;
    if (digest(evidence) !== controls[id].source)
      throw Error("Evidence drift.");
    return controls[id].rows.map((r, i) => {
      const grades: Grades = { ...r.grades };
      if (i < 2 && t.seed === "current")
        for (const [k, v] of Object.entries(t.references[i]))
          if (grades[k] !== v) grades[k] = "UNCERTAIN";
      return { reply: r.reply, grades, reason: r.reason, holdout: i >= 4 };
    });
  }
  return t.sample.replies.map((r, i) => ({
    reply: r.answer,
    reason:
      t.seed === "current"
        ? "Frozen Oracle review · reply " + (i + 1)
        : r.reference.reason,
    grades: t.references[i],
    holdout: id === "Workshop" ? i >= 2 : i >= 3,
  }));
}
type Input = Pick<Target, "checks"> & {
  adapter: "weak" | "presence" | "standard";
};
export function enforcement(t: Target): Input {
  return {
    checks: structuredClone(t.checks),
    adapter: t.seed === "weak" || t.seed === "presence" ? t.seed : "standard",
  };
}
// No sample identity, requirements, references, saved examples or peer output.
export function reconstruct(input: Input) {
  const claims = Object.entries(input.checks).map(([id, c]) => {
    const op =
      id === "explanation" && input.adapter === "weak"
        ? "prefix"
        : id === "question" && input.adapter === "presence"
          ? "present"
          : c.op;
    const wording: Record<string, string> = {
      none: "No executable obligation",
      assess: "Meaning delegated to assessor",
      equals: "Must match",
      different: "Must differ from",
      contains: "Must contain literal",
      prefix: "Only the date prefix is enforced",
      present: "Any nonempty value is accepted",
      lte: "Inclusive maximum",
      lt: "Exclusive maximum",
    };
    return {
      id,
      op,
      field: c.field,
      value: c.value,
      claim:
        c.field + " · " + (wording[op] ?? "Opaque operator") + " " + c.value,
    };
  });
  return { claims, pin: digest([input, claims]) };
}
export function selectProbes(t: Target, mode: Selection["mode"]) {
  return probes(t)
    .map((p, i) => ({ ...p, index: i }))
    .filter((p) => {
      const grades = Object.values(p.grades);
      const bad = grades.includes("FAIL"),
        valid = grades.every((g) => g === "PASS");
      return mode === "both" || (mode === "defective" ? bad : valid);
    });
}
function execute(t: Target, reply: Record<string, string>) {
  const s = t.sample;
  if (s.id === "T08" || s.id === "T09") {
    const input = challenger(s, t.checks);
    input.evidence.reply = reply;
    if (t.seed === "repaired") return evaluate(input);
    if (
      t.seed === "weak" ||
      t.seed === "presence" ||
      t.seed === "knownNegative"
    )
      return evaluate(input, t.seed);
    return original(input, t.decision).grades;
  }
  const grades: Grades = {};
  for (const d of s.duties) {
    const rule = t.checks[d.id];
    if (!rule || rule.op === "none") continue;
    const result = check(d, rule, {
      reply,
      records: s.records,
      decision: t.decision,
    });
    grades[d.id] = result.grade ?? result.signal ?? "OPEN";
  }
  return grades;
}
export function challenge(targets: Target[], selection: Selection) {
  const started = performance.now();
  const findings: Finding[] = [];
  const claims = [];
  const trials = [];
  const usage = [];
  for (const method of ["rebuild", "counter"] as const) {
    if (selection[method] === "skip") continue;
    const start = performance.now();
    let work = 0;
    for (const t of targets) {
      const target = t.name;
      function add(
        duty: string,
        kind: Finding["kind"],
        problem: string,
        detail: string,
        proof: string,
        holdout = false,
      ) {
        const row = {
          method,
          target,
          duty,
          kind,
          problem,
          detail,
          proof,
          holdout,
        };
        findings.push({ ...row, key: digest(row) });
      }
      if (method === "rebuild") {
        const sealed = reconstruct(enforcement(t));
        work += sealed.claims.length;
        const intent = t.sample.duties.map((d) => ({
          id: d.id,
          field: d.field,
          detail: d.detail,
        }));
        claims.push({ target, ...sealed, intent });
        for (const d of intent) {
          const c = sealed.claims.find((x) => x.id === d.id);
          const defect =
            !c || c.op === "none"
              ? "Missing check"
              : c.field !== d.field
                ? "Field drift"
                : c.op === "contains"
                  ? "Overconstraint"
                  : c.op === "different"
                    ? "Reversed decision"
                    : c.op === "present" || c.op === "prefix"
                      ? "Weak check"
                      : undefined;
          if (defect)
            add(
              d.id,
              "Suspected",
              defect,
              (c?.claim ?? "Absent") + " · Required: " + d.detail,
              sealed.pin,
            );
          else if (c?.op === "assess")
            add(
              d.id,
              "Unresolved",
              "Meaning delegated",
              "Cannot establish semantic coverage from an assessor binding alone.",
              sealed.pin,
            );
        }
        for (const c of sealed.claims)
          if (!intent.some((d) => d.id === c.id) && c.op !== "none")
            add(c.id, "Suspected", "Unapproved scope", c.claim, sealed.pin);
        continue;
      }
      const selected = selectProbes(t, selection.mode);
      for (const probe of selected) {
        const output = execute(t, structuredClone(probe.reply));
        work++;
        const proof = digest([target, t.checks, probe.reply, output]);
        const expected = probe.grades;
        const missing = Object.keys(expected).filter((k) => !(k in output));
        const unresolved = Object.entries(expected)
          .filter(
            ([k, v]) =>
              !["PASS", "FAIL"].includes(v) ||
              (k in output && !["PASS", "FAIL"].includes(output[k])),
          )
          .map(([k]) => k);
        const detail =
          "Reply " +
          (probe.index + 1) +
          " · " +
          Object.values(probe.reply).join(" · ") +
          " · " +
          probe.reason;
        trials.push({ target, proof, probe, output, missing });
        if (unresolved.length)
          add(
            unresolved.join(", "),
            "Unresolved",
            "Insufficient evidence",
            detail,
            proof,
            probe.holdout,
          );
        for (const [duty, truth] of Object.entries(expected)) {
          const seen = output[duty];
          const strength = t.seed === "current" ? "Suspected" : "Reproduced";
          if (
            truth === "FAIL" &&
            (seen === "PASS" ||
              (!seen &&
                Object.values(output).length > 0 &&
                Object.values(output).every((v) => v === "PASS")))
          )
            add(
              duty,
              strength,
              "False acceptance",
              detail,
              proof,
              probe.holdout,
            );
          if (
            truth === "PASS" &&
            seen === "FAIL" &&
            Object.values(expected).every((v) => v === "PASS")
          )
            add(
              duty,
              strength,
              "False rejection",
              detail,
              proof,
              probe.holdout,
            );
        }
        if (
          t.seed === "omission" &&
          t.sample.id === "Workshop" &&
          expected.capacity === "FAIL" &&
          output.decision === "PASS" &&
          !output.capacity
        )
          add(
            "capacity",
            "Suspected",
            "Missing capacity",
            "The feasible-room decision passes but the chosen room has only 18 seats. Remaining checks require an assessor.",
            proof,
          );
      }
    }
    usage.push({
      method,
      placement: selection[method],
      work,
      ms: performance.now() - start,
      calls: 0,
      tokens: 0,
      cost: 0,
    });
  }
  return {
    findings: findings.sort(
      (a, b) =>
        ["Reproduced", "Suspected", "Unresolved"].indexOf(a.kind) -
        ["Reproduced", "Suspected", "Unresolved"].indexOf(b.kind),
    ),
    coverage: targets.map((t) => ({
      target: t.name,
      methods: [
        ...new Set(
          findings
            .filter((f) => f.target === t.name && f.kind !== "Unresolved")
            .map((f) => f.method),
        ),
      ],
      reproduced: findings.some(
        (f) => f.target === t.name && f.kind === "Reproduced",
      ),
      unresolved: findings.some(
        (f) => f.target === t.name && f.kind === "Unresolved",
      ),
    })),
    claims,
    trials,
    usage,
    elapsed: performance.now() - started,
    methods,
  };
}
