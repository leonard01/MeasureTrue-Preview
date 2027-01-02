import { bindView, tool } from "./capability-bindings.ts";
import { checkStage, planCompatibility } from "./compatibility.ts";
import {
  responseVersion,
  responseProfiles,
  repairStage,
  validateMinimum,
  type Minimum,
  type ResponseMode,
} from "./profile-response.ts";
import {
  challengeRevision,
  runChallenger,
  common,
} from "./structured-challenger.ts";
import {
  hardeningRevision,
  hardenedReading,
  projectionRevision,
  projectWitness,
} from "./hardened-guard.ts";
import { withEvidence } from "./field-proof.ts";
import { digest } from "../core/digest.ts";
import type { Projection } from "./observations.ts";
import type { Assessment } from "../contracts/observations.ts";
import { parseTrace } from "./inventory-matrix.ts";
import { challengePlan } from "./planning-challenger.ts";
import { guardGuide, guardPlan } from "./planning-guard.ts";
import { contingentTerms, fieldTerms } from "../adapters/field-service.ts";
import { prompts } from "./networks.ts";

export const specialistProfiles = ["TP1", "TP3", "TP5a", "TP5b"] as const;
export const initialFieldProfiles = [...specialistProfiles, "TP6a"] as const;
export const fieldProfiles = [...initialFieldProfiles, "TP6b"] as const;
export type SpecialistProfile = (typeof fieldProfiles)[number];
type Vote = Assessment["findings"][number];
type View = Projection["view"];
export type SpecialistInput = { instructions: string; text: string };
export type SpecialistDispatch = (
  role: string,
  input: SpecialistInput,
  accept: (value: unknown) => boolean,
  validation?: {
    attempt?: 1 | 2;
    missing: (value: unknown) => string[];
    diagnose?: (value: unknown) => unknown;
  },
) => Promise<unknown>;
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
export const withStructuredChallenges = (method: string) =>
  digest([method, challengeRevision]);
export const hardenedVersion = digest([guardedVersion, hardeningRevision]);
export const scopedVersions = {
  "scoped-original": digest([guardedVersion, projectionRevision, "original"]),
  scoped: digest([hardenedVersion, projectionRevision, "claim"]),
} as const;
export const withResponsePolicy = (base: string, mode: ResponseMode) =>
  digest([withStructuredChallenges(base), responseVersion, mode]);
export function resolveChallengeMethod(method: string) {
  for (const scoped of ["scoped-original", "scoped"] as const)
    if (method === scopedVersions[scoped])
      return { base: guardedVersion, legacy: false, scoped };
  if (method === hardenedVersion)
    return { base: guardedVersion, legacy: false, hardened: true };
  for (const base of [specialistVersion, fieldVersion, guardedVersion]) {
    for (const response of ["observe", "repair"] as const)
      if (method === withResponsePolicy(base, response))
        return { base, legacy: false, response };
    if (
      base !== specialistVersion &&
      method === withEvidence(withStructuredChallenges(base))
    )
      return { base, legacy: false, proof: true };
    if (method === base) return { base, legacy: true };
    if (method === withStructuredChallenges(base))
      return { base, legacy: false };
  }
  throw Error("Unrecognised specialist method");
}
type Stage = keyof typeof instructions;
export type Assignments = Record<"policy" | "chronology" | "effects", string[]>;
export function specialistGate(
  tp: SpecialistProfile,
  view: View,
  configuration: string,
) {
  // Only the two validated scheduling bindings offer a search implementation.
  const tools = [tool("assign-duties", specialistVersion)];
  if ([fieldTerms, contingentTerms].includes(view.policy))
    tools.push(tool("search", fieldVersion));
  const input = bindView(
    view,
    {
      adapter: "masked-trace-v1",
      test: digest(view.request),
      testRevision: digest(view.duties),
      configuration,
      tools,
      permissions: tools.map((t) => t.permission),
    },
    [tp],
  );
  return checkStage(planCompatibility(input), input, 0);
}
export function specialistNetwork(
  tp: SpecialistProfile,
  view: View,
  assignments: Assignments,
  protocol:
    | "structured"
    | "legacy"
    | "hardened"
    | keyof typeof scopedVersions = "structured",
  response?: { mode: ResponseMode; minimum: Minimum },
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
  const gate = specialistGate(
    tp,
    view,
    digest([protocol, assignments, response]),
  );
  if (gate.decision.status !== "compatible")
    throw Error("Incompatible specialist inputs");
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
  if (response) {
    if (!responseProfiles.includes(tp) || protocol !== "structured")
      throw Error("Unsupported validation profile");
    validateMinimum(ids, links, response.minimum);
  }
  const repair = response?.mode === "repair" ? response.minimum : undefined;
  function parse(answer: unknown, requested: string[]) {
    const findings = parseTrace(answer, requested, links);
    if (
      findings.length !== requested.length ||
      findings.some((f) => !f.citations.length)
    )
      return [];
    return findings;
  }
  if (protocol === "scoped-original" && !guarded)
    throw Error("Scoped protocol requires field TP6b");
  if (protocol === "hardened" || protocol === "scoped") {
    if (!guarded || !planning)
      throw Error("Hardened protocol requires field TP6b");
    return async (dispatch: SpecialistDispatch) =>
      (await hardenedReading(view, dispatch, protocol === "scoped")).final;
  }
  if (tp === "TP5b" && protocol === "structured")
    return (dispatch: SpecialistDispatch) =>
      runChallenger(view, links, common, instructions.first, dispatch, repair);
  // Preserve the original prompt and decoding for pre-v2 checkpoint replay.
  return async function run(dispatch: SpecialistDispatch) {
    async function ask(role: Stage, requested = ids, prior?: Vote[][]) {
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
      if (repair) return repairStage(role, input, links, repair, dispatch);
      function scope(value: unknown) {
        const raw = value as
          { challenge?: unknown; D2?: { grade?: unknown } } | undefined;
        return projectWitness(view, raw?.D2?.grade, raw?.challenge, "original");
      }
      function decode(value: unknown) {
        if (
          guarded &&
          search &&
          value &&
          typeof value === "object" &&
          !Array.isArray(value)
        ) {
          const { challenge, ...raw } = value as Record<string, unknown>;
          const votes = parse(raw, requested);
          return votes.length
            ? guardPlan(
                view,
                search,
                votes,
                protocol === "scoped-original" ? scope(value).value : challenge,
              ).final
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
        protocol === "scoped-original"
          ? {
              missing: (v) =>
                decode(v).length === requested.length ? [] : requested,
              diagnose: (v) => ({ removed: scope(v).removed }),
            }
          : undefined,
      );
      return decode(answer);
    }
    function merge(a: Vote[], b: Vote[], arbiter: Vote[], disputed: string[]) {
      return a.flatMap((x) => {
        const y = b.find((f) => f.duty === x.duty);
        if (!y) return [];
        if (!disputed.includes(x.duty)) return [x];
        return arbiter.filter((f) => f.duty === x.duty);
      });
    }
    if (tp === "TP5a") {
      const owners: Vote[] = [];
      for (const k of ["policy", "chronology", "effects"] as const) {
        const result = await ask(k, assignments[k]);
        if (!result.length) return [];
        owners.push(...result);
      }
      const synthesis = await ask("synthesis", ids, [owners]);
      // A synthesis cannot silently overturn an independent specialist.
      return ids.flatMap((id) => {
        const v = owners.find((f) => f.duty === id)!,
          s = synthesis.find((f) => f.duty === id);
        if (!s) return [];
        return [
          s.grade === v.grade
            ? s
            : {
                duty: id,
                grade: "UNCERTAIN" as const,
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
    if (repair && tp === "TP3") {
      const both = a.filter((x) => b.some((y) => y.duty === x.duty));
      const disputed = both
        .filter((x) => b.find((y) => y.duty === x.duty)!.grade !== x.grade)
        .map((x) => x.duty);
      if (!disputed.length) return both;
      const prior = [both, b].map((votes) =>
        votes.filter((v) => disputed.includes(v.duty)),
      );
      return merge(both, b, await ask("resolve", disputed, prior), disputed);
    }
    const initial =
      tp === "TP5b"
        ? a.map((x) => {
            const other = b.find((y) => y.duty === x.duty)!;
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
