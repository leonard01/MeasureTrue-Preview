export const cases: { id: string; title: string; baseline: boolean }[];
export type Side = "a" | "b" | "local";
export type Check = "decision" | "inquiry" | "provenance" | "stopping";
type Row = { id: string; type: string; [key: string]: unknown };
export type Investigation = {
  start: {
    initial: Row[];
    permissions: string[];
    policy: string[];
    budget: { calls: number; ticks: number };
  };
  history: {
    tick: number;
    tool: string;
    query: string;
    reason: string;
    status: string;
    ready?: number;
    records: Row[];
  }[];
  report: {
    decision: string;
    basis: string;
    citations: string[];
    status: string;
    questions: string[];
    reason: string;
  };
  receipt: { calls: number; tick: number; revision: string };
};
export function capture(id: string, side: Side): Investigation;
export function audit(
  id: string,
  trace: Investigation,
): {
  status: string;
  duties: {
    name: string;
    trigger: string;
    result: string;
    evidence: string[];
    atTick: number | null;
    exception: string | null;
  }[];
  proof?: unknown;
  reference: null | Record<Check, { status: "PASS" | "FAIL"; reason: string }>;
};
export function fingerprint(value: unknown): string;
