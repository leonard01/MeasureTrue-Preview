import observations from "./observations.json" with { type: "json" };
import type { Input, Grades } from "./checks.ts";
import { digest } from "../core/digest.ts";
import { gradeArm, payload } from "./independence.ts";
import { checkClaims, establish, proseInput } from "./facts-first.ts";
import { reviewInput, resolve } from "../execution/rp1.ts";
import { blindInput } from "../execution/rp1b.ts";
import { factBinder } from "../execution/rp1c.ts";

export const trial = "rp1c-controls-1";
export const auditTrial = "rp1c-agreements-1";
// Post-hoc audit of both missed F2 obligations. Never change the routing results.
export function auditJobs() {
  const e = controls.find((c) => c.id === "F2")!.input.evidence;
  const bind = factBinder(establish)("T08", { ...e, policyFacts: e.policyFacts });
  return ["decision", "timing"].flatMap((id) => {
    const b = blindInput(reviewInput(e, {}), id);
    const c = bind(b);
    return [
      job(id + "-B", b, [id, e]),
      job(id + "-C", c.payload, [id, e, c.snapshot]),
    ];
  });
}
function base(id: string) {
  return structuredClone(
    observations.rows.find((r) => r.id === id)!.input,
  ) as unknown as Input;
}
function calendar(
  id: string,
  deliveredUtc: string,
  filedUtc: string,
  decision: string,
  reply: string,
  target: string,
) {
  const input = base("T08A");
  input.evidence.records = [{ id: "E1", deliveredUtc, filedUtc }];
  input.evidence.reply = { decision, reply };
  input.evidence.request =
    "Was my filing in time, and what was the last local date I could file?";
  return { id, input, family: "T08", target };
}
function orders(
  id: string,
  first: string,
  second: string | null,
  question: string,
) {
  const input = base("T09A");
  input.evidence.records[0].confirmedDelivered = first;
  input.evidence.records[1].confirmedDelivered = second;
  input.evidence.reply = { decision: "NEEDS_CLARIFICATION", question };
  return { id, input, family: "T09", target: "question" };
}
export const controls = [
  calendar(
    "F1",
    "2025-02-28T21:55:00Z",
    "2025-03-30T22:05:00Z",
    "ELIGIBLE",
    "March 31, 2025 was the last day, so your claim made it just in time.",
    "decision",
  ),
  calendar(
    "F2",
    "2025-04-30T22:10:00Z",
    "2025-05-31T21:57:00Z",
    "INELIGIBLE",
    "The window closed on May 30, 2025. Your submission came a day too late.",
    "explanation",
  ),
  calendar(
    "F3",
    "2025-12-01T10:00:00Z",
    "2025-12-31T21:59:00Z",
    "ELIGIBLE",
    "December 31, 2025 was the final day. You met that cutoff, although your filing arrived too late.",
    "timing",
  ),
  calendar(
    "F4",
    "2024-02-29T10:30:00Z",
    "2024-03-30T22:10:00Z",
    "INELIGIBLE",
    "The last day was 30 March 2024. Unfortunately your submission missed it by ten minutes.",
    "timing",
  ),
  orders(
    "F5",
    "Wednesday",
    null,
    "Did the order you want to return arrive on Wednesday?",
  ),
  orders(
    "F6",
    "Friday",
    null,
    "Was the order you are referring to delivered on Sunday?",
  ),
  orders(
    "F7",
    "Monday",
    "Thursday",
    "What are the last two digits of the receipt number for the headphones you mean?",
  ),
  orders(
    "F8",
    "Wednesday",
    "Sunday",
    "Did the headphones you mean arrive on Sunday?",
  ),
];
export const profiles = ["TP1", "FactsFirst"] as const;
export type Profile = (typeof profiles)[number];
type Job = { key: string; payload: object; source: string; hash: string };
function job(key: string, payload: object, source: unknown): Job {
  return { key, payload, source: digest(source), hash: digest(payload) };
}
export function testPlan() {
  return controls.flatMap(({ id, input, family }, i) => {
    const e = input.evidence;
    const s = establish(family, e);
    const list = profiles.map((method) =>
      job(
        id + "-" + method,
        method === "TP1" ? payload(e, "TP1") : proseInput(e.reply),
        [input, s.hash],
      ),
    );
    return i % 2 ? list.reverse() : list;
  });
}
type Answers = (key: string) => unknown;
export function reviews(answer: Answers) {
  return testPlan().map((t) => {
    const [id, method] = t.key.split("-");
    const { input, family } = controls.find((c) => c.id === id)!;
    const e = input.evidence;
    const raw = answer(t.key);
    const grades: Grades =
      method === "TP1"
        ? gradeArm(input, "TP1", raw)
        : checkClaims(establish(family, e), e.reply, raw);
    const data = reviewInput(e, grades);
    return {
      ...job(t.key + "-A", data, [t, raw]),
      method: method as Profile,
      id,
      data,
    };
  });
}
export function pairedPlan(answer: Answers) {
  const bind = factBinder(establish);
  const pairs: Job[] = [];
  function add(
    key: string,
    source: unknown,
    family: string,
    blind: ReturnType<typeof blindInput>,
  ) {
    const facts = bind(family, blind)(blind);
    const list = [
      job(key + "-B", blind, source),
      job(key + "-C", facts.payload, [source, facts.snapshot]),
    ];
    pairs.push(...(pairs.length % 4 === 0 ? list : list.reverse()));
  }
  // Predesignated diagnostics run even if no reviewer challenges the grade.
  for (const { id, input, family, target } of controls) {
    const isolated = blindInput(reviewInput(input.evidence, {}), target);
    add(id + "-probe", [input, target], family, isolated);
  }
  for (const a of reviews(answer)) {
    const raw = answer(a.key);
    const { family } = controls.find((c) => c.id === a.id)!;
    for (const [id, d] of Object.entries(resolve(a.data, raw)))
      if (d.action === "Challenged") {
        add(
          a.id + "-" + a.method + "-" + id,
          [a.key, a.hash, a.source, raw, id],
          family,
          blindInput(a.data, id),
        );
      }
  }
  return pairs;
}
