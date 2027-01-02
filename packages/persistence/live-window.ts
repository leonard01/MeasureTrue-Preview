import type { Client } from "@libsql/client";
import type { LiveRun } from "../oracle/live-window.ts";
export async function liveWindowStore(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS oracle_window_runs (id TEXT PRIMARY KEY, started INTEGER NOT NULL, snapshot TEXT NOT NULL)",
  );
  async function save(run: LiveRun) {
    await client.execute({
      sql: "INSERT INTO oracle_window_runs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot",
      args: [run.id, run.started, JSON.stringify(run)],
    });
  }
  async function latest(archive = false): Promise<LiveRun | undefined> {
    const row = (
      await client.execute(
        archive
          ? "SELECT snapshot FROM oracle_window_runs WHERE json_extract(snapshot,'$.endpoints') IS NULL ORDER BY started DESC LIMIT 1"
          : "SELECT snapshot FROM oracle_window_runs WHERE json_extract(snapshot,'$.endpoints') = 1 ORDER BY started DESC LIMIT 1",
      )
    ).rows[0];
    if (row) return JSON.parse(String(row.snapshot)) as LiveRun;
  }
  return { save, latest };
}
