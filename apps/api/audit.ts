import { createHash } from "node:crypto";
import { activityTracker } from "./activity.ts";
import {
  needsReview,
  type FindingCommand,
} from "../../packages/contracts/blind.ts";
import type {
  AuditCall,
  AuditReport,
  AuditRun,
  Phase,
  Comparison,
} from "../../packages/contracts/blind.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import { batches, type Sample } from "../../packages/oracle/pack.ts";
import { Invalid, project, type State } from "../../packages/oracle/index.ts";
import { blindInput, parseVerdicts } from "../../packages/oracle/blind.ts";
import { digest } from "../../packages/oracle/evidence.ts";
import { gaps } from "../../packages/core/index.ts";
import type { Provider } from "./provider.ts";

type Store = Awaited<ReturnType<typeof openStore>>;
const phases: Phase[] = ["expectation", "replies"];
function sealed(run: AuditRun, test: string, phase: Phase) {
  return [...run.calls, ...(run.reused ?? [])].find(
    (c) => c.test === test && c.phase === phase && c.rows,
  )?.rows;
}
function compare(run: AuditRun, s: Sample, state: State): Comparison[] {
  const expectation = sealed(run, s.id, "expectation")!.expectation;
  const replies = sealed(run, s.id, "replies")!;
  // The reply pass derives its own expectation. Flag contradictions once,
  // against the expectation, without changing any of the original grades.
  const predicted = expectation.answers.decision;
  const conflictsByReply = s.replies.flatMap(({ name, answer }, i) => {
    const grade = replies[String.fromCharCode(65 + i)];
    const decision = answer.decision;
    if (
      predicted === "UNCERTAIN" ||
      grade.answers.decision === "UNCERTAIN" ||
      (grade.answers.decision === "PASS") === (decision === predicted)
    )
      return [];
    return [
      {
        reply: name,
        decision,
        grade: grade.answers.decision,
        reason: grade.reason,
      },
    ];
  });
  const conflicts = gaps(
    s.duties,
    state.checks,
    expectation.answers.decision,
    s.records,
  );
  const comparison: Comparison[] = [
    expectation,
    ...s.replies.map((_, i) => replies[String.fromCharCode(65 + i)]),
  ].flatMap((v, item) =>
    s.duties.map((d) => ({
      test: s.id,
      item,
      duty: d.id,
      label: d.label,
      approved: state.reviews[item].answers[d.id],
      independent: v.answers[d.id],
      assumptions: v.assumptions?.filter((a) => a.duty === d.id),
      reason: v.reason,
      checkConflict: item === 0 && conflicts.includes(d.id),
      conflicts:
        item === 0 && d.id === "decision" ? conflictsByReply : undefined,
    })),
  );
  for (const c of comparison) {
    if (
      c.approved === c.independent ||
      ["UNCERTAIN", "NA"].includes(c.independent) ||
      c.checkConflict
    )
      continue;
    // An equality grade is a consequence of the expected decision. A
    // conflicting grade cannot be saved as a free-standing override.
    if (
      c.duty === "decision" &&
      c.item > 0 &&
      c.independent !== grade(s, c.item, state.reviews[0].answers.decision)
    )
      continue;
    const linked =
      c.duty === "decision" && c.item === 0
        ? s.replies.filter(
            (_, i) =>
              state.reviews[i + 1].answers.decision !==
              grade(s, i + 1, c.independent),
          ).length
        : 0;
    c.change = { linked };
  }
  // Only group deterministic differences explained in full by the two
  // competing expectations. Independent semantic issues remain actionable.
  const root = comparison[0];
  if (
    root.approved !== predicted &&
    predicted !== "UNCERTAIN" &&
    root.independent === predicted
  ) {
    for (const row of comparison) {
      if (
        row.item > 0 &&
        row.duty === "decision" &&
        row.approved !== row.independent &&
        row.approved === grade(s, row.item, root.approved) &&
        row.independent === grade(s, row.item, predicted)
      ) {
        row.parentItem = 0;
        delete row.change;
      }
    }
  }
  return comparison;
}
function grade(s: Sample, item: number, decision: string) {
  return s.replies[item - 1].answer.decision === decision ? "PASS" : "FAIL";
}
function applyChange(
  source: Sample,
  state: State,
  row: Comparison,
  at: string,
) {
  const next = structuredClone(state);
  const edit = (item: number, duty: string, answer: string, reason: string) => {
    const judgment = next.reviews[item];
    if (judgment.answers[duty] === answer) return;
    judgment.answers[duty] = answer;
    judgment.changes = { ...judgment.changes, [duty]: reason };
    judgment.acceptedProposal = false;
    judgment.assisted = true;
    if (duty === "message") {
      delete judgment.messageResolution;
      if (next.messageResolutions) delete next.messageResolutions[item];
    }
  };
  edit(row.item, row.duty, row.independent, row.reason);
  if (row.item === 0 && row.duty === "decision") {
    source.replies.forEach((_, i) =>
      edit(
        i + 1,
        "decision",
        grade(source, i + 1, row.independent),
        "Recalculated against the revised decision " + row.independent + ".",
      ),
    );
  }
  const label = row.item
    ? "Reply " + String.fromCharCode(64 + row.item)
    : "Expectation";
  const detail =
    label +
    " · " +
    row.label +
    " · " +
    row.approved +
    " → " +
    row.independent +
    ". " +
    (row.change!.linked
      ? row.change!.linked + " linked decision grades recalculated. "
      : "") +
    "Independent reviewer · " +
    row.reason;
  next.log.push({
    at,
    version: ++next.version,
    revision: ++next.revision,
    who: "Local reviewer",
    label: "Reviewer change approved",
    detail,
    item: row.item,
    accepted: structuredClone(next.reviews),
    checks: next.checks,
  });
  if (!project(source, next).ready)
    throw new Invalid("This change requires a manual check revision.");
  return { next, detail };
}
export function auditor(
  store: Store,
  provider?: Provider,
  batch = batches.starter,
  activity = activityTracker(),
) {
  const { samples, pack } = batch;
  const area = batch === batches.extended ? "extended" : "starter";
  const taskName = (p: Phase) =>
    p === "expectation" ? "Expectation" : "Replies";
  let active: Promise<void> | undefined;
  function compatible(run: AuditRun) {
    return [...run.calls, ...(run.reused ?? [])].every((c) => {
      const s = samples.find((x) => x.id === c.test);
      return !c.rows || (!!s && c.inputHash === digest(blindInput(s, c.phase)));
    });
  }
  function identity(states: State[]) {
    const pins = samples.map(({ id }, i) => ({
      id,
      revision: states[i].revision,
      version: states[i].version,
    }));
    const ready = states.every(
      (state, i) => state.approved && project(samples[i], state).ready,
    );
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          "blind-v1",
          pack,
          pins,
          states.map((s) => [s.checks, s.reviews]),
        ]),
      )
      .digest("hex");
    return { key, ready, pins };
  }
  async function snapshot() {
    const states = await Promise.all(samples.map((s) => store.read(s)));
    const { key, ready, pins } = identity(states);
    return {
      states,
      key,
      ready,
      pins,
      run: ready ? await store.audit(key) : undefined,
    };
  }
  async function report(): Promise<AuditReport> {
    const { states, key, ready, run } = await snapshot();
    const comparisons =
      run?.status === "complete"
        ? samples.flatMap((s, i) => compare(run, s, states[i]))
        : [];
    if (run?.history?.length && comparisons.length) {
      // Compare the same duty and reply in this test's last independently
      // assessed rounds. A reused result in another test's round is not a vote.
      for (const row of comparisons.filter(needsReview)) {
        if (
          row.approved === row.independent ||
          ["UNCERTAIN", "NA"].includes(row.independent)
        )
          continue;
        for (const previous of run.history.toReversed()) {
          if (previous.test !== row.test) continue;
          const prior = await store.audit(previous.key);
          const pin = prior?.pins.find((p) => p.id === row.test);
          if (!prior || !pin) break;
          const before = await store.atVersion(pin);
          const priorApproved = before?.reviews[row.item]?.answers[row.duty];
          // An unrelated edit to the same test must not erase a reversal.
          if (priorApproved === row.approved) continue;
          const verdict = sealed(
            prior,
            row.test,
            row.item ? "replies" : "expectation",
          )?.[row.item ? String.fromCharCode(64 + row.item) : "expectation"];
          const previousAnswer = verdict?.answers[row.duty];
          if (
            previousAnswer === row.approved &&
            priorApproved === row.independent
          ) {
            row.reversal = {
              previous: previousAnswer,
              revision: pin.revision,
              priorApproved,
            };
          }
          break;
        }
      }
    }
    return {
      key,
      ready,
      enabled: !!provider,
      run,
      comparisons,
    };
  }
  async function execute(run: AuditRun, call: Provider) {
    activity.clear(area);
    for (const s of samples)
      for (const phase of phases)
        if (
          !run.reused?.some(
            (c) => c.test === s.id && c.phase === phase && c.rows,
          )
        )
          activity.add(area, s.id, taskName(phase), !!sealed(run, s.id, phase));
    const queue = [...samples];
    let halt = false;
    let saving = Promise.resolve();
    function save(change: Partial<AuditRun>, entry?: AuditCall) {
      saving = saving.then(async () => {
        const next = {
          ...run,
          ...change,
          calls: entry ? [...run.calls, entry] : run.calls,
        };
        await store.checkpoint(next, run);
        run = next;
      });
      return saving;
    }
    async function worker() {
      while (!halt && queue.length) {
        const s = queue.shift()!;
        for (const phase of phases) {
          if (halt) return;
          if (sealed(run, s.id, phase)) continue;
          const input = blindInput(s, phase);
          const start = Date.now();
          const base = {
            inputHash: digest(input),
            test: s.id,
            phase,
            started: new Date(start).toISOString(),
          };
          let entry: AuditCall;
          const done = activity.start(area, s.id, taskName(phase));
          try {
            const { answer, unknownOutcome, ...meta } = await call(input);
            if (unknownOutcome) halt = true;
            const rows = meta.failure
              ? undefined
              : parseVerdicts(input, answer);
            entry = {
              ...base,
              ...meta,
              elapsedMs: Date.now() - start,
              rows,
              failure: rows
                ? undefined
                : (meta.failure ?? "Invalid or incomplete judgments."),
            };
          } catch {
            halt = true;
            entry = {
              ...base,
              elapsedMs: Date.now() - start,
              model: "Unavailable",
              attempt: "",
              queueMs: 0,
              failure: "Adapter interrupted. Check the shared provider ledger.",
            };
          }
          await save({}, entry);
          done(!!entry.rows);
          if (!entry.rows) break;
        }
      }
    }
    await Promise.all([worker(), worker()]);
    const complete = samples.every((s) =>
      phases.every((p) => sealed(run, s.id, p)),
    );
    await save({
      status: complete ? "complete" : "incomplete",
      finished: new Date().toISOString(),
    });
  }
  async function start(key: string) {
    const snap = await snapshot();
    if (
      !provider ||
      !snap.ready ||
      key !== snap.key ||
      active ||
      (snap.run && (snap.run.status !== "incomplete" || !compatible(snap.run)))
    )
      throw new Invalid(
        "Review unavailable. Check the provider, approvals and current run.",
      );
    const run: AuditRun = {
      ...snap.run,
      key,
      pins: snap.pins,
      started: snap.run?.started ?? new Date().toISOString(),
      calls: snap.run?.calls ?? [],
      status: "running",
    };
    await store.checkpoint(run, snap.run);
    active = execute(run, provider).finally(() => {
      activity.finish(area);
      active = undefined;
    });
    void active.catch(() =>
      console.error("Independent review interrupted during checkpoint."),
    );
  }
  function changedRound(
    run: AuditRun,
    states: State[],
    at: string,
    detail: string,
  ): AuditRun {
    const updated = identity(states);
    const changed = updated.pins.filter(
      (p, i) => p.version !== run.pins[i].version,
    );
    const keep = (test: string) => !changed.some((p) => p.id === test);
    const owners = samples.flatMap((s) =>
      Array<string>((1 + s.replies.length) * s.duties.length).fill(s.id),
    );
    return {
      key: updated.key,
      pins: updated.pins,
      started: at,
      status: "incomplete",
      calls: [],
      reused: [...(run.reused ?? []), ...run.calls].filter(
        (c) => keep(c.test) && c.rows,
      ),
      reviews: run.reviews?.filter((r) => keep(owners[r.index])),
      history: [
        ...(run.history ?? []),
        ...changed.map((p) => ({
          key: run.key,
          test: p.id,
          revision: p.revision,
          at,
          detail,
        })),
      ],
    };
  }
  async function afterApproval() {
    // A new suite always needs an explicit first run. Once reviewed, only
    // changed versions enter the next round, including manual amendments.
    const snap = await snapshot();
    if (!snap.ready || snap.run) return;
    const prior = await store.latestComplete(samples[0].id);
    if (
      !prior ||
      !compatible(prior.run) ||
      prior.states.length !== samples.length ||
      identity(prior.states).key !== prior.run.key
    )
      return;
    const round = changedRound(
      prior.run,
      snap.states,
      new Date().toISOString(),
      "Manual revision approved.",
    );
    await store.checkpoint(round);
    if (provider) {
      await active;
      if ((await snapshot()).key === round.key) await start(round.key);
    }
  }
  async function review(cmd: FindingCommand) {
    const { key, run, comparisons } = await report();
    const row = comparisons[cmd.index];
    if (
      !run ||
      !compatible(run) ||
      key !== cmd.key ||
      !row ||
      !needsReview(row) ||
      cmd.sequence !== (run.reviews?.length ?? 0)
    )
      throw new Invalid(
        "This finding is unavailable or has changed. Refresh the report.",
      );
    const rationale = cmd.rationale?.trim();
    if (row.reversal && cmd.choice === "keep" && !rationale)
      throw new Invalid(
        "Explain why you are keeping the approved judgment after a reversal.",
      );
    const decision = {
      rationale,
      index: cmd.index,
      choice: cmd.choice,
      at: new Date().toISOString(),
    };
    const closed = { ...run, reviews: [...(run.reviews ?? []), decision] };
    if (cmd.choice !== "apply") return store.checkpoint(closed, run);
    const previous = run.reviews?.findLast(
      (r) => r.index === cmd.index,
    )?.choice;
    if (
      !provider ||
      active ||
      !row.change ||
      (previous && previous !== "reopen")
    )
      throw new Invalid(
        "A concrete open suggestion and a connected reviewer are required.",
      );
    const snap = await snapshot();
    if (snap.key !== cmd.key) throw new Invalid("This revision is stale.");
    const i = samples.findIndex((s) => s.id === row.test);
    const { next, detail } = applyChange(
      samples[i],
      snap.states[i],
      row,
      decision.at,
    );
    if (rationale)
      next.log[next.log.length - 1].detail += " Human decision · " + rationale;
    snap.states[i] = next;
    const round = changedRound(run, snap.states, decision.at, detail);
    await store.revise(run, closed, next, row.test, round);
    await start(round.key);
  }
  return { report, start, review, afterApproval, wait: () => active };
}
