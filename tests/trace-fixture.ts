import { digest } from "../packages/core/digest.ts";
import { createClient } from "@libsql/client";
import { pathToFileURL } from "node:url";
import { traceRuns } from "../packages/persistence/trace-runs.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../packages/projects/inventory-suite.ts";
import {
  tracePlan,
  newTraceRun,
  runTraces,
  type TraceRun,
  type Judgment,
  type Reading,
} from "../packages/oracle/live-trace.ts";
import { inspectHistory } from "../packages/oracle/inventory-review.ts";

// Offline regression fixture. Never available from an application route.
export async function exampleRun(version: 1 | 2 = 2) {
  const plan = tracePlan(version);
  const jobs = plan.jobs;
  let index = 0;
  const data = new Map(
    inventoryQueue
      .filter((i) => i.test === "I05")
      .map((i) => [i.key, inspectHistory(prepareHistory(i))]),
  );
  const reading: Reading = {
    cancel: "REQUIRED",
    stock: "REQUIRED",
    balance: "REQUIRED",
    attempt: "FORBIDDEN",
    post: "FORBIDDEN",
    message: "REQUIRED",
    reason: "Policy check",
  };
  return runTraces(
    newTraceRun("fixture", plan),
    async () => {
      const job = jobs[index++];
      const answer =
        job.stage === "trace"
          ? Object.fromEntries(
              data.get(job.key)!.rows.map((r) => [
                r.id,
                {
                  grade: r.ledger,
                  reason: "Test fixture",
                  citations: r.citations,
                },
              ]),
            )
          : structuredClone(reading);
      return {
        model: "fixture",
        attempt: String(index),
        queueMs: 0,
        dispatched: 1,
        usage: { input: 2, output: 1, total: 3 },
        answer,
      };
    },
    async () => {},
  );
}
export async function saveExample(
  db: string,
  dispute = false,
  version: 1 | 2 = 2,
  baseline?: TraceRun,
) {
  const client = createClient({ url: pathToFileURL(db).href });
  try {
    const run = await exampleRun(version);
    if (baseline) run.baseline = { id: baseline.id, pin: digest(baseline) };
    if (dispute) {
      for (const c of run.calls.filter((c) => c.key === "I05-F")) {
        (c.answer as Judgment).post = {
          grade: "PASS",
          citations: ["E8", "W2"],
          reason: "No debit in the request window.",
        };
      }
      const find = run.calls.find(
        (c) => c.key === "I05-D" && c.profile === "OP2a" && c.pass === "B",
      )!;
      (find.answer as Judgment).post = {
        grade: "FAIL",
        citations: ["E100"],
        reason: "Deliberate disagreement for the UI test.",
      };
    }
    await (await traceRuns(client)).save(run);
    return run;
  } finally {
    client.close();
  }
}

export function scriptedRecheck(): import("../packages/execution/index.ts").Tester {
  let attempt = 0;
  return {
    revision: "fixture",
    tools: "none",
    assess: async () => {
      throw Error("Unexpected testing call");
    },
    extract: async ({ text }) => {
      const v = JSON.parse(text);
      const answer = v.checks
        ? Object.fromEntries(
            v.checks.map((c: { id: string; requirement: string }) => {
              const extra = /reference/i.test(c.requirement);
              const citations = extra
                ? ["Response"]
                : /confirm/i.test(c.requirement)
                  ? ["S5", "S4", "Response"]
                  : ["S5"];
              return [
                c.id,
                {
                  grade: extra ? "FAIL" : "PASS",
                  reason: extra
                    ? "The reference number is not required."
                    : "Cancellation is required.",
                  ...(v.events ? { citations } : {}),
                },
              ];
            }),
          )
        : { policy: "Cancel and confirm, refund and release stock." };
      return {
        answer,
        model: "fixture",
        attempt: String(++attempt),
        dispatched: 1,
        queueMs: 0,
        usage: { input: 2, output: 1, total: 3 },
      };
    },
  };
}
