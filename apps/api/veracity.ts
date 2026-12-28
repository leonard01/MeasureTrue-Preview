import { Invalid } from "../../packages/oracle/index.ts";
import {
  digest,
  verifyDigest,
  evidenceVersion,
} from "../../packages/oracle/evidence.ts";
import { checkerVersion } from "../../packages/veracity/checks.ts";
import {
  pinInputs,
  runStudy,
  sources,
  type Pinned,
} from "../../packages/veracity/index.ts";
import type {
  Review,
  StudyRecord,
  Attempt,
} from "../../packages/veracity/review.ts";
import type { openStore } from "../../packages/persistence/index.ts";
import controls from "../../packages/veracity/controls.json" with { type: "json" };
type Store = Awaited<ReturnType<typeof openStore>>;

// Context only. Never pool a live run or retry with an offline checker result.
async function attempts(store: Store, pins: Pinned) {
  const saved: Attempt[] = [];
  for (const h of await store.listRuns()) {
    if (!h.finished || h.mode !== "live" || !h.profiles.includes("TP1"))
      continue;
    const run = await store.readRun(h.id);
    if (run.evidenceVersion !== evidenceVersion) continue;
    for (const item of run.observations.filter((o) => o.profile === "TP1")) {
      const e = run.examples[item.index];
      const pin = pins.find(
        (p) =>
          p.id === e.pin.id &&
          p.pin.version === e.pin.version &&
          p.pin.revision === e.pin.revision &&
          p.pin.pack === e.pin.pack,
      );
      const idx = pin?.hashes.indexOf(e.inputHash) ?? -1;
      if (!pin || idx < 0) continue;
      verifyDigest(e.input, e.inputHash);
      saved.push({
        id: h.id,
        at: h.started,
        caseKey: pin.id + "-" + idx,
        status: item.failure ?? "Returned",
        warnings: item.warnings,
        grades: Object.fromEntries(
          Object.entries(item.findings).map(([k, v]) => [k, v.grade]),
        ),
        reason:
          item.findings.question?.reason ?? item.findings.explanation?.reason,
      });
    }
  }
  return saved;
}
export function veracity(store: Store) {
  async function current() {
    const states = await Promise.all(sources.map((s) => store.read(s)));
    const blocked = sources
      .filter((_, i) => !states[i].approved)
      .map((s) => s.id);
    if (blocked.length) return { blocked };
    const pins = pinInputs(states);
    const key = digest({ checkerVersion, pins, controls });
    const history = await store.veracityHistory(key);
    return { blocked, pins, key, history };
  }
  async function view() {
    const { blocked, key, history } = await current();
    return {
      blocked,
      key,
      sequence: history?.length ?? 0,
      latest: history?.[0],
      history:
        history?.map(({ at, action, group, revision, draft }) => ({
          at,
          action,
          group,
          revision,
          draft,
        })) ?? [],
    };
  }
  async function act(cmd: Review) {
    const { key, pins, history } = await current();
    if (!pins || !history || key !== cmd.key || cmd.sequence !== history.length)
      throw new Invalid("Investigation changed. Refresh and try again.");
    const old = history[0];
    const { group, action } = cmd;
    const record: StudyRecord = {
      at: new Date().toISOString(),
      group,
      action,
      revision: old?.revision ?? 1,
      decisions: { ...old?.decisions },
      amendments: structuredClone(old?.amendments ?? {}),
      study: old?.study ?? runStudy(pins),
      attempts: old?.attempts ?? [],
    };
    if (action === "run") {
      if (old?.draft) throw new Invalid("Review the open draft before replay.");
      if (old) record.study = runStudy(pins, record.amendments);
      record.attempts = await attempts(store, pins);
    } else {
      if (!old || !group || !["T08", "T09"].includes(group))
        throw new Invalid("Run the investigation first.");
      if (old.draft) {
        if (old.group !== group || !["accept", "reject"].includes(action))
          throw new Invalid("Complete the separate revision review first.");
        if (action === "accept") {
          const { caseKey, duty, grade, revision } = old.draft;
          (record.amendments[caseKey] ??= {})[duty] = grade;
          record.revision = revision;
          record.study = runStudy(pins, record.amendments);
          record.decisions[group] = "Revised in sandbox";
        }
      } else if (action === "challenge") {
        const { caseKey, duty, grade, reason } = cmd;
        const row = old.study.cases.find(
          (c) => c.id === group && c.key === caseKey,
        );
        if (
          !row ||
          !caseKey ||
          !grade ||
          !duty ||
          !Object.hasOwn(row.expected, duty) ||
          row.expected[duty] === grade ||
          !reason?.trim()
        )
          throw new Invalid(
            "Choose a different grade and explain the challenge.",
          );
        record.draft = {
          caseKey,
          duty,
          grade,
          reason: reason.trim(),
          revision: old.revision + 1,
        };
      } else if (action === "confirm" || action === "defer") {
        record.decisions[group] =
          action === "confirm" ? "Confirmed" : "Deferred";
      } else throw new Invalid("No revision is awaiting review.");
    }
    await store.saveVeracity(
      key,
      cmd.sequence,
      record,
      pins.map((p) => p.pin),
    );
    return view();
  }
  return { view, act };
}
export type VeracityView = Awaited<
  ReturnType<ReturnType<typeof veracity>["view"]>
>;
