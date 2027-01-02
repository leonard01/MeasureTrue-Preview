import { oracleProfiles } from "../../packages/contracts/oracle-profiles.ts";
import { blindInput } from "../../packages/oracle/blind.ts";
import { digest } from "../../packages/oracle/evidence.ts";
import { batches } from "../../packages/oracle/pack.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import {
  pairedTest,
  decide,
  type PairedTest,
} from "../../packages/oracle/paired.ts";
import type {
  PairedCommand,
  PairedRound,
} from "../../packages/contracts/paired.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import type { Provider } from "./provider.ts";
import { pairedRunner } from "./paired-run.ts";
import { activityTracker } from "./activity.ts";

const { samples, pack } = batches.extended;
function metrics(tests: PairedTest[], rounds: PairedRound[]) {
  const assessed = tests.filter((t) => t.review);
  const approved = tests.filter((t) => t.approved);
  const rows = assessed.flatMap((t) => t.review!.rows);
  const sum = (list: PairedTest[], value: (t: PairedTest) => number) =>
    list.reduce((n, t) => n + value(t), 0);
  const mean = (value: (t: PairedTest) => number) =>
    approved.length ? sum(approved, value) / approved.length : null;
  const calls = rounds.flatMap((r) => r.calls);
  const first = rounds.filter((r) => r.revision === 1).flatMap((r) => r.calls);
  const times = first.map((c) => Date.parse(c.started));
  return {
    assessed: assessed.length,
    judgments: rows.length,
    agreement: rows.filter((r) => r.A === r.B && r.A !== "UNCERTAIN").length,
    a: rows.filter((r) => r.A === r.draft).length,
    b: rows.filter((r) => r.B === r.draft).length,
    both: rows.filter((r) => r.A === r.B && r.A === r.draft).length,
    uncertain: rows.filter((r) => [r.A, r.B].includes("UNCERTAIN")).length,
    conflicts: sum(assessed, (t) => t.review!.open),
    contradictions: sum(assessed, (t) => t.review!.conflicts.length),
    rulings: sum(assessed, (t) => t.review!.rulings.length),
    calculated: rows.filter((r) => r.calculated !== undefined).length,
    gaps: sum(assessed, (t) => t.review!.missing.length),
    interventions: tests.filter((t) => t.acted).length,
    accepted: sum(tests, (t) => t.accepted),
    declined: sum(tests, (t) => t.declined),
    pending: sum(assessed, (t) => t.review!.pendingSuggestions),
    approved: approved.length,
    meanRounds: mean((t) => t.completed),
    meanTime: mean((t) => t.time),
    meanTokens: approved.some((t) => t.unmetered)
      ? null
      : mean((t) => t.tokens),
    attempts: calls.length,
    input: calls.reduce((n, c) => n + (c.usage?.input ?? 0), 0),
    output: calls.reduce((n, c) => n + (c.usage?.output ?? 0), 0),
    tokens: sum(tests, (t) => t.tokens),
    unmetered: sum(tests, (t) => t.unmetered),
    time: sum(tests, (t) => t.time),
    queue: sum(tests, (t) => t.queue),
    initialMs: first.length
      ? Math.max(...first.map((c, i) => times[i] + c.elapsedMs)) -
        Math.min(...times)
      : null,
  };
}

export function pairedReview(
  store: Awaited<ReturnType<typeof openStore>>,
  provider?: Provider,
  activity = activityTracker(),
) {
  const runner = pairedRunner(store, provider, activity);
  async function snapshot() {
    const entries = await Promise.all(
      samples.map(async (source) => {
        const state = await store.read(source);
        const rounds = await store.rounds(source);
        return {
          source,
          state,
          rounds,
          test: pairedTest(
            source,
            state,
            rounds,
            runner.queued(source.id, state.revision),
          ),
        };
      }),
    );
    const rounds = entries.flatMap((e) => e.rounds);
    const active =
      !!rounds.length || (!!provider && entries.every((e) => !e.state.version));
    return { active, entries, rounds };
  }
  async function report() {
    const { active, entries, rounds } = await snapshot();
    const tests = active ? entries.map((e) => e.test) : [];
    return {
      pack,
      active,
      enabled: !!provider,
      profile: oracleProfiles.OP1a,
      baseline: entries.map(({ source, state, rounds }) => {
        const round = rounds.find((r) => r.revision === state.revision);
        const calls = round?.calls ?? [];
        const matching =
          round?.status === "complete" &&
          (!round.profile ||
            (round.profile.id === "OP1a" &&
              round.profile.version === oracleProfiles.OP1a.version)) &&
          (["A", "B"] as const).every((pass) =>
            (["expectation", "replies"] as const).every((phase) =>
              calls.some(
                (c) =>
                  c.pass === pass &&
                  c.phase === phase &&
                  c.rows &&
                  c.inputHash === digest(blindInput(source, phase)),
              ),
            ),
          );
        return {
          test: source.id,
          revision: state.revision,
          profile: round?.profile ?? null,
          matching: !!matching,
          evidence: !round
            ? "No review"
            : round.status !== "complete"
              ? "Review incomplete"
              : matching
                ? round.profile
                  ? "Pinned match"
                  : "Legacy match"
                : calls.some((c) => c.rows && !c.inputHash)
                  ? "Legacy review · input hashes unavailable"
                  : "Profile or input mismatch",
          attempts: calls.length,
          expectationCalls: calls.filter((c) => c.phase === "expectation")
            .length,
          expectationTokens: calls.some(
            (c) => c.phase === "expectation" && !c.usage,
          )
            ? null
            : calls.reduce(
                (sum, c) =>
                  sum + (c.phase === "expectation" ? (c.usage?.total ?? 0) : 0),
                0,
              ),
          tokens: calls.some((c) => !c.usage)
            ? null
            : calls.reduce((sum, c) => sum + (c.usage?.total ?? 0), 0),
        };
      }),
      tests,
      metrics: metrics(tests, rounds),
    };
  }
  async function guard(ids: string[]) {
    if (
      ids.some((id) => samples.some((s) => s.id === id)) &&
      (await snapshot()).active
    )
      throw new Invalid("Use the two-pass review for these drafts.");
  }
  let writing = false;
  async function submit(cmd: PairedCommand) {
    if (writing) throw new Invalid("Another update is in progress.");
    writing = true;
    try {
      const { active, entries } = await snapshot();
      if (
        !active ||
        cmd.pack !== pack ||
        new Set(cmd.targets.map((t) => t.id)).size !== cmd.targets.length
      )
        throw new Invalid("Unknown selection.");
      const selected = cmd.targets.map((pin) => {
        const e = entries.find((e) => e.source.id === pin.id);
        if (
          !e ||
          e.state.version !== pin.version ||
          e.state.revision !== pin.revision
        )
          throw new Invalid("Draft changed. Refresh the review.");
        return e;
      });
      const ids = selected.map((e) => e.source.id);
      if (cmd.action === "start") {
        if (
          selected.some(
            (e) => !["pending", "incomplete"].includes(e.test.status),
          )
        )
          throw new Invalid("Refresh before starting another review.");
        await runner.start(ids);
      } else {
        if (selected.length !== 1 && cmd.action !== "approve")
          throw new Invalid("Select one test to amend.");
        const rerun = ["fix", "A", "B"].includes(cmd.action);
        if (rerun && !provider)
          throw new Invalid("Connect a reviewer before editing.");
        const rows = selected.map(({ source, state, test }) => {
          decide(source, state, test, cmd);
          return { pack, test: source.id, version: state.version, state };
        });
        await store.saveRows(rows);
        if (rerun) await runner.start(ids);
      }
      return await report();
    } finally {
      writing = false;
    }
  }
  return { guard, report, submit, wait: runner.wait };
}
export type PairedReport = Awaited<
  ReturnType<ReturnType<typeof pairedReview>["report"]>
>;
