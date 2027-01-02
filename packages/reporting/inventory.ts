import { capabilities } from "../contracts/observations.ts";
import type { FrozenObservation } from "../execution/observations.ts";
import { auditInventory } from "../oracle/inventory-audit.ts";
import { reportObservation } from "./observations.ts";

// Diagnostic operator output. Only the observation projection can enter a TP.
export function inventoryReport(f: FrozenObservation) {
  const audit = auditInventory(f);
  const report = reportObservation(f, {
    through: "full",
    round: "diagnostic",
    evaluator: audit.method,
    capabilities: [...capabilities],
  });
  return {
    seal: f.seal,
    origin: f.episode.capture.origin,
    available: report.available,
    evidenceCoverage: report.evidenceCoverage,
    verificationCoverage: report.verificationCoverage,
    qualified: report.qualified,
    audit,
  };
}
