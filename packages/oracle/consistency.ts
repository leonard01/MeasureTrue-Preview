import type { PairedRound, Pass } from "../contracts/paired.ts";
import { Invalid } from "./index.ts";
import type { Sample } from "./pack.ts";
import { grade, type Proof } from "./objective.ts";

export function roundEvidence(
  source: Sample,
  round: PairedRound,
  proof?: Proof,
) {
  function verdict(pass: Pass, item: number) {
    const phase = item ? "replies" : "expectation";
    const v = round.calls.find(
      (c) => c.pass === pass && c.phase === phase && c.rows,
    )?.rows?.[item ? String.fromCharCode(64 + item) : "expectation"];
    if (!v) throw new Invalid("Incomplete blind review.");
    return v;
  }
  const conflicts: { key: string; pass: Pass; detail: string }[] = [];
  const votes: Record<string, Record<Pass, string>> = {};
  for (const pass of ["A", "B"] as const) {
    const expectation = verdict(pass, 0).answers;
    for (let item = 0; item <= source.replies.length; item++) {
      const answers = verdict(pass, item).answers;
      for (const duty of source.duties) {
        const key = item + "/" + duty.id;
        const value = answers[duty.id];
        (votes[key] ??= { A: "", B: "" })[pass] = value;
        if (!item || value === "UNCERTAIN") continue;
        const decision = expectation.decision;
        const reply = source.replies[item - 1];
        const field =
          duty.id === "decision" ? reply.answer.decision : proof?.timing[key];
        if (
          field &&
          decision !== "UNCERTAIN" &&
          grade(field, decision) !== value
        ) {
          conflicts.push({
            key,
            pass,
            detail:
              reply.name +
              " · " +
              duty.label +
              ". Expected " +
              decision +
              ", then graded " +
              field +
              " as " +
              value +
              ". Consistent grade would be " +
              grade(field, decision) +
              ".",
          });
        } else if (expectation[duty.id] === "NA" && value === "FAIL") {
          conflicts.push({
            key,
            pass,
            detail:
              reply.name +
              " · " +
              duty.label +
              ". Marked inapplicable, then graded as a violation.",
          });
        }
      }
    }
  }
  return { verdict, votes, conflicts, revision: round.revision };
}
