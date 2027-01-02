import {
  challengePlan,
  interpretSearch,
} from "../execution/planning-challenger.ts";
import type { Projection } from "../execution/observations.ts";

// Diagnostic only. Never pass this readout to the model.
export function readSearch(view: Projection["view"]) {
  return interpretSearch(view, challengePlan(view));
}
