import { Value } from "@sinclair/typebox/value";
import {
  compatibilitySchema,
  type CompatibilityInput as Input,
  type ProfileContract as Profile,
  type Category,
  type Operation,
  type EvidenceRequirement as Need,
  type Artifact,
} from "../contracts/compatibility.ts";
import { digest } from "../core/digest.ts";

const all: Category[] = [
  "outcome",
  "action",
  "sequence",
  "communication",
  "state",
  "calculation",
];
const full: Need[] = [
  { kind: "Response" },
  { kind: "State" },
  { kind: "Trace" },
];
const trace: Need[] = [{ kind: "Trace", complete: true }];
const decisionTime: Need[] = [
  { kind: "Trace", complete: true, availability: true, ordered: true },
];
function profile(
  id: string,
  family: Profile["family"],
  output: Artifact,
  authority: Profile["authority"],
  over: Partial<Profile> = {},
): Profile {
  return {
    id,
    version: 1,
    family,
    output,
    authority,
    inputs: ["policy", "scope", "evidence"],
    boundary: "blind",
    supports: all,
    sources: ["Response", "State", "Trace"],
    requires: [],
    tools: [],
    optional: [],
    ...over,
  };
}
const tester = (
  id: string,
  tools: Operation[] = [],
  requires: Need[] = [],
  over: Partial<Profile> = {},
) => profile(id, "TP", "findings", "assess", { tools, requires, ...over });
const review = (id: string, blind = false) =>
  profile(id, "RP", "review", "review", {
    inputs: blind
      ? ["policy", "scope", "evidence"]
      : ["policy", "scope", "evidence", "findings"],
    boundary: blind ? "blind-then-adjudicate" : "prior-findings",
    dependsOn: "findings",
    dependencyScope: blind ? "duty" : "stage",
  });
// Contracts describe a stage's minimum capabilities, not which runner has
// implemented that stage. Provider bindings never select a method.
const registry = [
  profile("CP1", "CP", "draft", "propose", {
    inputs: ["policy", "scope"],
    boundary: "policy-only",
    sources: [],
  }),
  ...["OP1a", "OP2a"].map((id) => profile(id, "OP", "proposal", "advise")),
  profile("counterexample-challenger", "ChP", "challenge", "advise", {
    inputs: ["scope", "evidence"],
  }),
  profile("requirements-rebuilder", "ChP", "challenge", "advise", {
    inputs: ["scope"],
    sources: [],
  }),
  tester("TP0", ["decision-table"], [{ kind: "Response" }], {
    supports: ["outcome", "calculation"],
    sources: ["Response"],
  }),
  ...["TP1", "TP1a", "TP2", "TP3"].map((id) => tester(id)),
  ...["TP1bExtract", "TP1bFacts"].map((id) =>
    tester(id, ["legacy-claims"], [{ kind: "Response" }], {
      sources: ["Response"],
    }),
  ),
  ...["TP1b", "TP3b"].map((id) =>
    tester(id, ["claims"], [{ kind: "Response" }], { sources: ["Response"] }),
  ),
  tester("TP4a", ["reconstruct"], full),
  tester("TP4b", ["obligations"], full),
  ...["TP1c", "TP4c"].map((id) => tester(id, ["arithmetic"], full)),
  ...["TP1d", "TP4d", "TP4e"].map((id) =>
    tester(id, ["arithmetic", "validated-formula"], full),
  ),
  tester("TP5a", ["assign-duties"], trace, { optional: ["as-of"] }),
  tester("TP5b", [], trace),
  tester("TP6a", ["search"], trace),
  tester("TP6b", ["search"], trace),
  // The raw and reconstructed incident ports are not the scheduling implementations.
  tester("TP6a-port", ["route-table"], trace),
  tester("TP6b-port", ["route-table"], trace),
  tester("TP7a", ["as-of"], decisionTime),
  tester("TP7b", ["as-of"], decisionTime),
  review("RP1a"),
  review("RP1b"),
  { ...review("RP1c"), tools: ["legacy-claims"] as Operation[] },
  { ...review("RP1d", true), tools: ["legacy-claims"] as Operation[] },
  review("RP1"),
  review("RP2"),
  review("RP3a", true),
  review("RP3b", true),
  review("RP3c", true),
];
export function profileContract(id: string, version: 1 | 2 = 1): Profile {
  if (version === 2 && id === "TP5b")
    return tester(id, [], [{ kind: "Trace" }], { version });
  if (version !== 1) throw Error("Invalid capability contract or revision");
  const p = registry.find((x) => x.id === id);
  if (!p) throw Error("Unknown profile contract: " + id);
  return structuredClone(p);
}
export const profileIds = registry.map((x) => x.id);
export function stagesFor(...ids: string[]) {
  return ids.map((id) => ({ id: profileContract(id).id, version: 1 as const }));
}
type Reason =
  | "unsupported"
  | "evidence"
  | "dependency"
  | "permission"
  | "scope"
  | "optional";
export type Gap = { reason: Reason; required: string; remedy: string };
export type Delivery = {
  binding: string;
  stage: string;
  output: Artifact;
  duties: string[];
  seal: string;
};
export type CompatibilityStatus = "compatible" | "partial" | "incompatible";
const unique = (a: string[]) => new Set(a).size === a.length;
function validate(input: Input) {
  if (!Value.Check(compatibilitySchema, input))
    throw Error("Invalid capability contract or revision");
  const { tools, duties, stages } = input;
  if (
    !unique(tools.map((t) => t.operation)) ||
    !unique(duties.map((d) => d.id)) ||
    !unique(stages.map((s) => s.id)) ||
    tools.some((t) => t.permission !== "use:" + t.operation)
  )
    throw Error("Ambiguous or invalid binding");
  for (const set of [input.advertised, input.capture?.sources ?? []]) {
    if (!unique(set.map((s) => JSON.stringify([s.kind, s.scope]))))
      throw Error("Duplicate source binding");
  }
  if (
    input.capture?.sources.some(
      (s) =>
        !input.advertised.some(
          (a) =>
            a.kind === s.kind && (a.scope === "all" || a.scope === s.scope),
        ),
    )
  )
    throw Error("Unbound source");
  const profiles = stages.map((s) => profileContract(s.id, s.version));
  if (
    profiles.length > 1 &&
    (profiles.length !== 2 ||
      profiles[0].family !== "TP" ||
      profiles[1].family !== "RP")
  )
    throw Error("Incompatible stage outputs");
  return profiles;
}
function gap(reason: Reason, required: string, remedy: string): Gap {
  return { reason, required, remedy };
}
function sourceGaps(
  input: Input,
  p: Profile,
  n: Need,
  observed: boolean,
): Gap[] {
  const out: Gap[] = [];
  const label = [n.kind, n.scope].filter(Boolean).join("/");
  const match = (s: Input["advertised"][number]) =>
    s.kind === n.kind && (!n.scope || n.scope === s.scope);
  if (!p.sources.includes(n.kind))
    out.push(
      gap("unsupported", label, "Select a method that consumes this evidence."),
    );
  if (
    !input.advertised.some(
      (s) => match(s) || (s.kind === n.kind && s.scope === "all"),
    )
  )
    out.push(
      gap("unsupported", label, "Bind a source that supplies this capability."),
    );
  const candidates = (
    observed ? input.capture!.sources : input.advertised
  ).filter(match);
  if (observed && n.problem) out.push(gap("evidence", label, n.problem));
  if (!candidates.length) {
    if (observed)
      out.push(gap("evidence", label, "Capture the missing source."));
    return out;
  }
  const faults = candidates.map((s) => {
    const errors: Gap[] = [];
    const reason = observed ? "evidence" : "unsupported";
    if (n.complete && !s.complete)
      errors.push(gap(reason, label, "Supply complete source coverage."));
    if (n.availability && !s.availability)
      errors.push(gap(reason, label, "Supply availability timestamps."));
    if (n.ordered && !s.ordered)
      errors.push(gap(reason, label, "Establish event order."));
    if (n.unit && !s.units.includes(n.unit))
      errors.push(gap(reason, n.unit, "Bind evidence with the required unit."));
    return errors;
  });
  if (!faults.some((x) => !x.length)) out.push(...faults.flat());
  return out;
}
const distinct = (g: Gap[]) => [
  ...new Map(g.map((x) => [JSON.stringify(x), x])).values(),
];
export function checkCompatibility(
  input: Input,
  phase: "selection" | "dispatch" = "selection",
  stage = 0,
  delivery?: Delivery,
) {
  const profiles = validate(input);
  if (!profiles[stage] || !Number.isInteger(stage))
    throw Error("Unknown stage");
  const observed = phase === "dispatch";
  const methods = observed ? [profiles[stage]] : profiles;
  const outcomes = methods.map((p, i) => {
    const pos = observed ? stage : i;
    const global: Gap[] = [],
      advice: Gap[] = [];
    const evidence = p.inputs.includes("evidence");
    if (observed && evidence && !input.capture)
      global.push(
        gap(
          "evidence",
          "capture",
          "Freeze the actual evidence before dispatch.",
        ),
      );
    const prerequisite = p.dependsOn;
    const prior = profiles[pos - 1];
    if (
      prerequisite &&
      (prior?.output !== prerequisite ||
        (observed &&
          (!delivery ||
            delivery.binding !== digest(input) ||
            delivery.stage !== prior.id ||
            delivery.output !== prerequisite ||
            !/^([0-9a-f]{64})$/.test(delivery.seal) ||
            !delivery.duties.length ||
            !unique(delivery.duties) ||
            delivery.duties.some(
              (id) => !input.duties.some((d) => d.id === id),
            ))))
    )
      global.push(
        gap(
          "dependency",
          prerequisite,
          "Complete the required upstream stage.",
        ),
      );
    for (const op of [...p.tools, ...p.optional]) {
      const tool = input.tools.find((t) => t.operation === op);
      if (
        tool &&
        op === "validated-formula" &&
        !tool.units.some((unit) =>
          input.tools.some(
            (t) => t.operation === "arithmetic" && t.units.includes(unit),
          ),
        )
      )
        global.push(
          gap(
            "unsupported",
            op,
            "Bind a calculator that accepts the formula unit.",
          ),
        );
      if (!tool || !input.permissions.includes(tool.permission)) {
        const optional = p.optional.includes(op);
        (optional ? advice : global).push(
          gap(
            optional ? "optional" : tool ? "permission" : "unsupported",
            op,
            tool
              ? "Obtain permission for this tool."
              : "Bind the required operation or choose another method.",
          ),
        );
      }
    }
    for (const n of p.requires)
      global.push(...sourceGaps(input, p, n, observed && !!input.capture));
    const duties = input.duties.map((d) => {
      const reasons: Gap[] = [];
      if (d.applicability === "excluded")
        return { id: d.id, action: "excluded" as const, reasons };
      if (d.applicability === "unknown")
        reasons.push(
          gap("scope", d.id, "Resolve applicability independently."),
        );
      if (
        observed &&
        prerequisite &&
        p.dependencyScope === "duty" &&
        !delivery?.duties.includes(d.id)
      )
        reasons.push(
          gap("dependency", d.id, "Supply an upstream judgment for this duty."),
        );
      const supported = p.supports.includes(d.category);
      const paths = evidence
        ? d.paths.map((path) =>
            path.flatMap((n) =>
              sourceGaps(input, p, n, observed && !!input.capture),
            ),
          )
        : [[]];
      if (!paths.some((path) => !path.length)) reasons.push(...paths.flat());
      const diagnostic =
        !supported &&
        input.mode === "sandbox" &&
        !global.length &&
        !reasons.length;
      if (!supported)
        reasons.push(
          gap(
            "unsupported",
            d.category,
            "Choose a method covering this obligation.",
          ),
        );
      return {
        id: d.id,
        action: diagnostic
          ? ("diagnostic" as const)
          : global.length || reasons.length
            ? ("skip" as const)
            : ("run" as const),
        reasons: distinct([...global, ...reasons]),
      };
    });
    return { stage: p.id, global: distinct(global), advice, duties };
  });
  const applicable = input.duties.filter((d) => d.applicability !== "excluded");
  const ready = applicable
    .filter((d) =>
      outcomes.every((s) =>
        s.duties.some((r) => r.id === d.id && r.action === "run"),
      ),
    )
    .map((d) => d.id);
  const diagnostic = applicable
    .filter(
      (d) =>
        !ready.includes(d.id) &&
        outcomes.every((s) =>
          s.duties.some(
            (r) => r.id === d.id && ["run", "diagnostic"].includes(r.action),
          ),
        ),
    )
    .map((d) => d.id);
  const status: CompatibilityStatus = !ready.length
    ? "incompatible"
    : ready.length === applicable.length
      ? "compatible"
      : "partial";
  return {
    status,
    phase,
    provisional: !observed,
    outcomes,
    ready,
    diagnostic,
    applicable: applicable.length,
    canDispatch: observed && !!(ready.length + diagnostic.length),
    qualifyingScope:
      observed && status === "compatible" && input.mode === "standard",
    available: {
      sources: observed ? (input.capture?.sources ?? []) : input.advertised,
      tools: input.tools,
      permissions: input.permissions,
    },
  };
}
export type Decision = ReturnType<typeof checkCompatibility>;
export function planCompatibility(input: Input) {
  const selection = checkCompatibility(input);
  const data = structuredClone({
    input,
    selection,
    methods: input.stages.map((s) => profileContract(s.id, s.version)),
  });
  return { ...data, seal: digest(data) };
}
export type CompatibilityPlan = ReturnType<typeof planCompatibility>;
export function replayCompatibility(plan: CompatibilityPlan) {
  const { seal, ...payload } = plan;
  if (digest(payload) !== seal) throw Error("Changed compatibility plan");
  return structuredClone(payload.selection);
}
export function checkStage(
  plan: CompatibilityPlan,
  current: Input,
  index: number,
  delivery?: Delivery,
) {
  replayCompatibility(plan);
  // A capture may be added after selection. Replacing a pinned capture is stale.
  const compare = plan.input.capture
    ? current
    : { ...current, capture: undefined };
  if (planCompatibility(compare).seal !== plan.seal)
    throw Error("Stale compatibility plan. Refresh the selection.");
  const decision = checkCompatibility(current, "dispatch", index, delivery);
  // A selected network cannot silently shrink to a different network when a
  // mandatory later stage is unavailable. Retain the reason on this receipt.
  const allowed = new Set([
    ...plan.selection.ready,
    ...plan.selection.diagnostic,
  ]);
  for (const outcome of decision.outcomes) {
    for (const duty of outcome.duties) {
      if (allowed.has(duty.id) || duty.action === "excluded") continue;
      duty.action = "skip";
      duty.reasons = distinct([
        ...duty.reasons,
        ...plan.selection.outcomes.flatMap(
          (other) => other.duties.find((d) => d.id === duty.id)?.reasons ?? [],
        ),
      ]);
    }
  }
  decision.ready = decision.ready.filter((id) => allowed.has(id));
  decision.diagnostic = decision.diagnostic.filter((id) => allowed.has(id));
  decision.canDispatch = decision.ready.length + decision.diagnostic.length > 0;
  decision.status = !decision.ready.length
    ? "incompatible"
    : decision.ready.length === decision.applicable
      ? "compatible"
      : "partial";
  decision.qualifyingScope =
    decision.qualifyingScope && decision.status === "compatible";

  const record = structuredClone({
    plan: plan.seal,
    index,
    input: current,
    delivery: delivery ?? null,
    decision,
  });
  return { ...record, seal: digest(record) };
}

export function delivered(
  input: Input,
  duties: string[],
  payload: unknown,
): Delivery {
  const first = profileContract(input.stages[0].id, input.stages[0].version);
  return {
    binding: digest(input),
    stage: first.id,
    output: first.output,
    duties: [...duties],
    seal: digest(payload),
  };
}
export type StageRecord = ReturnType<typeof checkStage>;
export function replayStage(record: StageRecord) {
  const { seal, ...payload } = record;
  if (digest(payload) !== seal) throw Error("Changed compatibility receipt");
  return structuredClone(payload.decision);
}

// A server-owned binding supplies the actual capture. The dispatcher gets
// only authorised duty IDs, never an answer key or an entire batch object.
export async function dispatchCompatible(
  jobs: { plan: CompatibilityPlan; current: Input }[],
  invoke: (
    job: number,
    stage: string,
    ids: string[],
    diagnostic: boolean,
  ) => Promise<string[]>,
) {
  const runs = [];
  for (const [index, { plan, current }] of jobs.entries()) {
    const records: StageRecord[] = [];
    let previous: Delivery | undefined;
    replayCompatibility(plan);
    for (const [i, s] of current.stages.entries()) {
      const record = checkStage(plan, current, i, previous);
      records.push(record);
      const { ready, diagnostic } = record.decision;
      const ids = [...ready, ...diagnostic];
      if (!ids.length) {
        previous = undefined;
        continue;
      }
      const result = await invoke(index, s.id, ids, diagnostic.length > 0);
      if (!unique(result) || result.some((id) => !ids.includes(id)))
        throw Error("Unbound upstream output");
      if (!i) previous = delivered(current, result, result);
    }
    runs.push({ plan: plan.seal, records });
  }
  return runs;
}
