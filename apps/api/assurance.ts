import { randomUUID } from "node:crypto";
import { digest } from "../../packages/core/digest.ts";
import { samplePack, samples } from "../../packages/oracle/pack.ts";
import { pairedTest } from "../../packages/oracle/paired.ts";
import { Invalid, type State } from "../../packages/oracle/index.ts";
import {
  methods,
  type AssuranceCommand,
  type Selection,
} from "../../packages/contracts/assurance.ts";
import {
  challenge,
  currentTarget,
  practice,
  probes,
  selectProbes,
  type Target,
} from "../../packages/veracity/assurance.ts";
import type { openStore } from "../../packages/persistence/index.ts";

type Store = Awaited<ReturnType<typeof openStore>>;
type Disposition = Extract<AssuranceCommand, { action: "disposition" }>;
export type Report = {
  id: string;
  at: string;
  version: number;
  plan: ReturnType<typeof preview>;
  result: ReturnType<typeof challenge> | null;
  error?: string;
  decisions: (Pick<Disposition, "key" | "choice"> & { at: string })[];
};
function preview(selection: Selection, targets: Target[]) {
  const scope = targets.map((t) => ({
    name: t.name,
    revision: t.revision,
    version: t.version,
    hash: digest([t, probes(t)]),
  }));
  const work = (["rebuild", "counter"] as const).flatMap((method) =>
    selection[method] === "skip"
      ? []
      : [
          {
            ...methods[method],
            method,
            placement: selection[method],
            count: targets.reduce(
              (n, t) =>
                n +
                (method === "counter"
                  ? selectProbes(t, selection.mode).length
                  : Object.keys(t.checks).length),
              0,
            ),
          },
        ],
  );
  return {
    pin: digest(["assurance-v1", selection, scope, methods]),
    scope,
    selection,
    work,
  };
}
export function assurance(store: Store) {
  async function source(id: Exclude<Selection["scope"], "study" | "repairs">) {
    const sample = samples.find((s) => s.id === id)!;
    const state = await store.read(sample);
    const rounds = await store.rounds(sample);
    const pair = rounds.find((r) => r.revision === state.revision);
    const paired = pair?.status === "complete";
    const committed =
      paired ||
      [0, ...sample.replies.map((_, i) => i + 1)].every(
        (i) => state.reviews[i]?.status === "verified",
      );
    function frozen() {
      const target = currentTarget(sample, state);
      if (!state.approved && paired) {
        target.references = structuredClone(target.references);
        const review = pairedTest(sample, state, rounds).review;
        if (!review) throw new Invalid("Missing independent reviews.");
        for (const row of review.rows) {
          const [item, duty] = row.key.split("/");
          const effective =
            row.issue && !row.linked && !row.settled
              ? "UNCERTAIN"
              : row.effective;
          if (item === "0" && duty === "decision") target.decision = effective;
          else if (item !== "0")
            target.references[Number(item) - 1][duty] = effective;
        }
      }
      return target;
    }
    return { sample, state, paired, committed, frozen };
  }
  async function catalog() {
    const scopes = await Promise.all(
      (["T06", "T08", "T09"] as const).map(async (id) => {
        const { state, committed } = await source(id);
        return {
          id,
          approved: state.approved,
          ready: committed,
          revision: state.revision,
          version: state.version,
        };
      }),
    );
    return { scopes, history: await store.assurance.history() };
  }
  async function inputs(selection: Selection) {
    if (selection.scope === "study" || selection.scope === "repairs") {
      if (selection.counter === "outside" || selection.rebuild === "outside")
        throw new Invalid("Select an approved revision for an external audit.");
      return practice(selection.scope === "repairs");
    }
    const { state, frozen, committed } = await source(selection.scope);
    if (!committed)
      throw new Invalid("Complete the independent assessments first.");
    if (
      [selection.counter, selection.rebuild].some(
        (p) => p !== "skip" && p !== (state.approved ? "outside" : "inside"),
      )
    )
      throw new Invalid("Use the placement for this revision.");
    return [frozen()];
  }
  async function execute(command: AssuranceCommand) {
    if (command.action === "disposition") {
      const report = (await store.assurance.history()).find(
        (r) => r.id === command.run,
      );
      if (
        !report ||
        command.version !== report.version ||
        !report.result?.findings.some((f) => f.key === command.key)
      )
        throw new Invalid("Reload this finding.");
      const { scope } = report.plan.selection;
      const { key, choice } = command;
      if (report.decisions.some((d) => d.choice === "refer"))
        throw new Invalid("The original revision has returned to review.");
      if (choice === "accept" && scope !== "study" && scope !== "repairs")
        throw new Invalid("Return a material finding to the Oracle.");
      let reopen;
      if (choice === "refer") {
        if (scope === "study" || scope === "repairs")
          throw new Invalid("Isolated exercise only.");
        const { sample, state, paired, frozen } = await source(scope);
        const target = report.plan.scope[0];
        if (preview(report.plan.selection, [frozen()]).pin !== report.plan.pin)
          throw new Invalid("This finding belongs to an earlier version.");
        if (
          state.version !== target.version ||
          state.revision !== target.revision
        )
          throw new Invalid("This finding belongs to an earlier version.");
        const issue = report.result.findings.find((f) => f.key === key)!;
        const note =
          "Assurance " + report.id + " · " + issue.duty + " · " + issue.problem;
        let next: State;
        if (paired) {
          next = structuredClone(state);
          next.approved = false;
          next.held = true;
          next.reviews = {};
          next.log.push({
            version: ++next.version,
            revision: state.revision,
            at: new Date().toISOString(),
            who: "Local reviewer",
            label: "Returned for paired review",
            detail: note,
          });
        } else {
          next = structuredClone(state);
          const expectation = next.reviews[0];
          const affected = issue.duty.split(", ");
          expectation.confirmed = expectation.confirmed.filter(
            (k) => !affected.includes(k),
          );
          expectation.status = "disputed";
          expectation.resolution = note;
          next.approved = false;
          next.log.push({
            version: ++next.version,
            revision: state.revision,
            item: 0,
            at: new Date().toISOString(),
            who: "Local reviewer",
            label: "Assurance finding reopened",
            detail: note,
            judgment: structuredClone(expectation),
          });
        }
        reopen = { test: sample.id, pack: samplePack(sample), state: next };
      }
      report.version++;
      report.decisions.push({ key, choice, at: new Date().toISOString() });
      await store.assurance.save(report, reopen);
      return report;
    }
    const targets = await inputs(command.selection);
    const plan = preview(command.selection, targets);
    if (command.action === "preview") return plan;
    if (command.pin !== plan.pin)
      throw new Invalid(
        "The selected evidence or profile changed. Preview again.",
      );
    const report: Report = {
      id: randomUUID(),
      version: 0,
      at: new Date().toISOString(),
      plan,
      result: null,
      decisions: [],
    };
    try {
      report.result = challenge(targets, command.selection);
    } catch {
      report.error =
        "Incomplete execution. No assurance result. Inspect the selected evidence.";
    }
    await store.assurance.save(report);
    return report;
  }
  return { catalog, execute };
}
export type Catalog = Awaited<
  ReturnType<ReturnType<typeof assurance>["catalog"]>
>;
