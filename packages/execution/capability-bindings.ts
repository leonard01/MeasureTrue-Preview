import { digest } from "../core/digest.ts";
import type {
  CompatibilityInput as Input,
  SourceDescriptor,
  CapabilityTool,
  Operation,
  EvidenceRequirement,
} from "../contracts/compatibility.ts";
import type { Capability, EvidenceNeed } from "../contracts/observations.ts";
import type { Evidence } from "./index.ts";
import { capture, protocol } from "./claim-bindings.ts";
import {
  replayObservation,
  type FrozenObservation,
  type Projection,
} from "./observations.ts";
import { stagesFor } from "./compatibility.ts";
import { evidenceFor } from "./evidence-path.ts";

export const tool = (
  operation: Operation,
  revision: string,
  units: string[] = [],
): CapabilityTool => ({
  operation,
  version: 1,
  permission: "use:" + operation,
  revision,
  units,
});
export const source = (
  kind: Capability,
  revision: string,
  params: Partial<SourceDescriptor> = {},
): SourceDescriptor => ({
  kind,
  revision,
  scope: "all",
  provenance: "frozen",
  complete: true,
  ordered: false,
  availability: false,
  units: [],
  ...params,
});
export type Binding = {
  test: string;
  testRevision: string;
  adapter: string;
  configuration: string;
  tools: CapabilityTool[];
  permissions: string[];
  mode?: Input["mode"];
};
export function bindReply(
  input: Evidence,
  binding: Binding,
  ids: string[],
): Input {
  const { request, policy, records, reply, criteria } = input;
  const revision = digest({
    request,
    policy,
    policyFacts: input.policyFacts,
    records,
    reply,
    criteria,
  });
  const response = source("Response", revision, {
    provenance: binding.adapter,
  });
  return {
    version: "compatibility-v1",
    mode: "standard",
    ...binding,
    stages: stagesFor(...ids),
    policyRevision: digest([policy, input.policyFacts]),
    advertised: [source("Response", binding.adapter)],
    duties: criteria.map((c) => ({
      id: c.id,
      category: c.field === "decision" ? "outcome" : "communication",
      applicability: "required",
      paths: [
        [
          {
            kind: "Response",
            ...(!Object.hasOwn(reply, c.field) ||
            typeof reply[c.field] !== "string" ||
            !reply[c.field].trim()
              ? { problem: "Missing response field" }
              : {}),
          },
        ],
      ],
    })),
    capture: { seal: revision, sources: [response] },
  };
}
export function replyTools(
  input: Evidence,
  extract: boolean,
  decision = false,
) {
  const tools: CapabilityTool[] = [];
  if (extract && capture(input).facts.kind !== "unsupported")
    tools.push(tool("claims", protocol));
  if (decision) tools.push(tool("decision-table", "decision-v1"));
  return tools;
}
function projectedSources(
  v: Projection["view"],
  revision: string,
  adapter: string,
) {
  const sources: SourceDescriptor[] = [];
  const common = { provenance: adapter };
  if (v.response) sources.push(source("Response", revision, common));
  if (v.state?.length) sources.push(source("State", revision, common));
  if (v.events?.length || v.windows?.length) {
    const events = v.events ?? [];
    sources.push(
      source("Trace", revision, {
        ...common,
        complete:
          !!v.complete &&
          !!v.windows?.length &&
          v.windows.every((w) => w.status === "complete"),
        ordered:
          events.length > 0 &&
          events.every(
            (e, i) =>
              Number.isSafeInteger(e.sequence) &&
              Number.isFinite(e.recordedAt) &&
              (!i || e.recordedAt >= events[i - 1].recordedAt),
          ),
        availability:
          events.length > 0 && events.every((e) => Number.isFinite(e.knownAt)),
      }),
    );
  }
  return sources;
}
// For a hosted worker restricted to a masked view. Do not infer an
// operation from the profile name or from access to a richer local capture.
export function bindView(
  view: Projection["view"],
  binding: Binding,
  ids: string[],
): Input {
  const revision = digest(view);
  const sources = projectedSources(view, revision, binding.adapter);
  return {
    version: "compatibility-v1",
    mode: "standard",
    ...binding,
    stages: stagesFor(...ids),
    policyRevision: digest(view.policy),
    advertised: sources.map((s) => ({ ...s, revision: binding.adapter })),
    duties: view.duties.map((d) => ({
      id: d.id,
      category: d.category,
      applicability: "required",
      paths: [[{ kind: "Trace", complete: true }]],
    })),
    capture: { seal: revision, sources },
  };
}
export function bindObservation(
  frozen: FrozenObservation,
  ids: string[],
  binding: {
    configuration: string;
    tools: CapabilityTool[];
    permissions: string[];
    advertised: Capability[];
    mode?: Input["mode"];
  },
): Input {
  const p = replayObservation(frozen, {
    through: "full",
    round: "compatibility",
    evaluator: "preflight",
    capabilities: ["Response", "State", "Trace"],
  });
  const { test, testRevision, input, capture: c } = frozen.episode;
  const sources = projectedSources(p.view, p.seal, c.adapter);
  const trace = sources.find((s) => s.kind === "Trace");
  if (trace) {
    const referenced = p.duties
      .filter((d) => d.applicability !== "excluded")
      .flatMap((d) => d.paths.flat())
      .filter((n) => n.kind === "window");
    if (
      referenced.some(
        (n) =>
          !p.streams.some(
            (s) =>
              s.source === n.source &&
              s.from <= n.from &&
              s.to >= n.to &&
              s.status === "complete",
          ),
      )
    )
      trace.complete = false;
  }
  const advertised = binding.advertised.map((k) =>
    source(k, c.adapter, {
      provenance: c.adapter,
      availability: k === "Trace",
      ordered: k === "Trace",
    }),
  );
  function need(n: EvidenceNeed): EvidenceRequirement[] {
    const { problem } = evidenceFor(p, n);
    // Opening records are inputs, not a requirement for a closing snapshot.
    if (n.kind === "initial")
      return problem ? [{ kind: "State", problem }] : [];
    const kind =
      n.kind === "state"
        ? "State"
        : n.kind === "response"
          ? "Response"
          : "Trace";
    return [{ kind, ...(problem ? { problem } : {}) }];
  }
  return {
    version: "compatibility-v1",
    test,
    testRevision,
    policyRevision: input.policyRevision,
    configuration: binding.configuration,
    adapter: c.adapter,
    mode: binding.mode ?? "standard",
    stages: stagesFor(...ids),
    advertised,
    tools: binding.tools,
    permissions: binding.permissions,
    capture: { seal: p.seal, sources },
    duties: p.duties.map((d, i) => ({
      id: p.view.duties[i].id,
      category: d.category,
      applicability: d.applicability,
      paths: d.paths.map((path) => [
        ...new Map(path.flatMap(need).map((n) => [digest(n), n])).values(),
      ]),
    })),
  };
}
