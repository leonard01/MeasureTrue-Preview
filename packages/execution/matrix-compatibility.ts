import type { Network } from "../contracts/matrix.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import type { Example } from "./index.ts";
import { bindReply, replyTools } from "./capability-bindings.ts";
import { checkStage, delivered, planCompatibility } from "./compatibility.ts";

// The response adapter sees only the original inputs. It never reads the
// Oracle's decisions, exclusions, reply names or the approval digest.
function bind(
  g: Network,
  item: Example,
  extract: boolean,
  configuration: string,
) {
  const input = item.input;
  const tools = replyTools(input, extract);
  return bindReply(
    input,
    {
      test: item.pin.id,
      testRevision: digest([
        item.pin.revision,
        item.pin.version,
        input.criteria,
        input.request,
        input.records,
      ]),
      configuration: digest([g, configuration]),
      adapter: "reply-v1",
      tools,
      permissions: tools.map((t) => t.permission),
    },
    [g.tp, g.rp],
  );
}
// Expose reasons at selection time, including combinations the strict
// approved matrix runner would refuse. This does not dispatch or approve.
export function inspectMatrix(
  graphs: Network[],
  items: Example[],
  extract: boolean,
  configuration: string,
) {
  return graphs.map((g) => ({
    network: g.id,
    replies: items.map((item, index) => {
      const input = bind(g, item, extract, configuration);
      const plan = planCompatibility(input);
      const first = checkStage(plan, input, 0);
      return {
        index,
        seal: plan.seal,
        selection: plan.selection,
        first: first.decision,
        pending: [g.rp],
      };
    }),
  }));
}
export function matrixChecks(
  graphs: Network[],
  items: Example[],
  extract: boolean,
  configuration: string,
) {
  return graphs.map((g) =>
    items.map((item) => {
      const input = bind(g, item, extract, configuration);
      const plan = planCompatibility(input);
      const check = checkStage(plan, input, 0);
      if (
        plan.selection.status === "incompatible" ||
        !check.decision.canDispatch
      )
        throw new Invalid("Incompatible inputs for " + g.id);
      return {
        plan: plan.seal,
        selection: plan.selection.status,
        decision: check.seal,
        ready: check.decision.ready,
      };
    }),
  );
}
export function verifyMatrixStage(
  g: Network,
  item: Example,
  extract: boolean,
  configuration: string,
  pin: string,
  prior?: { findings: Record<string, unknown>; failure?: string },
) {
  const input = bind(g, item, extract, configuration);
  const plan = planCompatibility(input);
  if (plan.seal !== pin)
    throw new Invalid("Stale compatibility plan. Refresh the selection.");
  const output = prior
    ? delivered(
        input,
        prior.failure ? [] : Object.keys(prior.findings),
        prior.findings,
      )
    : undefined;
  return checkStage(plan, input, prior ? 1 : 0, output);
}
