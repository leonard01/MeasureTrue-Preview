import { oracleValidationVersion } from "../../packages/oracle/response-validation.ts";
import { oracleProfiles } from "../../packages/contracts/oracle-profiles.ts";
import { batches } from "../../packages/oracle/pack.ts";
import { activityTracker } from "./activity.ts";
import { blindInput, parseVerdicts } from "../../packages/oracle/blind.ts";
import { digest } from "../../packages/oracle/evidence.ts";
import { Invalid } from "../../packages/oracle/index.ts";
import type {
  PairedCall,
  PairedRound,
} from "../../packages/contracts/paired.ts";
import type { Provider } from "./provider.ts";
import type { openStore } from "../../packages/persistence/index.ts";

type Store = Awaited<ReturnType<typeof openStore>>;
const batch = batches.extended;
export function pairedRunner(
  store: Store,
  provider?: Provider,
  activity = activityTracker(),
) {
  const name = (pass: string, phase: string) =>
    "Reviewer " +
    pass +
    " · " +
    (phase === "expectation" ? "Expectation" : "Replies");
  function register(rounds: PairedRound[]) {
    for (const r of rounds) {
      activity.clear("paired", r.test);
      for (const pass of ["A", "B"])
        for (const phase of ["expectation", "replies"])
          activity.add(
            "paired",
            r.test,
            name(pass, phase),
            r.calls.some(
              (c) => c.pass === pass && c.phase === phase && !!c.rows,
            ),
          );
    }
  }
  let active: Promise<void> | undefined;
  // Keep unstarted revisions pending on disk. A restart can then offer a
  // manual resume without replaying calls or mistaking a queue for a live run.
  const waiting: PairedRound[][] = [];
  const queued = (id: string, revision: number) =>
    waiting.some((job) =>
      job.some((r) => r.test === id && r.revision === revision),
    );
  async function execute(rounds: PairedRound[], call: Provider) {
    let halt = false;
    const queue = rounds.flatMap((round) =>
      (["A", "B"] as const).map((pass) => ({ round, pass })),
    );
    let saving = Promise.resolve();
    function save(round: PairedRound, entry?: PairedCall) {
      saving = saving.then(async () => {
        const next = {
          ...round,
          calls: entry ? [...round.calls, entry] : round.calls,
        };
        if (!entry || next.calls.filter((c) => c.rows).length === 4) {
          next.status =
            next.calls.filter((c) => c.rows).length === 4
              ? "complete"
              : "incomplete";
          next.finished = new Date().toISOString();
        }
        await store.saveRound(next, round);
        Object.assign(round, next);
      });
      return saving;
    }
    async function worker() {
      while (!halt && queue.length) {
        const { round, pass } = queue.shift()!;
        const sample = batch.samples.find((s) => s.id === round.test)!;
        for (const phase of ["expectation", "replies"] as const) {
          if (halt) return;
          if (
            round.calls.some(
              (c) => c.pass === pass && c.phase === phase && c.rows,
            )
          )
            continue;
          const input = blindInput(sample, phase);
          const start = Date.now();
          const base = {
            inputHash: digest(input),
            test: sample.id,
            pass,
            phase,
            started: new Date(start).toISOString(),
          };
          let entry: PairedCall;
          const done = activity.start("paired", sample.id, name(pass, phase));
          try {
            // The worker only receives the allowlisted source and criteria. No
            // results, test ids, pass identity or approved answers enter either call.
            const { answer, unknownOutcome, ...meta } = await call(input);
            if (unknownOutcome) halt = true;
            const rows =
              meta.failure || unknownOutcome
                ? undefined
                : parseVerdicts(input, answer);
            entry = {
              ...base,
              ...meta,
              elapsedMs: Date.now() - start,
              rows,
              ...(!unknownOutcome && !meta.failure
                ? {
                    responseAudit: {
                      version: oracleValidationVersion,
                      hash: digest([
                        oracleValidationVersion,
                        round.profile,
                        pass,
                        phase,
                        base.inputHash,
                        answer,
                      ]),
                      originalValid: !!rows,
                    },
                  }
                : {}),
              failure: rows
                ? undefined
                : (meta.failure ?? "Invalid or incomplete judgments."),
            };
          } catch {
            halt = true;
            entry = {
              ...base,
              elapsedMs: Date.now() - start,
              model: "",
              attempt: "",
              queueMs: 0,
              failure: "Reviewer interrupted. Check the shared ledger.",
            };
          }
          await save(round, entry);
          done(!!entry.rows);
          if (!entry.rows) break;
        }
      }
    }
    await Promise.all([worker(), worker()]);
    for (const round of rounds) {
      if (round.status === "complete") continue;
      await save(round);
      activity.finish("paired", round.test);
    }
    return !halt;
  }
  async function drain(first: PairedRound[], call: Provider) {
    let rounds = first;
    try {
      while (await execute(rounds, call)) {
        const next = waiting[0];
        if (!next) break;
        await store.claimRounds(next);
        waiting.shift();
        rounds = next;
      }
    } finally {
      // A call with an unknown outcome stops dispatch for the whole queue.
      waiting.length = 0;
      activity.finish("paired");
      active = undefined;
    }
  }
  async function start(ids: string[], initialOnly = false) {
    if (!provider) throw new Invalid("Connect a reviewer before starting.");
    const rounds: PairedRound[] = [];
    for (const s of batch.samples.filter((s) => ids.includes(s.id))) {
      const state = await store.read(s);
      if (queued(s.id, state.revision))
        throw new Invalid("This revision is already queued.");
      const existing = (await store.rounds(s)).find(
        (r) => r.revision === state.revision,
      );
      if (initialOnly && (state.version !== 0 || existing))
        throw new Invalid("Expected untouched drafts.");
      if (state.approved || (existing && existing.status !== "incomplete"))
        continue;
      if (
        existing?.calls.some(
          (c) => c.rows && c.inputHash !== digest(blindInput(s, c.phase)),
        )
      )
        throw new Invalid(
          "Cannot resume a partial review with different evidence.",
        );
      const profile = oracleProfiles.OP1a;
      if (
        existing?.profile &&
        (existing.profile.id !== profile.id ||
          existing.profile.version !== profile.version)
      )
        throw new Invalid("Cannot resume a different Oracle profile version.");
      rounds.push({
        profile,
        pack: batch.pack,
        test: s.id,
        revision: state.revision,
        started: existing?.started ?? new Date().toISOString(),
        status: "running",
        calls: existing?.calls ?? [],
      });
    }
    if (!rounds.length)
      throw new Invalid("No new or incomplete drafts to review.");
    if (active) {
      register(rounds);
      waiting.push(rounds);
      return;
    }
    await store.claimRounds(rounds);
    activity.clear("paired");
    register(rounds);
    active = drain(rounds, provider);
    void active.catch(() =>
      console.error("Review stopped while saving a checkpoint."),
    );
  }
  return { start, queued, wait: () => active };
}
