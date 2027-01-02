import type { Client } from "@libsql/client";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import { verifyBatch, type Batch } from "../execution/matrix.ts";
import {
  trialSummary,
  verifySeries,
  type Series,
  type TrialSummary,
} from "../execution/series.ts";

function summaryFor(b: Batch, index: number, body: string) {
  return JSON.stringify({
    value: trialSummary(b, index),
    bodyHash: digest(body),
  });
}
export async function seriesStore(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS matrix_series(id TEXT PRIMARY KEY, body TEXT NOT NULL, seal TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS matrix_trials(parent TEXT, idx INTEGER, body TEXT NOT NULL, summary TEXT NOT NULL, seal TEXT NOT NULL, PRIMARY KEY(parent,idx))",
  );
  async function get(id: string) {
    const {
      rows: [row],
    } = await client.execute({
      sql: "SELECT body,seal FROM matrix_series WHERE id=?",
      args: [id],
    });
    if (!row || row.seal !== digest([id, row.body]))
      throw new Invalid("Unknown or changed batch.");
    const s = JSON.parse(String(row.body)) as Series;
    verifySeries(s);
    return s;
  }
  async function trial(id: string, index: number) {
    const {
      rows: [row],
    } = await client.execute({
      sql: "SELECT body,summary,seal FROM matrix_trials WHERE parent=? AND idx=?",
      args: [id, index],
    });
    if (!row || row.seal !== digest([id, index, row.summary]))
      throw new Invalid("Unknown or changed trial.");
    const b = JSON.parse(String(row.body)) as Batch;
    verifyBatch(b);
    if (summaryFor(b, index, String(row.body)) !== row.summary)
      throw new Invalid("Trial summary changed.");
    return b;
  }
  async function summaries(id: string) {
    const { rows } = await client.execute({
      sql: "SELECT idx,summary,seal FROM matrix_trials WHERE parent=? ORDER BY idx",
      args: [id],
    });
    return rows.map((row) => {
      if (row.seal !== digest([id, row.idx, row.summary]))
        throw new Invalid("Trial history changed.");
      return JSON.parse(String(row.summary)).value as TrialSummary;
    });
  }
  return {
    get,
    trial,
    summaries,
    async save(s: Series) {
      verifySeries(s);
      const body = JSON.stringify(s);
      await client.execute({
        sql: "INSERT INTO matrix_series VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,seal=excluded.seal",
        args: [s.id, body, digest([s.id, body])],
      });
    },
    async saveTrial(id: string, index: number, b: Batch) {
      const body = JSON.stringify(b),
        summary = summaryFor(b, index, body);
      await client.execute({
        sql: "INSERT INTO matrix_trials VALUES (?,?,?,?,?) ON CONFLICT(parent,idx) DO UPDATE SET body=excluded.body,summary=excluded.summary,seal=excluded.seal",
        args: [id, index, body, summary, digest([id, index, summary])],
      });
    },
    async list() {
      const { rows } = await client.execute(
        "SELECT id,json_extract(body,'$.started') AS started,json_extract(body,'$.status') AS status,json_extract(body,'$.cmd.mode') AS mode,json_array_length(body,'$.cmd.tests') AS tests,json_extract(body,'$.cmd.rounds') AS rounds FROM matrix_series ORDER BY rowid DESC",
      );
      return rows.map((r) => ({
        id: String(r.id),
        started: String(r.started),
        status: String(r.status),
        mode: String(r.mode),
        test:
          "Batch · " +
          r.tests +
          " test" +
          (r.tests === 1 ? "" : "s") +
          " × " +
          r.rounds,
      }));
    },
  };
}
