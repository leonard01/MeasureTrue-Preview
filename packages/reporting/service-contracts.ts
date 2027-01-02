import { digest } from "../core/digest.ts";
import type { Assessment } from "../contracts/observations.ts";
import { auditField } from "../oracle/field-service.ts";
import {
  isField,
  serviceHistory,
  servicePlan,
} from "../projects/service-contracts.ts";
import { auditService } from "../oracle/service-contracts.ts";
import { reportObservation } from "./observations.ts";
export function scoreService(
  plan: ReturnType<typeof servicePlan>,
  index: number,
  findings: Assessment["findings"],
) {
  const { history, tp, hash } = plan.tasks[index],
    h = plan.histories[history];
  const { frozen, command, projection, view } = serviceHistory(
    h.test,
    h.arm,
    tp,
    plan.round,
  );
  if (
    h.seal !== frozen.seal ||
    digest(view) !== digest(h.view) ||
    hash !== digest([frozen.seal, tp, plan.round, view])
  )
    throw Error("Changed service projection");
  const reference = isField(h.test) ? auditField(frozen) : auditService(frozen);
  const outcomes = reportObservation(frozen, command, {
    binding: projection.binding,
    findings,
  }).outcomes.map((o) => {
    const expected = reference.grades[o.alias as keyof typeof reference.grades];
    const result = !o.finding
      ? "missing"
      : o.finding.grade === "UNCERTAIN"
        ? "held"
        : !o.grade
          ? "unsupported"
          : o.grade === expected
            ? "verified"
            : o.grade === "PASS"
              ? "false pass"
              : "false fail";
    return { duty: o.alias, expected, finding: o.finding, result, gap: o.gap };
  });
  return {
    test: h.test,
    arm: h.arm,
    tp,
    seal: h.seal,
    binding: projection.binding,
    provisional: true,
    reference,
    outcomes,
    verified: outcomes.every((x) => x.result === "verified"),
  };
}
