import { digest } from "../core/digest.ts";
export { digest };
import { isDeepStrictEqual } from "node:util";
import starter from "../../examples/customer-returns/source.json" with { type: "json" };
import extension from "../../examples/customer-returns/extended.json" with { type: "json" };
import type { Sample } from "./pack.ts";
import type { Facts } from "../contracts/index.ts";

export const evidenceVersion = "source-v2";
export type PolicyFacts = Record<string, unknown>;
type SourceView = {
  request: string;
  policy: string;
  policyFacts: PolicyFacts;
  records: Facts[];
};
const sources = structuredClone([...starter.examples, ...extension.examples]);
function requireSame(actual: unknown, expected: unknown, where: string) {
  if (!isDeepStrictEqual(actual, expected))
    throw Error("Framework evidence mismatch · " + where);
}
// Compare against the unprojected fixture, independently of the pack mapper.
export function sourceEvidence(s: Sample, masked = false): SourceView {
  const raw = s.source ?? sources.find((x) => x.id === s.sourceId);
  if (!raw) throw Error("Unknown evidence source");
  const {
    request,
    instructions,
    policy = {},
    records,
    ...extra
  } = raw.input as {
    request: string;
    instructions: string;
    policy?: PolicyFacts;
    records: Facts[];
  };
  requireSame(extra, {}, "unmapped input");
  requireSame(
    [s.request, s.policy, s.records],
    [request, instructions, records],
    "source facts",
  );
  requireSame(
    s.replies.map((r) => r.answer),
    raw.replies.map((r) => r.answer),
    "reply evidence",
  );
  const policyFacts = structuredClone(policy);
  const mapped = structuredClone(records);
  if (masked) {
    const ids = new Map(mapped.map((r, i) => [r.id, "E" + (i + 1)]));
    for (const r of mapped) r.id = ids.get(r.id)!;
    const weekdays = policyFacts.weekdayEvidence as
      { candidateOrderIds: string[] } | undefined;
    if (weekdays)
      weekdays.candidateOrderIds = weekdays.candidateOrderIds.map((id) => {
        const next = ids.get(id);
        if (!next) throw Error("Unknown policy record");
        return next;
      });
  }
  return { request, policy: instructions, policyFacts, records: mapped };
}
export function verifyEvidence(
  s: Sample,
  view: Partial<SourceView>,
  masked = false,
) {
  const { request, policy, policyFacts, records } = view;
  const raw = s.source ?? sources.find((x) => x.id === s.sourceId);
  if (!raw || !records || !policyFacts)
    throw Error("Framework evidence mismatch · missing facts");
  // Round-trip the projected values rather than trusting a second call to the same mapper.
  const original = structuredClone({
    request,
    instructions: policy,
    policy: policyFacts,
    records,
  });
  if (masked) {
    const restore = (alias: string) => {
      const i = original.records.findIndex((r) => r.id === alias);
      if (i < 0 || !raw.input.records[i])
        throw Error("Framework evidence mismatch · unknown alias");
      return raw.input.records[i].id;
    };
    const links = original.policy.weekdayEvidence as
      { candidateOrderIds: string[] } | undefined;
    if (links) links.candidateOrderIds = links.candidateOrderIds.map(restore);
    original.records.forEach((r, i) => {
      requireSame(r.id, "E" + (i + 1), "record identity");
      r.id = raw.input.records[i]?.id;
    });
  }
  requireSame(original, { policy: {}, ...raw.input }, "projected facts");
}
export function verifyDigest(view: unknown, hash: string | undefined) {
  if (!hash || digest(view) !== hash)
    throw Error("Framework evidence mismatch · frozen input");
}
