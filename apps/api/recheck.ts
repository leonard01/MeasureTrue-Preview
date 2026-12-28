import { randomUUID } from "node:crypto";
import type { Recheck } from "../../packages/contracts/diagnostics.ts";
import { blindInput, parseVerdicts } from "../../packages/oracle/blind.ts";
import { digest, evidenceVersion } from "../../packages/oracle/evidence.ts";
import { freezeExamples, pin } from "../../packages/execution/index.ts";
import type { Sample } from "../../packages/oracle/pack.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import type { Provider } from "./provider.ts";

// Fresh independent checks against an existing approval. Never amend the approval.
export async function recheck(
  store: Awaited<ReturnType<typeof openStore>>,
  sample: Sample,
  provider: Provider,
) {
  const state = await store.read(sample);
  const examples = freezeExamples(sample, state);
  const started = new Date().toISOString();
  const calls: Recheck["calls"] = [];
  let halt = false;
  async function cycle(pass: "A" | "B") {
    for (const phase of ["expectation", "replies"] as const) {
      if (halt) return;
      const input = blindInput(sample, phase);
      const start = Date.now();
      const base = {
        test: sample.id,
        started: new Date(start).toISOString(),
        phase,
        pass,
        inputHash: digest(input),
      };
      try {
        const { answer, unknownOutcome, ...meta } = await provider(input);
        if (unknownOutcome) halt = true;
        const rows =
          meta.failure || unknownOutcome
            ? undefined
            : parseVerdicts(input, answer);
        calls.push({
          ...base,
          ...meta,
          elapsedMs: Date.now() - start,
          rows,
          failure: rows
            ? undefined
            : (meta.failure ?? "Invalid evidence assessment."),
        });
        if (!rows) return;
      } catch {
        halt = true;
        calls.push({
          ...base,
          elapsedMs: Date.now() - start,
          queueMs: 0,
          model: "",
          attempt: "",
          failure: "Interrupted. Check ledger before retrying.",
        });
        return;
      }
    }
  }
  await Promise.all([cycle("A"), cycle("B")]);
  const matched =
    calls.length === 4 &&
    calls.every(
      (c) =>
        c.rows &&
        Object.entries(c.rows).every(([key, r]) => {
          const item = key === "expectation" ? 0 : key.charCodeAt(0) - 64;
          return Object.entries(r.answers).every(
            ([duty, a]) =>
              a !== "UNCERTAIN" && a === state.reviews[item].answers[duty],
          );
        }),
    );
  const review: Recheck = {
    id: randomUUID(),
    started,
    finished: new Date().toISOString(),
    calls,
    pin: pin(sample, state),
    matched,
    inputHashes: examples.map((e) => e.inputHash!),
    evidenceVersion,
  };
  await store.recordReview(review);
  return review;
}
