import { digest } from "../core/digest.ts";
import { capabilities, type Assessment } from "../contracts/observations.ts";
import { bindObservation } from "./capability-bindings.ts";
import { planCompatibility, checkStage } from "./compatibility.ts";
import { replayObservation, type FrozenObservation } from "./observations.ts";
import {
  runChallenger,
  common,
  challengeRevision,
} from "./structured-challenger.ts";
import type { SpecialistDispatch } from "./specialist-profiles.ts";
import {
  authorityVersion,
  resolveObligation,
  type AuthorityBinding,
} from "./obligation-authority.ts";
import { prompts } from "./networks.ts";

// TP1 and the first stage of TP5b are one physical assessment in this study.
// No prior findings are fed to that call. The challenger and the arbiter
// receive only the scoped structured observations from runChallenger.
export const transferMethod = digest({
  protocol: "portable-challenger-v1",
  challengeRevision,
  common,
  first: prompts.first,
  stages: ["first", "challenge", "adjudicate-disputes"],
  tools: [],
  attempts: 2,
  authority: "hold-on-uncertainty",
  parser: "trace-v1",
});
// Some adapters carry source records as JSON-encoded strings. Inspect those
// structures as well as the canonical fields, without rewriting evidence.
function rejectLabels(value: unknown, depth = 0): void {
  if (depth > 32) throw Error("Excessive nesting in transfer evidence");
  if (typeof value === "string" && /^[\s]*[\[{]/.test(value)) {
    let nested: unknown;
    try {
      nested = JSON.parse(value);
    } catch {
      return;
    }
    rejectLabels(nested, depth + 1);
  }
  if (!value || typeof value !== "object") return;
  for (const [field, child] of Object.entries(value)) {
    if (
      /^(answerKey|expected|approved|reference|expectedGrade|auditGrade|control|fixture|review|oracle|grade|matchedControl|expectedPath|hiddenLabel)$/i.test(
        field,
      )
    )
      throw Error("Private field in transfer evidence");
    rejectLabels(child, depth + 1);
  }
}

export type Votes = Assessment["findings"];
export function prepareTransfer(frozen: FrozenObservation, version: 1 | 2 = 2) {
  const command = {
    through: "full" as const,
    round: "transfer",
    evaluator: "challenger",
    capabilities: [...capabilities],
  };
  const projection = replayObservation(frozen, command);
  const input = bindObservation(frozen, ["TP5b"], {
    configuration: transferMethod,
    advertised: [...capabilities],
    permissions: [],
    tools: [],
  });
  input.stages[0].version = version;
  const plan = planCompatibility(input);
  const receipt = checkStage(plan, input, 0);
  const ids = receipt.decision.ready;
  const view = {
    ...projection.view,
    duties: projection.view.duties.filter((d) => ids.includes(d.id)),
  };
  rejectLabels(view);
  // Pin both sides of the adapter boundary. No internal ID, reason for a
  // blocked duty, solver result or protected reference enters the prompt.
  const pin = digest([
    transferMethod,
    version,
    projection.binding,
    receipt.seal,
    view,
  ]);
  return { pin, view, receipt };
}
export type Transfer = ReturnType<typeof prepareTransfer>;
export async function collectTransfer(
  frozen: FrozenObservation,
  prepared: Transfer,
  dispatch: SpecialistDispatch,
  onReviewed?: (votes: Votes) => void,
) {
  const checked = prepareTransfer(
    frozen,
    prepared.receipt.input.stages[0].version,
  );
  if (digest(checked) !== digest(prepared))
    throw Error("Stale or altered transfer binding");
  const { view, receipt } = checked;
  const calls: string[] = [];
  let first: Votes = [];
  if (!receipt.decision.canDispatch)
    return { first, final: [] as Votes, calls };
  const aliases = [
    ...view.records,
    ...(view.windows ?? []),
    ...(view.events ?? []),
    ...(view.state ?? []),
    ...(view.response ? [view.response] : []),
  ];
  const links = new Map(aliases.map((a) => [a.id, a.id]));
  const final = await runChallenger(
    view,
    links,
    common,
    prompts.first,
    async (role, input, accept, context) => {
      if (calls.length >= 6) throw Error("Transfer call limit");
      calls.push(role);
      return dispatch(role, input, accept, context);
    },
    undefined,
    (votes) => {
      first = votes;
    },
    onReviewed,
  );
  return { first, final, calls };
}

export async function transfer(
  frozen: FrozenObservation,
  prepared: Transfer,
  dispatch: SpecialistDispatch,
  bind: (f: FrozenObservation, p: Transfer) => AuthorityBinding,
) {
  const binding = structuredClone(bind(frozen, prepared));
  const duties = prepared.view.duties;
  const available = new Set(
    [
      ...prepared.view.records,
      ...(prepared.view.events ?? []),
      ...(prepared.view.windows ?? []),
      ...(prepared.view.state ?? []),
      ...(prepared.view.response ? [prepared.view.response] : []),
    ].map((d) => d.id),
  );
  const scoped = replayObservation(frozen, {
    through: "full",
    round: "transfer",
    evaluator: "challenger",
    capabilities: [...capabilities],
  }).duties;
  if (
    binding.pin !== prepared.pin ||
    !binding.revision ||
    new Set(binding.witnesses.map((w) => w.duty)).size !==
      binding.witnesses.length ||
    binding.witnesses.some(
      (w) =>
        !duties.some((d) => d.id === w.duty) ||
        scoped.find((_, i) => "D" + (i + 1) === w.duty)?.occurrence !==
          w.occurrence ||
        !w.rule ||
        typeof w.satisfied !== "boolean" ||
        !w.required.length ||
        w.required.some((g) => !g.length || g.some((k) => !available.has(k))),
    )
  )
    throw Error("Invalid obligation authority binding");
  const method = digest([transferMethod, authorityVersion, binding.revision]);
  const pin = digest([method, binding]);
  let reviewed: Votes = [];
  const raw = await collectTransfer(frozen, prepared, dispatch, (v) => {
    reviewed = v;
  });
  const decisions = raw.final.map((v) =>
    resolveObligation(
      raw.first.find((a) => a.duty === v.duty)!,
      reviewed.find((a) => a.duty === v.duty)!,
      v,
      binding.witnesses.find((a) => a.duty === v.duty),
    ),
  );
  return {
    method,
    pin,
    raw,
    reviewed,
    decisions,
    final: decisions.map((d) => d.finding),
  };
}
