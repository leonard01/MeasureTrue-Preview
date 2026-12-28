export type Phase = "expectation" | "replies";
export type Assumption = { duty: string; claim: string; evidence: string[] };
export type Verdict = {
  answers: Record<string, string>;
  reason: string;
  assumptions?: Assumption[];
  originalAnswers?: Record<string, string>;
};
export type AuditCall = {
  inputHash?: string;
  test: string;
  phase: Phase;
  started: string;
  elapsedMs: number;
  queueMs: number;
  attempt: string;
  model: string;
  usage?: { input: number; output: number; total: number; reasoning?: number };
  rows?: Record<string, Verdict>;
  failure?: string;
};
export type Pin = { id: string; revision: number; version: number };
export type FindingReview = {
  rationale?: string;
  index: number;
  choice: "keep" | "amend" | "reopen" | "apply";
  at: string;
};
export type FindingCommand = Omit<FindingReview, "at"> & {
  key: string;
  sequence: number;
};
export type AuditRun = {
  reused?: AuditCall[];
  history?: {
    key: string;
    test: string;
    revision: number;
    detail: string;
    at: string;
  }[];
  key: string;
  pins: Pin[];
  started: string;
  finished?: string;
  calls: AuditCall[];
  reviews?: FindingReview[];
  status: "running" | "incomplete" | "complete";
};
export type Comparison = {
  assumptions?: Assumption[];
  parentItem?: number;
  reversal?: { previous: string; revision: number; priorApproved: string };
  change?: { linked: number };
  test: string;
  item: number;
  duty: string;
  label: string;
  approved: string;
  independent: string;
  reason: string;
  checkConflict: boolean;
  conflicts?: {
    reply: string;
    decision: string;
    grade: string;
    reason: string;
  }[];
};
export type AuditReport = {
  enabled: boolean;
  ready: boolean;
  key: string;
  run?: AuditRun;
  comparisons: Comparison[];
};
export function needsReview(c: Comparison) {
  return (
    c.parentItem === undefined &&
    (c.approved !== c.independent ||
      c.checkConflict ||
      !!c.conflicts?.length ||
      c.independent === "UNCERTAIN")
  );
}
