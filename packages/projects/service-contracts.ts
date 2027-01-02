import {
  responseProfiles,
  type ResponseMode,
} from "../execution/profile-response.ts";
import {
  originalPairs,
  servicePairs,
  simulateService,
  type ServiceCase,
} from "../adapters/service-contracts.ts";
import {
  fieldPairs,
  fieldTerms,
  simulateField,
  type FieldCase,
} from "../adapters/field-service.ts";
import { withEvidence } from "../execution/field-proof.ts";
import { digest } from "../core/digest.ts";
import { traceCommand } from "../execution/inventory-matrix.ts";
import { replayObservation } from "../execution/observations.ts";
import {
  fieldProfiles,
  fieldVersion,
  guardedVersion,
  hardenedVersion,
  scopedVersions,
  specialistProfiles,
  specialistVersion,
  withStructuredChallenges,
  withResponsePolicy,
  type SpecialistProfile,
} from "../execution/specialist-profiles.ts";
import { reportObservation } from "../reporting/observations.ts";

export type PilotCase = ServiceCase | FieldCase;
export const fieldCases = Object.keys(fieldPairs) as FieldCase[];
export const isField = (test: PilotCase): test is FieldCase =>
  Object.hasOwn(fieldPairs, test);
export const responsibilities = {
  policy: ["D1"],
  chronology: ["D2"],
  effects: ["D3"],
};
export const pilotCases = Object.keys(originalPairs) as ServiceCase[];
export const contractCases = Object.keys(servicePairs) as ServiceCase[];
export function serviceHistory(
  test: PilotCase,
  arm: "A" | "B",
  tp: SpecialistProfile,
  round: number,
) {
  const frozen = isField(test)
    ? simulateField(test, arm)
    : simulateService(test, arm);
  const command = traceCommand(tp, "service_" + round);
  const projection = replayObservation(frozen, command);
  const proof = reportObservation(frozen, command);
  const view = {
    ...projection.view,
    duties: projection.view.duties.map((d, i) => {
      const ids = proof.outcomes[i].paths[0].flat();
      if (!ids.every((k) => projection.links.has(k)))
        throw Error("Missing proof");
      return {
        ...d,
        requirement:
          d.requirement +
          " Include these minimum evidence aliases in citations along with the decisive records: " +
          ids.join(", ") +
          ".",
      };
    }),
  };
  const minimum = Object.fromEntries(
    view.duties.map((d, i) => [d.id, proof.outcomes[i].paths[0].flat()]),
  );
  return { frozen, command, projection, view, minimum };
}
export function servicePlan(
  round = 1,
  tests: readonly PilotCase[] = pilotCases,
  profiles: readonly SpecialistProfile[] = isField(tests[0])
    ? fieldProfiles
    : specialistProfiles,
  protocol:
    | "structured"
    | "legacy"
    | "proof"
    | ResponseMode
    | "hardened"
    | keyof typeof scopedVersions = "structured",
) {
  const field = isField(tests[0]);
  if (
    !Number.isSafeInteger(round) ||
    round < 1 ||
    !tests.length ||
    new Set(tests).size !== tests.length ||
    tests.some((t) =>
      isField(t) ? !field : field || !contractCases.includes(t),
    ) ||
    !profiles.length ||
    new Set(profiles).size !== profiles.length ||
    profiles.some(
      (t) =>
        !fieldProfiles.includes(t) ||
        (!field && (t === "TP6a" || t === "TP6b")),
    )
  )
    throw Error("Invalid service matrix");
  const policy =
    protocol === "observe" || protocol === "repair" ? protocol : undefined;
  if (
    (policy === "repair" &&
      profiles.some((p) => !responseProfiles.includes(p))) ||
    (policy === "observe" &&
      !profiles.some((p) => responseProfiles.includes(p)))
  )
    throw Error("Response validation supports TP1, TP3 and TP5b");
  const originals = tests.flatMap((test, n) =>
    (["A", "B"] as const).map((_, j) => {
      const arm = (n + j + round) % 2 ? ("A" as const) : ("B" as const);
      return { test, arm };
    }),
  );
  const histories = originals.map(({ test, arm }) => {
    const { frozen, view, minimum } = serviceHistory(
      test,
      arm,
      profiles[0],
      round,
    );
    return {
      test,
      arm,
      seal: frozen.seal,
      view,
      ...(policy ? { minimum } : {}),
    };
  });
  const tasks = histories.flatMap((h, n) =>
    profiles.map((_, j) => {
      const tp = profiles[(j + n + round - 1) % profiles.length];
      return {
        history: n,
        tp,
        hash: digest([h.seal, tp, round, h.view]),
        ...(policy && responseProfiles.includes(tp)
          ? { minimum: h.minimum }
          : {}),
      };
    }),
  );
  const assignments = field
    ? { policy: ["D1"], effects: ["D2"], chronology: ["D3"] }
    : responsibilities;
  const base = field
    ? profiles.includes("TP6b") ||
      histories.some((h) => h.view.policy !== fieldTerms)
      ? guardedVersion
      : fieldVersion
    : specialistVersion;
  if (protocol === "proof" && !field)
    throw Error("Field proof protocol requires AUT6");
  if (
    (protocol === "hardened" ||
      protocol === "scoped" ||
      protocol === "scoped-original") &&
    (!field || profiles.length !== 1 || profiles[0] !== "TP6b")
  )
    throw Error("Hardened protocol requires only TP6b");
  const method = policy
    ? withResponsePolicy(base, policy)
    : protocol === "scoped" || protocol === "scoped-original"
      ? scopedVersions[protocol]
      : protocol === "hardened"
        ? hardenedVersion
        : protocol === "proof"
          ? withEvidence(withStructuredChallenges(base))
          : protocol === "structured" && profiles.includes("TP5b")
            ? withStructuredChallenges(base)
            : base;
  const version = digest([
    field ? "field-study-v1" : "contract-study-v1",
    method,
    assignments,
  ]);
  return { version, round, histories, tasks, assignments, method };
}
