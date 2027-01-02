import type { Client } from "@libsql/client";
import type { RecheckRun } from "../oracle/reverify.ts";
import { Invalid } from "../oracle/index.ts";

export async function recheckStore(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS inventory_rechecks_v1 (id TEXT PRIMARY KEY, scope TEXT NOT NULL, snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE INDEX IF NOT EXISTS inventory_recheck_scope ON inventory_rechecks_v1(scope)",
  );
  return {
    async latest(scope: string): Promise<RecheckRun | undefined> {
      const result = await client.execute({
        sql: "SELECT snapshot FROM inventory_rechecks_v1 WHERE scope=? ORDER BY rowid DESC LIMIT 1",
        args: [scope],
      });
      if (result.rows[0]) return JSON.parse(String(result.rows[0].snapshot));
    },
    async save(run: RecheckRun) {
      const result = await client.execute({
        sql: "INSERT INTO inventory_rechecks_v1(id,scope,snapshot) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot WHERE json_extract(snapshot,'$.finished') IS NULL AND json_array_length(snapshot,'$.calls')<=json_array_length(excluded.snapshot,'$.calls')",
        args: [run.id, run.scope, JSON.stringify(run)],
      });
      if (!result.rowsAffected)
        throw new Invalid("This review is already sealed.");
    },
  };
}
