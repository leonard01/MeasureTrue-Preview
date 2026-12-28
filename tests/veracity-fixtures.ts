import { operation } from "../packages/core/index.ts";
import { initial } from "../packages/oracle/index.ts";
import { sources } from "../packages/veracity/index.ts";
export function fixtures() {
  return sources.map((s) => {
    const state = initial(s);
    state.approved = true;
    state.version = 1;
    state.checks = Object.fromEntries(
      s.duties.map((d) => [
        d.id,
        operation(d, d.kind === "decision" ? "equals" : "assess"),
      ]),
    );
    [s.expected, ...s.replies.map((r) => r.reference)].forEach(
      (r, i) =>
        (state.reviews[i] = {
          answers: { ...r.answers },
          status: "verified",
          note: r.reason,
          evidence: r.evidence,
          confirmed: Object.keys(r.answers),
        }),
    );
    return state;
  });
}
