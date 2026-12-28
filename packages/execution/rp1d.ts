import { digest } from "../core/digest.ts";
import { reviewInput } from "./rp1.ts";
import { blindInput } from "./rp1b.ts";
import { factBinder } from "./rp1c.ts";
import type { Evidence } from "./index.ts";

export const version = "rp1d-all-1";
export { adjudicate } from "./rp1b.ts";
export const requestKey = (payload: object) => digest({ version, payload });

// The caller provides raw source evidence and loads the response only after
// the calculation has been bound. No tester verdict or routing input is needed.
export function createFullReview<T>(
  derive: Parameters<typeof factBinder<T>>[0],
) {
  const bind = factBinder(derive);
  return (
    family: string,
    source: Omit<Evidence, "reply">,
    loadReply: () => Evidence["reply"],
  ) => {
    const { request, policy, policyFacts, records, criteria } = source;
    const established = bind(family, { request, policy, policyFacts, records });
    const reply = loadReply();
    const e = reviewInput(
      { request, policy, policyFacts, records, criteria, reply },
      {},
    );
    return e.criteria.map(({ id }) => {
      const { payload, snapshot } = established(blindInput(e, id));
      return { id, payload, snapshot, hash: requestKey(payload) };
    });
  };
}
