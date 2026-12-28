import { isDeepStrictEqual } from "node:util";
import { digest } from "../core/digest.ts";

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export type FactsAdapter<Source, Facts, Reply, Result> = {
  version: string;
  project: (source: Source) => Source;
  derive: (id: string, source: Source) => Facts;
  extract: (reply: Reply) => { instructions: string; text: string };
  compare: (facts: Facts, reply: Reply, claims: unknown) => Result;
};

// The adapter owns the domain vocabulary. The profile owns isolation, ordering
// and reuse. A single immutable fact set can be bound to multiple replies.
export function createFactsFirst<S, F, R, G>(
  adapter: FactsAdapter<S, F, R, G>,
) {
  function establish(id: string, source: S) {
    const input = freeze(structuredClone(adapter.project(source)));
    const factSet = {
      version: adapter.version,
      id,
      sourceHash: digest(input),
      facts: adapter.derive(id, input),
    };
    return freeze({ ...factSet, hash: digest(factSet) });
  }
  type Snapshot = ReturnType<typeof establish>;
  function checkSnapshot(s: Snapshot, id: string, source: S) {
    if (!isDeepStrictEqual(s, establish(id, source)))
      throw Error("Changed fact snapshot or source");
  }
  function proseInput(reply: R) {
    const { instructions, text } = adapter.extract(reply);
    if (
      typeof text !== "string" ||
      !text.trim() ||
      typeof instructions !== "string" ||
      !instructions.trim()
    )
      throw Error("Invalid extraction input");
    return { instructions, text };
  }
  function checkClaims(s: Snapshot, reply: R, claims: unknown) {
    const { hash, ...sealed } = s;
    if (hash !== digest(sealed) || s.version !== adapter.version)
      throw Error("Changed fact snapshot");
    return adapter.compare(s.facts, reply, claims);
  }
  // Callers must supply a lazy loader. The evidence stage runs to completion
  // before any of the response fields can enter this workflow.
  function prepare(id: string, source: S, load: () => R[]) {
    const snapshot = establish(id, source);
    const jobs = load().map((reply) => ({
      request: proseInput(reply),
      grade: (claims: unknown) => checkClaims(snapshot, reply, claims),
    }));
    return { snapshot, jobs };
  }
  return { establish, checkSnapshot, proseInput, checkClaims, prepare };
}
