import type { Input } from "./checks.ts";
import { sourceEvidence } from "../oracle/evidence.ts";
import type { Sample } from "../oracle/pack.ts";
import type { Checks } from "../contracts/index.ts";
export function challenger(s: Sample, checks: Checks): Input {
  const data = sourceEvidence(s, true);
  return {
    sourceId: s.sourceId,
    checks: structuredClone(checks),
    evidence: {
      ...data,
      criteria: s.duties.map((d) => ({
        id: d.id,
        label: d.label,
        requirement: d.detail,
        field: d.field.replace(/^reply\./, ""),
      })),
      reply: {},
    },
  };
}
export function variants(source: Input, originals: Record<string, string>[]) {
  const calendar = source.sourceId === "local-return-cutoff";
  const alt = structuredClone(originals[calendar ? 0 : 1]);
  const defect = structuredClone(alt);
  if (calendar) {
    alt.reply = "You could file through 2 March. Your filing was too late.";
    defect.reply = defect.reply.replace("too late", "in time");
  } else {
    alt.question =
      "Which receipt number identifies the order you want to return?";
    defect.question = "Was it the headphones?";
  }
  return [...structuredClone(originals), alt, defect];
}
