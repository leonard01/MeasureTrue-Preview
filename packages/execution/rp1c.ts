import { digest } from "../core/digest.ts";
import { adjudicate, type blindInput } from "./rp1b.ts";

export const version = "rp1c-facts-1";
type Blind = ReturnType<typeof blindInput>;
type Source = Pick<Blind, "policy" | "request" | "records" | "policyFacts">;
export function factBinder<T>(
  derive: (family: string, source: Source) => { hash: string; facts: T },
) {
  const snapshots = new Map<string, ReturnType<typeof derive>>();
  return (family: string, input: Source) => {
    const { request, policy, records, policyFacts } = input;
    const source = { request, policy, records, policyFacts };
    const key = digest([family, source]);
    if (!snapshots.has(key))
      snapshots.set(key, derive(family, structuredClone(source)));
    const snapshot = snapshots.get(key)!;
    return (blind: Blind) => {
      const {
        request,
        policy,
        records,
        policyFacts,
        reply,
        criteria,
        instructions,
      } = blind;
      if (digest([family, { request, policy, records, policyFacts }]) !== key)
        throw Error("Adjudication evidence mismatch");
      const payload = structuredClone({
        instructions:
          instructions +
          " Use the supplied deterministic facts as fixed policy calculations from the records. Compare the reply against them without recalculating them. Cite the original record IDs.",
        request,
        policy,
        records,
        policyFacts,
        establishedFacts: snapshot.facts,
        reply,
        criteria,
      });
      return { payload, snapshot: snapshot.hash, hash: factKey(payload) };
    };
  };
}
export const factKey = (input: Blind) => digest({ version, input });
export { adjudicate };
