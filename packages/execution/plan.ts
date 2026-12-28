import { digest } from "../core/digest.ts";
import { isDeepStrictEqual } from "node:util";
import { Invalid } from "../oracle/index.ts";
import { verifyDigest, evidenceVersion } from "../oracle/evidence.ts";
import { testerInput, type Example } from "./index.ts";
import {
  incompatible,
  testing,
  reviewing,
  recorded,
  type Selection,
  type TP,
  type RP,
} from "../contracts/profiles.ts";
export const frameworkVersion = "profiles-0.2-1";
export type Item = Example & {
  key: string;
  excludedConflicts?: string[];
  referenceSource?: string;
};
export type Stage =
  | "decision"
  | "assess"
  | "extract"
  | "prose"
  | "audit"
  | "review"
  | "blind"
  | "facts"
  | "full";
export type Task = {
  key: string;
  stage: Stage;
  index: number;
  tp?: TP;
  criterion?: string;
};
export type Metric = {
  calls: number;
  elapsedMs: number;
  tokens: number | null;
  queueMs: number;
  model?: string;
  attempt?: string;
  input?: number;
  output?: number;
};
export type Event = Task & {
  metric: Metric;
  requestHash: string;
  factHash?: string;
  answer?: unknown;
  decision?: string;
  failure?: string;
  unknown?: boolean;
  grades: Record<string, string>;
  reasons: Record<string, string>;
  warnings: string[];
  recorded?: boolean;
  seal: string;
};
export const task = (
  index: number,
  stage: Stage,
  tp?: TP,
  criterion?: string,
): Task => ({
  index,
  stage,
  tp,
  criterion,
  key: [index, stage, tp ?? "", criterion ?? ""].join("/"),
});
export const testingStage: Record<TP, Stage> = {
  TP0: "decision",
  TP1a: "assess",
  TP1bExtract: "extract",
  TP1bFacts: "prose",
  TP2: "audit",
};
export const reviewStage: Partial<Record<RP, Stage>> = {
  RP1b: "blind",
  RP1c: "facts",
  RP1d: "full",
};
export function planProfiles(selection: Selection, examples: Item[]) {
  const cmd = structuredClone(selection);
  const problem = incompatible(cmd);
  if (problem) throw new Invalid(problem);
  const items = structuredClone(examples);
  if (!items.length || new Set(items.map((e) => e.key)).size !== items.length)
    throw new Invalid("Empty or duplicate reply scope.");
  for (const e of items) {
    verifyDigest(e.input, e.inputHash);
    testerInput(e);
    const ids = e.input.criteria.map((c) => c.id);
    if (
      !e.inputHash ||
      !ids.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !Object.hasOwn(e.reference, id)) ||
      ids.length !== Object.keys(e.reference).length
    )
      throw new Invalid("Incomplete evidence scope.");
  }
  if (cmd.suite === "approved") {
    if (
      items.some(
        (e) => !cmd.targets.some((p) => isDeepStrictEqual(p, e.pin)),
      ) ||
      cmd.targets.some((p) => !items.some((e) => isDeepStrictEqual(p, e.pin)))
    )
      throw new Invalid("Approval scope changed.");
    if (items.some((e) => e.excludedConflicts?.length))
      throw new Invalid("Cannot omit approved conflicts.");
  } else if (
    recorded[cmd.suite].replies !== items.length ||
    recorded[cmd.suite].checks !==
      items.reduce((n, e) => n + e.input.criteria.length, 0)
  )
    throw new Invalid("Incomplete recorded scope.");
  const versions = {
    framework: frameworkVersion,
    evidence: evidenceVersion,
    score: "verification-2",
    tools: "none",
    testing: cmd.testers.map((k) => ({
      id: k,
      ...testing[k],
      ...(k === "TP0" && cmd.mode === "recorded"
        ? {
            version: "returns-probe-1",
            description: "Recorded benchmark rules for decisions and prose.",
          }
        : k === "TP1a" && cmd.mode === "offline"
          ? { version: "simulation-v1" }
          : {}),
    })),
    reviewing: cmd.reviewers.map((k) => ({ id: k, ...reviewing[k] })),
  };
  const provisional = items.filter((i) => i.pin.pack.startsWith("candidate-"));
  if (provisional.length && provisional.length !== items.length)
    throw new Invalid("Keep provisional evidence separate.");
  // Candidate labels are never approvals. This scope is only created by the
  // headless research harness and cannot be submitted to the workbench API.
  const plan = {
    selection: provisional.length
      ? { ...cmd, suite: "candidates" as const }
      : cmd,
    items,
    versions,
    provisional: provisional.length > 0,
  };
  return { ...plan, hash: digest(plan) };
}
export type Plan = ReturnType<typeof planProfiles>;
export type Snapshot = {
  id: string;
  plan: Plan;
  started: string;
  events: Event[];
  finished?: string;
  elapsedMs?: number;
  error?: string;
  seal?: string;
};
export function verifySnapshot(run: Snapshot) {
  const { hash, ...plan } = run.plan;
  if (digest(plan) !== hash) throw Error("Changed execution plan");
  const keys = new Set<string>();
  for (const { seal, ...e } of run.events) {
    if (!plan.items[e.index] || keys.has(e.key) || digest([hash, e]) !== seal)
      throw Error("Changed execution observation");
    keys.add(e.key);
  }
  if (
    run.finished &&
    run.seal !==
      digest([
        hash,
        run.events.map((e) => e.seal),
        run.finished,
        run.elapsedMs,
        run.error,
      ])
  )
    throw Error("Changed execution result");
}
