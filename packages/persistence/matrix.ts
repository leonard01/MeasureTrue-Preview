import type { Client } from "@libsql/client";
import { seriesStore } from "./series.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import { verifyBatch, type Batch } from "../execution/matrix.ts";
import type { SavedDecision } from "../reporting/recommendations.ts";
export async function matrixStore(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS matrix_runs (id TEXT PRIMARY KEY, body TEXT NOT NULL, seal TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS network_decisions (test TEXT, mode TEXT, seq INTEGER, body TEXT NOT NULL, seal TEXT NOT NULL, PRIMARY KEY(test,mode,seq))",
  );
  return {
    series: await seriesStore(client),
    async recentUsage(model: string) {
      const { rows } = await client.execute({
        sql: `SELECT json_extract(body,'$.wallMs') ms,
        json_extract(body,'$.events') events FROM (SELECT body FROM matrix_runs UNION ALL SELECT body FROM matrix_trials)
        WHERE json_extract(body,'$.plan.cmd.mode')='live'
          AND json_extract(body,'$.plan.model')=?
          AND json_extract(body,'$.status')='complete' ORDER BY json_extract(body,'$.finished') DESC LIMIT 5`,
        args: [model],
      });
      let ms = 0,
        calls = 0,
        tokens = 0,
        known = 0;
      for (const row of rows) {
        ms += Number(row.ms);
        for (const e of JSON.parse(String(row.events)) as Batch["events"]) {
          calls += e.work.calls;
          if (e.work.tokens != null) {
            tokens += e.work.tokens;
            known += e.work.calls;
          }
        }
      }
      return calls
        ? { ms: ms / calls, tokens: known ? tokens / known : null, calls }
        : undefined;
    },
    async decisions(test: string, mode: string) {
      const { rows } = await client.execute({
        sql: "SELECT seq,body,seal FROM network_decisions WHERE test=? AND mode=? ORDER BY seq DESC",
        args: [test, mode],
      });
      return rows.map((row) => {
        if (row.seal !== digest(row.body))
          throw new Invalid("Decision history changed.");
        const value = JSON.parse(String(row.body)) as SavedDecision;
        if (
          value.version !== row.seq ||
          value.test !== test ||
          value.mode !== mode
        )
          throw new Invalid("Decision scope changed.");
        return value;
      });
    },
    async decide(value: SavedDecision) {
      const body = JSON.stringify(value);
      const {
        test,
        mode,
        version,
        meta: { pin },
      } = value;
      const result = await client.execute({
        sql: `INSERT OR IGNORE INTO network_decisions
          SELECT ?,?,?,?,?
          WHERE COALESCE((SELECT MAX(seq) FROM network_decisions WHERE test=? AND mode=?),0)=?
          AND (SELECT MAX(version) FROM revisions WHERE pack=? AND test=?)=?`,
        args: [
          test,
          mode,
          version,
          body,
          digest(body),
          test,
          mode,
          version - 1,
          pin.pack,
          pin.id,
          pin.version,
        ],
      });
      if (!result.rowsAffected)
        throw new Invalid(
          "The test or default changed. Refresh before deciding.",
        );
    },
    async save(batch: Batch) {
      verifyBatch(batch);
      const body = JSON.stringify(batch);
      await client.execute({
        sql: "INSERT INTO matrix_runs VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body, seal=excluded.seal",
        args: [batch.id, body, digest(body)],
      });
    },
    async get(id: string) {
      const {
        rows: [row],
      } = await client.execute({
        sql: "SELECT body,seal FROM matrix_runs WHERE id=?",
        args: [id],
      });
      if (!row || row.seal !== digest(row.body))
        throw new Invalid("Unknown or changed comparison.");
      const batch = JSON.parse(String(row.body)) as Batch;
      verifyBatch(batch);
      return batch;
    },
    async list() {
      const { rows } = await client.execute(
        "SELECT id,json_extract(body,'$.started') AS started,json_extract(body,'$.status') AS status,json_extract(body,'$.plan.cmd.mode') AS mode,json_extract(body,'$.plan.cmd.test') AS test FROM matrix_runs ORDER BY rowid DESC",
      );
      return rows.map((row) => ({
        id: String(row.id),
        started: String(row.started),
        test: String(row.test),
        mode: String(row.mode),
        status: String(row.status),
      }));
    },
  };
}
