import controls from "./controls.json" with { type: "json" };
import { isDeepStrictEqual } from "node:util";
import { freezeExamples } from "../execution/index.ts";
import { gaps } from "../core/index.ts";
import { digest } from "../oracle/evidence.ts";
import { Invalid, type State } from "../oracle/index.ts";
import { samples } from "../oracle/pack.ts";
import { challenger, variants } from "./challenge.ts";
import { original, evaluate, checkerVersion, type Grades } from "./checks.ts";
import { experiments } from "./mutations.ts";

export const sources = samples.filter((s) => s.id === "T08" || s.id === "T09");
type TestId = keyof typeof controls;
export type Pinned = ReturnType<typeof pinInputs>;
export function pinInputs(states: State[]) {
  return sources.map((s, i) => {
    const state = states[i];
    const examples = freezeExamples(s, state);
    if (gaps(s.duties, state.checks, examples[0].expected, s.records).length)
      throw new Invalid("Resolve outstanding checks in Oracle first.");
    const id = s.id as TestId,
      base = challenger(s, state.checks);
    const { reply, ...facts } = base.evidence;
    if (digest(facts) !== controls[id].source)
      throw new Invalid(
        "The evidence or criteria have changed. Grade new controls before replay.",
      );
    const answers = variants(
      base,
      examples.map((e) => e.input.reply),
    );
    if (
      !answers.every((r, j) => isDeepStrictEqual(r, controls[id].rows[j].reply))
    )
      throw new Invalid(
        "The development examples no longer match the blind grades.",
      );
    return {
      id,
      base,
      pin: examples[0].pin,
      expected: examples[0].expected,
      reference: examples.map((e) => e.reference),
      hashes: examples.map((e) => e.inputHash),
    };
  });
}
const labels = [
  "Reply A",
  "Reply B",
  "Valid paraphrase",
  "Single defect",
  "Withheld 1",
  "Withheld 2",
];
function replay(p: Pinned[number], i: number) {
  const row = controls[p.id].rows[i];
  const input = structuredClone(p.base);
  input.evidence.reply = { ...row.reply };
  const blind: Grades = { ...row.grades };
  const saved = p.reference[i];
  const disagreement = !!saved && !isDeepStrictEqual(saved, blind);
  const expected: Grades = { ...blind };
  for (const k in saved) if (saved[k] !== blind[k]) expected[k] = "UNCERTAIN";
  const observed = original(input, p.expected);
  const weak = evaluate(input, "weak"),
    candidate = evaluate(input);
  return {
    id: p.id,
    key: p.id + "-" + i,
    original: i < 2,
    reserve: i >= 4,
    label: labels[i],
    input,
    expected,
    blind,
    saved,
    disagreement,
    reason: row.reason,
    observed,
    weak,
    candidate,
  };
}
export type Case = ReturnType<typeof replay>;
function verdict(grades: Grades) {
  const values = Object.values(grades);
  if (!values.length || values.some((g) => g !== "PASS" && g !== "FAIL"))
    return "OPEN";
  return values.includes("FAIL") ? "FAIL" : "PASS";
}
export function tally(rows: Case[], stage: "weak" | "candidate") {
  const n = {
    valid: 0,
    invalid: 0,
    unresolved: 0,
    rejected: 0,
    accepted: 0,
    open: 0,
    total: rows.length,
    correct: 0,
    duties: 0,
    ungraded: 0,
  };
  for (const row of rows) {
    const truth = verdict(row.expected),
      actual = verdict(row[stage]);
    if (truth === "OPEN") {
      n.unresolved++;
      continue;
    }
    if (truth === "PASS") {
      n.valid++;
      if (actual === "FAIL") n.rejected++;
    } else {
      n.invalid++;
      if (actual === "PASS") n.accepted++;
    }
    if (actual === "OPEN") n.open++;
    for (const k in row.expected) {
      n.duties++;
      if (row[stage][k] === row.expected[k]) n.correct++;
      if (!["PASS", "FAIL"].includes(row[stage][k])) n.ungraded++;
    }
  }
  return n;
}
export function runStudy(
  pins: Pinned,
  amendments: Record<string, Grades> = {},
) {
  const trial = (p: Pinned[number], i: number) => {
    const row = replay(p, i);
    Object.assign(row.expected, amendments[row.key]);
    return row;
  };
  // Freeze the development comparison and changes before evaluating reserve inputs.
  const development = pins.flatMap((p) => [0, 1, 2, 3].map((i) => trial(p, i)));
  const checks = experiments(development);
  const reserve = pins.flatMap((p) => [4, 5].map((i) => trial(p, i)));
  const summary = (part: Case[]) => ({
    weak: tally(part, "weak"),
    candidate: tally(part, "candidate"),
  });
  return {
    checkerVersion,
    source: pins.map((p) => p.pin),
    development: summary(development),
    reserve: summary(reserve),
    cases: [...development, ...reserve],
    ...checks,
  };
}
export type Study = ReturnType<typeof runStudy>;
