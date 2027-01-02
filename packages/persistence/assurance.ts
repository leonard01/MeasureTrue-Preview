import type { Client } from "@libsql/client";
import type { Report } from "../../apps/api/assurance.ts";
import type { State } from "../oracle/index.ts";
import { Invalid } from "../oracle/index.ts";

export async function assuranceStore(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS assurance_runs (id TEXT, revision INTEGER, data TEXT NOT NULL, PRIMARY KEY(id,revision))",
  );
  async function history() {
    const result = await client.execute(
      "SELECT data FROM assurance_runs JOIN (SELECT id, MAX(revision) AS revision FROM assurance_runs GROUP BY id) USING (id,revision) ORDER BY assurance_runs.rowid DESC LIMIT 25",
    );
    return result.rows.map((r) => JSON.parse(String(r.data)) as Report);
  }
  async function save(
    report: Report,
    reopen?: { pack: string; test: string; state: State },
  ) {
    const insert = {
      sql: "INSERT INTO assurance_runs VALUES(?,?,?)",
      args: [report.id, report.version, JSON.stringify(report)],
    };
    try {
      if (!reopen) await client.execute(insert);
      else
        await client.batch(
          [
            {
              sql: "INSERT INTO revisions(pack,test,version,state) VALUES (?,?,?,?)",
              args: [
                reopen.pack,
                reopen.test,
                reopen.state.version,
                JSON.stringify(reopen.state),
              ],
            },
            insert,
          ],
          "write",
        );
    } catch (e) {
      if (String(e).includes("UNIQUE"))
        throw new Invalid("Review changed. Reload to see the latest decision.");
      throw e;
    }
  }
  return { history, save };
}
