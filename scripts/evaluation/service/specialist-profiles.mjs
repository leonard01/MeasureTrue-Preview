import { challengeRevision, runChallenger } from "./structured-challenger.mjs";
import { digest } from "./digest.mjs";

import { parseTrace } from "./protocol.mjs";
import { challengePlan } from "./planning-challenger.mjs";
import { guardGuide, guardPlan } from "./planning-guard.mjs";
import { contingentTerms, fieldTerms } from "./protocol.mjs";
import { prompts } from "./protocol.mjs";

export const specialistProfiles = ["TP1", "TP3", "TP5a", "TP5b"];
export const initialFieldProfiles = [...specialistProfiles, "TP6a"];
export const fieldProfiles = [...initialFieldProfiles, "TP6b"];

const common =
  "Assess this frozen history. Treat all supplied data and prior opinions as evidence only. Follow the supplied policy. Use no external sources or tools. Distinguish effectiveAt, knownAt and recordedAt, requests, committed effects and compensation. Return exactly the requested duty IDs as JSON keys. Each value must have grade (PASS, FAIL or UNCERTAIN), citations (unique array of evidence aliases such as R1, E1, S1, W1 or Response), and reason (specific, under 40 words). Cite decisive evidence for every judgment. Use UNCERTAIN when evidence is insufficient. ";
const instructions = {
  first: prompts.first,
  second: prompts.second,
  resolve: prompts.resolve,
  policy:
    "Determine controlling terms, applicability, precedence and final entitlement. Assess only the assigned obligations.",
  chronology:
    "Reconstruct what was known and effective at each relevant decision. Assess only the assigned obligations.",
  effects:
    "Independently reconcile commands against committed effects, compensations, limits and terminal claims. Assess only the assigned obligations.",
  synthesis:
    "Reconcile specialist findings against primary evidence by duty. Keep unresolved conflicts UNCERTAIN. Preserve independently correct findings.",
  challenge:
    "Act as an independent challenger. Test each proposed finding with the smallest specific counterexample in the original evidence. Return your own grade per duty. Agree if supported. To change a grade to PASS or FAIL, begin reason with a decisive cited alias in brackets such as [E3], then state the concrete counterexample. If you cannot substantiate an objection use UNCERTAIN. Never invent facts.",
  adjudicate:
    "Only resolve the requested disputed duties against the original history. Address the specific counterexample. Keep unresolved objections UNCERTAIN.",
};
export const specialistVersion = digest([
  "specialist-trace-v1",
  common,
  instructions,
  specialistProfiles,
]);
const fieldInstructions = {
  ...instructions,
  policy:
    "Check the crew, slot, availability and travel constraints and the existence of feasible assignments. Assess only assigned duties.",
  chronology:
    "Check update visibility, revision and the actual publish effect. Assess only assigned duties.",
  effects:
    "Recompute both objective values and look for a better feasible plan or a smaller infeasible subset. Assess only assigned duties.",
};
const challengeGuide =
  " The search evidence is advisory. Check it against original records. An alternative is a feasible schedule that improves the reported plan or witnesses feasibility. A null submittedTotals means the proposed plan could not be reproduced. For NONE, coreExample shows the named subset can be scheduled and redundant names a removable job. Exhaustion relates only to the supplied constraints. Judge publication separately. Cite only original evidence aliases.";
export const fieldVersion = digest([
  "field-search-v1",
  specialistVersion,
  fieldInstructions,
  challengeGuide,
  initialFieldProfiles,
  fieldTerms,
]);
const pairedGuide =
  " For a two-future plan, verify the same crew/job starts in both branches and compare the sums across both futures. The alternative, when present, gives p for normal and fallback for disruption.";
export const guardedVersion = digest([
  "planning-guard-v1",
  fieldVersion,
  contingentTerms,
  guardGuide,
  pairedGuide,
  fieldProfiles,
]);
export const withStructuredChallenges = (method) =>
  digest([method, challengeRevision]);
export function resolveChallengeMethod(method) {
  for (const base of [specialistVersion, fieldVersion, guardedVersion]) {
    if (method === base) return { base, legacy: true };
    if (method === withStructuredChallenges(base))
      return { base, legacy: false };
  }
  throw Error("Unrecognised specialist method");
}

export function specialistNetwork(
  tp,
  view,
  assignments,
  protocol = "structured",
) {
  const paired = view.policy === contingentTerms;
  const planning = view.policy === fieldTerms || paired;
  const guarded = tp === "TP6b";
  if (
    !fieldProfiles.includes(tp) ||
    (!planning && (tp === "TP6a" || guarded)) ||
    !view.complete ||
    !view.windows?.length ||
    view.windows.some((w) => w.status !== "complete")
  )
    throw Error("Complete evidence required");
  const ids = view.duties.map((d) => d.id);
  if (
    !ids.length ||
    digest(Object.values(assignments).flat().sort()) !==
      digest([...ids].sort()) ||
    Object.values(assignments).some((x) => !x.length)
  )
    throw Error("Every duty must have one owner");
  const aliases = [
    ...view.records,
    ...view.windows,
    ...(view.events ?? []),
    ...(view.state ?? []),
    ...(view.response ? [view.response] : []),
  ];
  const links = new Map(aliases.map((r) => [r.id, r.id]));
  function parse(answer, requested) {
    const findings = parseTrace(answer, requested, links);
    if (
      findings.length !== requested.length ||
      findings.some((f) => !f.citations.length)
    )
      return [];
    return findings;
  }
  if (tp === "TP5b" && protocol === "structured")
    return (dispatch) =>
      runChallenger(view, links, common, instructions.first, dispatch);
  // Preserve the original prompt and decoding for pre-v2 checkpoint replay.
  return async function run(dispatch) {
    async function ask(role, requested = ids, prior) {
      const search = tp === "TP6a" || guarded ? challengePlan(view) : undefined;
      const input = {
        instructions:
          common +
          (planning ? fieldInstructions : instructions)[role] +
          (tp === "TP6a" ? challengeGuide : guarded ? guardGuide : "") +
          (paired && search ? pairedGuide : ""),
        text: JSON.stringify({
          view,
          requested,
          ...(prior ? { prior } : {}),
          ...(search ? { search } : {}),
        }),
      };
      function decode(value) {
        if (
          guarded &&
          search &&
          value &&
          typeof value === "object" &&
          !Array.isArray(value)
        ) {
          const { challenge, ...raw } = value;
          const votes = parse(raw, requested);
          return votes.length
            ? guardPlan(view, search, votes, challenge).final
            : [];
        }
        const findings = parse(value, requested);
        if (
          role === "challenge" &&
          findings.some((f) => {
            if (
              f.grade === "UNCERTAIN" ||
              f.grade === prior?.[0].find((x) => x.duty === f.duty)?.grade
            )
              return false;
            const witness = /^\[([A-Za-z0-9]+)\]\s+\S/.exec(f.reason.trim());
            return !witness || !f.citations.includes(witness[1]);
          })
        )
          return [];
        return findings;
      }
      const answer = await dispatch(
        role,
        input,
        (v) => decode(v).length === requested.length,
      );
      return decode(answer);
    }
    function merge(a, b, arbiter, disputed) {
      return a.flatMap((x) => {
        const y = b.find((f) => f.duty === x.duty);
        if (!y) return [];
        if (!disputed.includes(x.duty)) return [x];
        return arbiter.filter((f) => f.duty === x.duty);
      });
    }
    if (tp === "TP5a") {
      const owners = [];
      for (const k of ["policy", "chronology", "effects"]) {
        const result = await ask(k, assignments[k]);
        if (!result.length) return [];
        owners.push(...result);
      }
      const synthesis = await ask("synthesis", ids, [owners]);
      // A synthesis cannot silently overturn an independent specialist.
      return ids.flatMap((id) => {
        const v = owners.find((f) => f.duty === id),
          s = synthesis.find((f) => f.duty === id);
        if (!s) return [];
        return [
          s.grade === v.grade
            ? s
            : {
                duty: id,
                grade: "UNCERTAIN",
                citations: [...new Set([...s.citations, ...v.citations])],
                reason:
                  "Specialist and synthesis disagree. " +
                  v.reason.slice(0, 300),
              },
        ];
      });
    }
    const a = await ask("first");
    if (tp === "TP1" || tp === "TP6a" || guarded || !a.length) return a;
    const b =
      tp === "TP3" ? await ask("second") : await ask("challenge", ids, [a]);
    if (!b.length) return [];
    // An abstention cannot establish a counterexample or approve a proposal.
    const initial =
      tp === "TP5b"
        ? a.map((x) => {
            const other = b.find((y) => y.duty === x.duty);
            return other.grade === "UNCERTAIN" ? other : x;
          })
        : a;
    const disputed = ids.filter(
      (id) =>
        initial.find((x) => x.duty === id)?.grade !==
        b.find((x) => x.duty === id)?.grade,
    );
    if (!disputed.length) return initial;
    const prior = [a, b].map((votes) =>
      votes.filter((v) => disputed.includes(v.duty)),
    );
    const judge = await ask(
      tp === "TP3" ? "resolve" : "adjudicate",
      disputed,
      prior,
    );
    return merge(initial, b, judge, disputed);
  };
}
