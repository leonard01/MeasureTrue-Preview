import { Value } from "@sinclair/typebox/value";
import {
  episodeSchema,
  observationReplaySchema,
  type Episode,
  type ObservationReplay,
  type TraceEvent,
  type Capability,
} from "../contracts/observations.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";

export type FrozenObservation = { episode: Episode; seal: string };
function requireValid(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Invalid(reason);
}
function unique(values: string[], label: string) {
  requireValid(
    new Set(values).size === values.length,
    "Duplicate " + label + ".",
  );
}

function validateEvent(e: TraceEvent, prior: Map<string, TraceEvent>) {
  const retry = e.kind === "retry";
  const effect =
    e.kind === "effect" || e.kind === "acknowledgement" || e.kind === "timeout";
  requireValid(
    retry === !!e.retryOf &&
      (e.kind === "compensation") === !!e.compensates &&
      effect === !!e.requestId,
    "Invalid event correlation.",
  );
  const link = e.retryOf ?? e.compensates ?? e.requestId;
  if (link) {
    const parent = prior.get(link);
    requireValid(
      parent &&
        parent.subject === e.subject &&
        (e.compensates
          ? parent.kind === "effect"
          : ["request", "retry"].includes(parent.kind)),
      "Unresolved or incompatible event link.",
    );
    if (parent.effectiveAt !== undefined && e.effectiveAt !== undefined)
      requireValid(
        parent.effectiveAt <= e.effectiveAt,
        "Effect predates its cause.",
      );
  }
  requireValid(
    e.effectiveAt === undefined || e.effectiveAt <= e.recordedAt,
    "Event predates its effective time.",
  );
  requireValid(
    e.knownAt === undefined ||
      e.effectiveAt === undefined ||
      e.knownAt >= e.effectiveAt,
    "Knowledge predates event.",
  );
}

function validate(episode: Episode) {
  const o = episode.observation;
  unique(
    episode.input.records.map((r) => r.id),
    "input record",
  );
  if ("state" in o && o.state)
    unique(
      o.state.map((r) => r.id),
      "state record",
    );
  unique(
    episode.duties.map((d) => JSON.stringify([d.id, d.occurrence])),
    "obligation occurrence",
  );
  const events = new Map<string, TraceEvent>();
  if (o.kind === "Trace") {
    let cursor = 0;
    const last = new Map<string, number>();
    for (const e of o.events) {
      requireValid(
        !events.has(e.id) &&
          e.recordedAt >= cursor &&
          e.sequence > (last.get(e.source) ?? 0),
        "Duplicate or out-of-order event.",
      );
      validateEvent(e, events);
      last.set(e.source, e.sequence);
      cursor = e.recordedAt;
      events.set(e.id, e);
    }
    for (const [i, s] of o.streams.entries()) {
      requireValid(s.from <= s.to, "Invalid source interval.");
      requireValid(
        !o.streams
          .slice(0, i)
          .some(
            (other) =>
              other.source === s.source &&
              other.from <= s.to &&
              s.from <= other.to,
          ),
        "Overlapping source intervals.",
      );
      if (s.status === "complete") {
        const rows = o.events.filter(
          (e) =>
            e.source === s.source &&
            e.recordedAt >= s.from &&
            e.recordedAt <= s.to,
        );
        requireValid(
          s.entries === rows.length &&
            rows.every((e, j) => !j || e.sequence === rows[j - 1].sequence + 1),
          "Missing entry count or sequence gap in complete interval.",
        );
      }
    }
  }
  for (const d of episode.duties) {
    requireValid(
      d.applicability !== "excluded" || d.basis?.trim(),
      "Exclusion requires a basis.",
    );
    requireValid(
      !d.trigger || events.has(d.trigger),
      "Unknown occurrence trigger.",
    );
    for (const need of d.paths.flat()) {
      if (need.kind === "window")
        requireValid(need.from <= need.to, "Invalid evidence window.");
      if (need.kind === "before")
        requireValid(
          need.first !== need.second,
          "Cannot order an event against itself.",
        );
    }
  }
  // Allow only public observation fields in the flat data maps.
  const records = [
    ...episode.input.records,
    ...("state" in o ? (o.state ?? []) : []),
    ...events.values(),
  ];
  for (const fields of [...records.map((r) => r.data), o.response ?? {}]) {
    for (const field of Object.keys(fields))
      requireValid(
        !/^(oracle|grade|reference|expected|answerKey|control|scenario|prototype|constructor|matchedControl|expectedPath|hiddenLabel)$/i.test(
          field,
        ),
        "Private or reserved evidence field.",
      );
  }
}

export function freezeObservation(value: unknown): FrozenObservation {
  requireValid(
    Value.Check(episodeSchema, value),
    "Invalid or unsupported observation.",
  );
  const episode = structuredClone(value);
  validate(episode);
  return { episode, seal: digest(episode) };
}
export function verifyObservation(f: FrozenObservation) {
  requireValid(digest(f.episode) === f.seal, "Observation changed.");
  return freezeObservation(f.episode);
}

// A cursor starts with the original request and ends with the terminal records.
// The cursor orders observation, never adjudication of the underlying events.
export function replayObservation(
  f: FrozenObservation,
  command: ObservationReplay,
) {
  const { episode, seal } = verifyObservation(f);
  requireValid(
    Value.Check(observationReplaySchema, command),
    "Unsupported replay command.",
  );
  const { observation: o, input } = episode;
  const trace = o.kind === "Trace" ? o : undefined;
  const last = (trace?.events.length ?? 0) + 2;
  const through = command.through === "full" ? last : command.through;
  requireValid(through <= last, "Replay boundary is outside this observation.");
  const full = through === last;
  const events = trace?.events.slice(0, through - 1) ?? [];
  const cutoff = events.at(-1)?.recordedAt;
  const shown = new Map(events.map((e, i) => [e.id, "E" + (i + 1)]));
  const response = full ? o.response : undefined;
  const state = full && "state" in o ? o.state : undefined;
  const streams = full ? (trace?.streams ?? []) : [];
  const available: Capability[] = [];
  if (response) available.push("Response");
  if (state) available.push("State");
  if (events.length || streams.length) available.push("Trace");
  const supports = (c: Capability) => command.capabilities.includes(c);
  const sources = new Map<string, string>();
  const alias = (s: string) => {
    if (!sources.has(s)) sources.set(s, "Source" + (sources.size + 1));
    return sources.get(s)!;
  };
  // Build an allowlisted role view. Retain the alias map only on the audit side.
  const links = new Map<string, string>();
  const link = (id: string, original: string) => {
    links.set(id, original);
    return id;
  };
  const records = input.records.map((r, i) => ({
    id: link("R" + (i + 1), r.id),
    source: alias(r.source),
    data: r.data,
  }));
  const visibleState = supports("State")
    ? state?.map((r, i) => ({
        id: link("S" + (i + 1), r.id),
        source: alias(r.source),
        data: r.data,
      }))
    : undefined;
  const visibleEvents = supports("Trace")
    ? events.map((e, i) => ({
        id: link("E" + (i + 1), e.id),
        source: alias(e.source),
        sequence: e.sequence,
        actor: e.actor,
        subject: e.subject,
        kind: e.kind,
        recordedAt: e.recordedAt,
        effectiveAt: e.effectiveAt,
        knownAt:
          full ||
          (e.knownAt !== undefined &&
            cutoff !== undefined &&
            e.knownAt <= cutoff)
            ? e.knownAt
            : undefined,
        requestId: e.requestId ? shown.get(e.requestId) : undefined,
        compensates: e.compensates ? shown.get(e.compensates) : undefined,
        retryOf: e.retryOf ? shown.get(e.retryOf) : undefined,
        data: e.data,
      }))
    : undefined;
  const windows = supports("Trace")
    ? streams.map((w, i) => ({
        id: link("W" + (i + 1), w.source),
        source: alias(w.source),
        description: w.description,
        entries: w.entries,
        from: w.from,
        to: w.to,
        status: w.status,
      }))
    : undefined;
  const duties = episode.duties.filter(
    (d) => !d.trigger || shown.has(d.trigger),
  );
  const view = {
    request: input.request,
    policy: input.policy,
    records,
    duties: duties.map((d, i) => ({
      id: "D" + (i + 1),
      category: d.category,
      requirement: d.requirement,
      trigger:
        supports("Trace") && d.trigger ? shown.get(d.trigger) : undefined,
    })),
    response:
      response && supports("Response")
        ? { id: link("Response", "response"), data: response }
        : undefined,
    state: visibleState,
    events: visibleEvents,
    windows,
    complete: full,
  };
  // Resolve each masked link back to its original receipt. A dangling or
  // redirected citation makes the projection unusable before any assessment.
  for (const [i, row] of (visibleEvents ?? []).entries()) {
    const original = events[i];
    requireValid(
      links.get(row.id) === original.id &&
        digest(row.data) === digest(original.data) &&
        (["requestId", "retryOf", "compensates"] as const).every(
          (k) =>
            (row[k] === undefined ? undefined : links.get(row[k])) ===
            original[k],
        ),
      "Evidence projection changed.",
    );
  }
  const viewHash = digest(view);
  const binding = digest({
    projection: "observation-view-v1",
    seal,
    through,
    viewHash,
    evaluator: command.evaluator,
    round: command.round,
    capabilities: [...command.capabilities].sort(),
  });
  return {
    view,
    viewHash,
    binding,
    seal,
    full,
    through,
    available,
    links,
    sources,
    duties,
    events,
    streams,
    response,
    state,
    records: input.records,
  };
}
export type Projection = ReturnType<typeof replayObservation>;

/** Verify the exact serialized role input again at the point of use. */
export function verifyRoleView(
  f: FrozenObservation,
  command: ObservationReplay,
  view: unknown,
  binding: string,
) {
  const expected = replayObservation(f, command);
  requireValid(
    binding === expected.binding && digest(view) === expected.viewHash,
    "Stale or altered role projection.",
  );
  return expected.view;
}
