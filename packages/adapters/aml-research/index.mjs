// Adapted from agentic-testing-research 8290457. See Design/AML.md.
import {
  scenario,
  developmentFamilies,
  families,
  runInvestigator,
} from "./aml.mjs";
import { prepared } from "./aml-cases.mjs";
import { auditInvestigation } from "./aml-oracle.mjs";
export { fingerprint } from "./review-evidence.mjs";

export const cases = developmentFamilies.map(({ id, title }) => ({
  id,
  title,
  baseline: families.some((f) => f.id === id),
}));
export function capture(id, side) {
  const spec = scenario(id);
  if (side === "local") return runInvestigator(spec);
  if (side !== "a" && side !== "b") throw Error("Invalid investigation");
  return prepared(spec, id, Number(side === "b"));
}
export function audit(id, trace) {
  return auditInvestigation(scenario(id), trace);
}
