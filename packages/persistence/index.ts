import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { text, integer, sqliteTable } from "drizzle-orm/sqlite-core";
import { and, eq, desc } from "drizzle-orm";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { apply, initial, Invalid, type State } from "../oracle/index.ts";
import { batchFor, samplePack, type Sample } from "../oracle/pack.ts";
import { assuranceStore } from "./assurance.ts";
import { liveWindowStore } from "./live-window.ts";
import { oracleProfileStore } from "./oracle-profiles.ts";
import { projectStore } from "./projects.ts";
import { observationStore } from "./observations.ts";
import { matrixStore } from "./matrix.ts";
import type { Command } from "../contracts/index.ts";
import type { FlowCommand } from "../contracts/flows.ts";
import type { AuditRun, Pin } from "../contracts/blind.ts";
import { prepareFlow, listFlows } from "../oracle/flows.ts";
import type { PairedRound } from "../contracts/paired.ts";
import type { Run } from "../execution/index.ts";
import {
  historyEntry,
  type Frozen,
  type Replay,
  type History,
} from "../execution/replay.ts";
import type { Definition, Confirmation } from "../execution/replay.ts";
import type { Study } from "../reporting/checkers.ts";
import type { Snapshot as Comparison } from "../execution/plan.ts";
import type {
  Recheck,
  Entry,
  Classification,
} from "../contracts/diagnostics.ts";
const revisions = sqliteTable("revisions", {
  pack: text().notNull(),
  test: text().notNull(),
  version: integer().notNull(),
  state: text({ mode: "json" }).$type<State>().notNull(),
});
export async function openStore(path: string) {
  if (path !== ":memory:")
    mkdirSync(dirname(resolve(path)), { recursive: true });
  const client = createClient({
    url:
      path === ":memory:" ? "file::memory:" : pathToFileURL(resolve(path)).href,
  });
  const db = drizzle(client);
  const ver = Number(
    (await client.execute("PRAGMA user_version")).rows[0].user_version,
  );
  if (ver > 1) throw Error("Unsupported database version");
  if (!ver)
    await client.executeMultiple(
      readFileSync(new URL("./001.sql", import.meta.url), "utf8"),
    );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS blind_runs (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS paired_rounds (pack TEXT, test TEXT, revision INTEGER, snapshot TEXT NOT NULL, PRIMARY KEY(pack,test,revision))",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS profile_runs (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS comparison_runs (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS evidence_reviews (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS classifications (run TEXT NOT NULL, entry TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS veracity_history (study TEXT, sequence INTEGER, snapshot TEXT NOT NULL, PRIMARY KEY(study,sequence))",
  );
  async function veracityHistory(key: string) {
    const result = await client.execute({
      sql: "SELECT snapshot FROM veracity_history WHERE study=? ORDER BY sequence DESC",
      args: [key],
    });
    return result.rows.map(
      (r) =>
        JSON.parse(
          String(r.snapshot),
        ) as import("../veracity/review.ts").StudyRecord,
    );
  }
  async function saveVeracity(
    key: string,
    sequence: number,
    snapshot: import("../veracity/review.ts").StudyRecord,
    pins: { pack: string; id: string; version: number }[],
  ) {
    const result = await client.execute({
      sql:
        "INSERT OR IGNORE INTO veracity_history SELECT ?,?,? WHERE (SELECT COUNT(*) FROM veracity_history WHERE study=?)=? AND " +
        pins
          .map(
            () =>
              "(SELECT MAX(version) FROM revisions WHERE pack=? AND test=?)=?",
          )
          .join(" AND "),
      args: [
        key,
        sequence,
        JSON.stringify(snapshot),
        key,
        sequence,
        ...pins.flatMap((p) => [p.pack, p.id, p.version]),
      ],
    });
    if (result.rowsAffected !== 1)
      throw new Invalid(
        "The approval or investigation changed. Refresh before saving.",
      );
  }
  async function recordReview(review: Recheck) {
    await client.execute({
      sql: "INSERT INTO evidence_reviews VALUES(?,?)",
      args: [review.id, JSON.stringify(review)],
    });
  }
  async function readReview(id: string): Promise<Recheck> {
    const row = (
      await client.execute({
        sql: "SELECT snapshot FROM evidence_reviews WHERE id=?",
        args: [id],
      })
    ).rows[0];
    if (!row) throw new Invalid("Missing evidence review.");
    return JSON.parse(String(row.snapshot));
  }
  async function classifications(id: string): Promise<Entry[]> {
    const result = await client.execute({
      sql: "SELECT entry FROM classifications WHERE run=? ORDER BY rowid DESC",
      args: [id],
    });
    return result.rows.map((r) => JSON.parse(String(r.entry)));
  }
  async function classify(id: string, entry: Classification) {
    const run = await readRun(id);
    if (
      !run.finished ||
      !run.examples[entry.index] ||
      !run.profiles.includes(entry.profile)
    )
      throw new Invalid("Select a saved assessment.");
    const value = { ...entry, at: new Date().toISOString() };
    await client.execute({
      sql: "INSERT INTO classifications VALUES(?,?)",
      args: [id, JSON.stringify(value)],
    });
    return value;
  }
  await client.execute(
    "CREATE TABLE IF NOT EXISTS workflow_edits (id TEXT PRIMARY KEY,test TEXT NOT NULL,version INTEGER NOT NULL,kind TEXT NOT NULL,snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE UNIQUE INDEX IF NOT EXISTS workflow_labels ON workflow_edits(test,version,json_extract(snapshot,'$.pin.pack'),json_extract(snapshot,'$.label')) WHERE kind='draft'",
  );
  async function insertEdit(
    kind: string,
    value: Definition | Confirmation | Study,
    p: Definition["pin"],
  ) {
    const result = await client.execute({
      sql: "INSERT OR IGNORE INTO workflow_edits SELECT ?,?,?,?,? WHERE (SELECT MAX(version) FROM revisions WHERE pack=? AND test=?)=?",
      args: [
        value.id,
        p.id,
        p.version,
        kind,
        JSON.stringify(value),
        p.pack,
        p.id,
        p.version,
      ],
    });
    if (!result.rowsAffected)
      throw new Invalid("Revision changed. Refresh before saving.");
  }
  async function edits<T>(test: string, kind: string): Promise<T[]> {
    const result = await client.execute({
      sql: "SELECT snapshot FROM workflow_edits WHERE test=? AND kind=? ORDER BY rowid",
      args: [test, kind],
    });
    return result.rows.map((r) => JSON.parse(String(r.snapshot)));
  }
  async function insertReplay(run: Replay) {
    await insertReplays([run]);
  }
  async function insertReplays(runs: Replay[]) {
    if (
      !runs.length ||
      runs.some(
        (r) => r.plan.id !== runs[0].plan.id || r.batch !== runs[0].batch,
      )
    )
      throw new Invalid("Select one replay definition.");
    const p = runs[0].plan.pin;
    // One version guard and one atomic insert for the entire selection.
    const result = await client.execute({
      sql: "INSERT INTO workflow_replays SELECT json_extract(value,'$.id'),?,value FROM json_each(?) WHERE (SELECT MAX(version) FROM revisions WHERE pack=? AND test=?)=?",
      args: [p.id, JSON.stringify(runs), p.pack, p.id, p.version],
    });
    if (!result.rowsAffected)
      throw new Invalid("Revision changed. Refresh before replaying.");
  }
  async function readReplay(id: string): Promise<Replay> {
    const row = (
      await client.execute({
        sql: "SELECT snapshot FROM workflow_replays WHERE id=?",
        args: [id],
      })
    ).rows[0];
    if (!row) throw new Invalid("Unknown saved replay.");
    return JSON.parse(String(row.snapshot));
  }
  async function replayHistory(
    test: string,
    current?: Frozen,
  ): Promise<History[]> {
    const rows = await client.execute({
      sql: "SELECT snapshot FROM workflow_replays WHERE test=? ORDER BY rowid DESC",
      args: [test],
    });
    return rows.rows.map((r) =>
      historyEntry(JSON.parse(String(r.snapshot)), current),
    );
  }
  async function startRun(run: Run | Comparison) {
    // One statement checks all approval pins and captures the entire immutable input set.
    const pins = [
      ...new Map(
        ("plan" in run
          ? run.plan.selection.mode === "recorded"
            ? []
            : run.plan.items
          : run.examples
        ).map((e) => [e.pin.id, e.pin]),
      ).values(),
    ];
    const result = await client.execute({
      sql:
        "INSERT INTO " +
        ("plan" in run ? "comparison_runs" : "profile_runs") +
        " SELECT ?,? WHERE " +
        (pins.length
          ? pins
              .map(
                () =>
                  "(SELECT MAX(version) FROM revisions WHERE pack=? AND test=?)=?",
              )
              .join(" AND ")
          : "1"),
      args: [
        run.id,
        JSON.stringify(run),
        ...pins.flatMap((p) => [p.pack, p.id, p.version]),
      ],
    });
    if (!result.rowsAffected)
      throw new Invalid("An approval changed. Refresh before running.");
  }
  async function saveRun(run: Run | Comparison) {
    const result = await client.execute({
      sql:
        "UPDATE " +
        ("plan" in run ? "comparison_runs" : "profile_runs") +
        " SET snapshot=? WHERE id=? AND json_extract(snapshot,'$.finished') IS NULL",
      args: [JSON.stringify(run), run.id],
    });
    if (!result.rowsAffected) throw new Invalid("This run is already frozen.");
  }
  async function readComparison(id: string): Promise<Comparison> {
    const row = (
      await client.execute({
        sql: "SELECT snapshot FROM comparison_runs WHERE id=?",
        args: [id],
      })
    ).rows[0];
    if (!row) throw new Invalid("Unknown comparison.");
    return JSON.parse(String(row.snapshot));
  }
  async function listComparisons() {
    const result = await client.execute(
      "SELECT id,json_extract(snapshot,'$.started') AS started,json_extract(snapshot,'$.plan.selection.mode') AS mode,json_extract(snapshot,'$.plan.selection.suite') AS suite,json_extract(snapshot,'$.finished') AS finished,json_extract(snapshot,'$.error') AS error FROM comparison_runs ORDER BY rowid DESC",
    );
    return result.rows.map((r) => ({
      id: String(r.id),
      started: String(r.started),
      mode: String(r.mode),
      suite: String(r.suite),
      finished: !!r.finished,
      error: !!r.error,
    }));
  }
  async function readRun(id: string): Promise<Run> {
    const row = (
      await client.execute({
        sql: "SELECT snapshot FROM profile_runs WHERE id=?",
        args: [id],
      })
    ).rows[0];
    if (!row) throw new Invalid("Unknown execution.");
    return JSON.parse(String(row.snapshot));
  }
  async function listRuns() {
    const rows = await client.execute(
      "SELECT id,json_extract(snapshot,'$.started') AS started,json_extract(snapshot,'$.mode') AS mode,json_extract(snapshot,'$.finished') AS finished,json_extract(snapshot,'$.error') AS error,json_extract(snapshot,'$.profiles') AS profiles FROM profile_runs ORDER BY rowid DESC",
    );
    return rows.rows.map((r) => ({
      id: String(r.id),
      started: String(r.started),
      mode: String(r.mode),
      finished: !!r.finished,
      error: !!r.error,
      profiles: JSON.parse(String(r.profiles)) as string[],
    }));
  }
  async function rounds(s: Sample): Promise<PairedRound[]> {
    const result = await client.execute({
      sql: "SELECT snapshot FROM paired_rounds WHERE pack=? AND test=? ORDER BY revision",
      args: [batchFor(s.id).pack, s.id],
    });
    return result.rows.map((r) => JSON.parse(String(r.snapshot)));
  }
  async function claimRounds(rounds: PairedRound[]) {
    const tx = await client.transaction("write");
    try {
      for (const r of rounds) {
        const args = [r.pack, r.test, r.revision];
        const latest = (
          await tx.execute({
            sql: "SELECT state FROM revisions WHERE pack=? AND test=? ORDER BY version DESC LIMIT 1",
            args: args.slice(0, 2),
          })
        ).rows[0];
        const state = latest
          ? (JSON.parse(String(latest.state)) as State)
          : undefined;
        const old = (
          await tx.execute({
            sql: "SELECT snapshot FROM paired_rounds WHERE pack=? AND test=? AND revision=?",
            args,
          })
        ).rows[0];
        const previous = old
          ? (JSON.parse(String(old.snapshot)) as PairedRound)
          : undefined;
        if (
          (state?.revision ?? 1) !== r.revision ||
          state?.approved ||
          (previous &&
            (previous.status !== "incomplete" ||
              previous.calls.length !== r.calls.length))
        )
          throw new Invalid("This draft or run changed. Refresh.");
        await tx.execute({
          sql: "INSERT OR REPLACE INTO paired_rounds VALUES(?,?,?,?)",
          args: [...args, JSON.stringify(r)],
        });
      }
      await tx.commit();
    } finally {
      tx.close();
    }
  }
  async function saveRound(next: PairedRound, old: PairedRound) {
    const result = await client.execute({
      sql: "UPDATE paired_rounds SET snapshot=? WHERE pack=? AND test=? AND revision=? AND snapshot=?",
      args: [
        JSON.stringify(next),
        old.pack,
        old.test,
        old.revision,
        JSON.stringify(old),
      ],
    });
    if (!result.rowsAffected) throw new Invalid("Review checkpoint changed.");
  }
  async function audit(key: string) {
    const row = (
      await client.execute({
        sql: "SELECT snapshot FROM blind_runs WHERE id=?",
        args: [key],
      })
    ).rows[0];
    return row ? (JSON.parse(String(row.snapshot)) as AuditRun) : undefined;
  }
  async function checkpoint(run: AuditRun, previous?: AuditRun) {
    const json = JSON.stringify(run);
    const result = await client.execute(
      previous
        ? {
            sql: "UPDATE blind_runs SET snapshot=? WHERE id=? AND snapshot=?",
            args: [json, run.key, JSON.stringify(previous)],
          }
        : {
            sql: "INSERT OR IGNORE INTO blind_runs VALUES(?,?)",
            args: [run.key, json],
          },
    );
    if (!result.rowsAffected)
      throw new Invalid(
        "This independent review changed. Refresh before continuing.",
      );
  }
  // The human action, new revision and resumable review must commit together.
  // Reserve provider capacity only after the transaction succeeds.
  async function revise(
    previous: AuditRun,
    closed: AuditRun,
    updated: State,
    test: string,
    next: AuditRun,
  ) {
    const tx = await client.transaction("write");
    const { pack } = batchFor(test);
    try {
      const current = await tx.execute({
        sql: "SELECT test,MAX(version) AS version FROM revisions WHERE pack=? GROUP BY test",
        args: [pack],
      });
      if (
        previous.pins.some(
          (p) =>
            !current.rows.some(
              (r) => r.test === p.id && r.version === p.version,
            ),
        )
      )
        throw new Invalid(
          "The suite changed. Refresh before applying a suggestion.",
        );
      const check = await tx.execute({
        sql: "UPDATE blind_runs SET snapshot=? WHERE id=? AND snapshot=?",
        args: [JSON.stringify(closed), previous.key, JSON.stringify(previous)],
      });
      if (check.rowsAffected !== 1)
        throw new Invalid(
          "This finding has changed. Refresh before continuing.",
        );
      await tx.execute({
        sql: "INSERT INTO revisions(pack,test,version,state) VALUES(?,?,?,?)",
        args: [pack, test, updated.version, JSON.stringify(updated)],
      });
      await tx.execute({
        sql: "INSERT INTO blind_runs(id,snapshot) VALUES(?,?)",
        args: [next.key, JSON.stringify(next)],
      });
      await tx.commit();
    } finally {
      tx.close();
    }
  }
  async function atVersion(p: Pin) {
    const found = (
      await client.execute({
        sql: "SELECT state FROM revisions WHERE pack=? AND test=? AND version=?",
        args: [batchFor(p.id).pack, p.id, p.version],
      })
    ).rows[0];
    return found ? (JSON.parse(String(found.state)) as State) : undefined;
  }
  async function latestComplete(firstId: string) {
    const row = (
      await client.execute({
        sql: "SELECT snapshot FROM blind_runs WHERE json_extract(snapshot,'$.status')='complete' AND json_extract(snapshot,'$.pins[0].id')=? ORDER BY rowid DESC LIMIT 1",
        args: [firstId],
      })
    ).rows[0];
    if (!row) return;
    const run = JSON.parse(String(row.snapshot)) as AuditRun;
    const states = await Promise.all(run.pins.map(atVersion));
    if (states.every((s): s is State => !!s)) return { run, states };
  }
  async function read(source: Sample) {
    const [row] = await db
      .select()
      .from(revisions)
      .where(
        and(
          eq(revisions.pack, samplePack(source)),
          eq(revisions.test, source.id),
        ),
      )
      .orderBy(desc(revisions.version))
      .limit(1);
    return row?.state ?? initial(source);
  }
  async function save(source: Sample, cmd: Command) {
    const state = apply(source, await read(source), cmd);
    // One immutable insert commits the judgment and its audit record together.
    const result = await db
      .insert(revisions)
      .values({
        pack: samplePack(source),
        test: source.id,
        version: state.version,
        state,
      })
      .onConflictDoNothing()
      .returning({ version: revisions.version });
    if (!result.length)
      throw new Invalid("Review changed. Reload before continuing.");
    return state;
  }
  async function saveFlow(id: string, cmd: FlowCommand) {
    const rows = await prepareFlow(id, cmd, read);
    await saveRows(rows);
  }
  async function saveRows(
    rows: { pack: string; test: string; version: number; state: State }[],
  ) {
    // A single SQLite statement rolls back every row on a stale version or write error.
    try {
      await db.insert(revisions).values(rows);
    } catch (error) {
      if (
        error instanceof Error &&
        String(error.cause).includes("UNIQUE constraint failed")
      )
        throw new Invalid("Review changed. Refresh before continuing.");
      throw error;
    }
  }
  await client.execute(
    "CREATE TABLE IF NOT EXISTS workflow_replays (id TEXT PRIMARY KEY,test TEXT NOT NULL,snapshot TEXT NOT NULL)",
  );
  const projects = await projectStore(client);
  const matrices = await matrixStore(client);
  return {
    assurance: await assuranceStore(client),
    liveWindows: await liveWindowStore(client),
    observations: await observationStore(client),
    oracleProfiles: await oracleProfileStore(client),
    matrices,
    projects,
    insertReplay,
    insertReplays,
    insertStudy: (study: Study) => insertEdit("study", study, study.pin),
    studies: () => edits<Study>("T06", "study"),
    insertDraft: (p: Definition) => insertEdit("draft", p, p.pin),
    confirmMapping: (c: Confirmation, p: Definition["pin"]) =>
      insertEdit("confirmation", c, p),
    drafts: (test: string) => edits<Definition>(test, "draft"),
    confirmations: (test: string) => edits<Confirmation>(test, "confirmation"),
    readReplay,
    replayHistory,
    veracityHistory,
    saveVeracity,
    recordReview,
    readReview,
    classify,
    classifications,
    startRun,
    saveRun,
    readRun,
    listRuns,
    listComparisons,
    readComparison,
    rounds,
    claimRounds,
    saveRound,
    saveRows,
    atVersion,
    latestComplete,
    revise,
    audit,
    checkpoint,
    read,
    save,
    saveFlow,
    flows: () => listFlows(read),
    close: () => client.close(),
  };
}
