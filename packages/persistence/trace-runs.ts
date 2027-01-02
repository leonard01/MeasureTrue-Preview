import type { Client } from "@libsql/client";
import { Invalid } from "../oracle/index.ts";
import type { TraceRun } from "../oracle/live-trace.ts";
export async function traceRuns(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS inventory_op_runs (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)",
  );
  return {
    async read(id: string): Promise<TraceRun | undefined> {
      const row = (
        await client.execute({
          sql: "SELECT snapshot FROM inventory_op_runs WHERE id=?",
          args: [id],
        })
      ).rows[0];
      return row ? JSON.parse(String(row.snapshot)) : undefined;
    },
    async latest(): Promise<TraceRun | undefined> {
      const row = (
        await client.execute(
          "SELECT snapshot FROM inventory_op_runs ORDER BY rowid DESC LIMIT 1",
        )
      ).rows[0];
      return row ? JSON.parse(String(row.snapshot)) : undefined;
    },
    async save(run: TraceRun) {
      const result = await client.execute({
        sql: "INSERT INTO inventory_op_runs(id,snapshot) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot WHERE json_extract(snapshot,'$.finished') IS NULL AND json_array_length(snapshot,'$.calls') <= json_array_length(excluded.snapshot,'$.calls')",
        args: [run.id, JSON.stringify(run)],
      });
      if (!result.rowsAffected)
        throw new Invalid("Trace comparison already sealed.");
    },
  };
}
