import type { Client } from "@libsql/client";
import type { RecheckRun } from "../oracle/reverify.ts";
import { Invalid } from "../oracle/index.ts";
export type Ruling = {
  kind: "expectation" | "execution";
  pin: string;
  at: string;
  grades: ("PASS" | "FAIL" | "UNRESOLVED")[];
  seal?: string;
  authority: "local operator";
};
export async function amlStore(db: Client) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS aml_oracles_v1 (id TEXT PRIMARY KEY, protocol TEXT NOT NULL, snapshot TEXT NOT NULL)",
  );
  await db.execute(
    "CREATE UNIQUE INDEX IF NOT EXISTS aml_one_active ON aml_oracles_v1(protocol) WHERE json_extract(snapshot,'$.finished') IS NULL",
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS aml_approvals_v1 (pin TEXT PRIMARY KEY, run TEXT NOT NULL, entry TEXT NOT NULL)",
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS aml_wait_v1 (protocol TEXT PRIMARY KEY, upstream TEXT NOT NULL, updated INTEGER NOT NULL, state TEXT NOT NULL)",
  );
  return {
    async queue(
      protocol: string,
      upstream: string,
      state: "waiting" | "blocked",
    ) {
      await db.execute({
        sql: "INSERT OR REPLACE INTO aml_wait_v1 VALUES(?,?,?,?)",
        args: [protocol, upstream, Date.now(), state],
      });
    },
    async waiting(protocol: string) {
      const r = await db.execute({
        sql: "SELECT * FROM aml_wait_v1 WHERE protocol=?",
        args: [protocol],
      });
      const row = r.rows[0];
      if (row)
        return {
          upstream: String(row.upstream),
          state:
            Date.now() - Number(row.updated) > 300000
              ? "blocked"
              : String(row.state),
        };
    },
    async latest(protocol: string): Promise<RecheckRun | undefined> {
      const r = await db.execute({
        sql: "SELECT snapshot FROM aml_oracles_v1 WHERE protocol=? ORDER BY rowid DESC LIMIT 1",
        args: [protocol],
      });
      if (r.rows.length) return JSON.parse(String(r.rows[0].snapshot));
    },
    async save(run: RecheckRun) {
      const r = await db.execute({
        sql: "INSERT INTO aml_oracles_v1(id,protocol,snapshot) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot WHERE protocol=excluded.protocol AND json_extract(snapshot,'$.finished') IS NULL AND json_array_length(snapshot,'$.calls')<=json_array_length(excluded.snapshot,'$.calls')",
        args: [run.id, run.protocol, JSON.stringify(run)],
      });
      if (!r.rowsAffected)
        throw new Invalid("Oracle comparison is already sealed.");
    },
    async decisions(run: string): Promise<Ruling[]> {
      const r = await db.execute({
        sql: "SELECT entry FROM aml_approvals_v1 WHERE run=?",
        args: [run],
      });
      return r.rows.map((row) => JSON.parse(String(row.entry)));
    },
    async approve(run: RecheckRun, entry: Ruling, prior?: string) {
      const r = await db.execute({
        sql: `INSERT INTO aml_approvals_v1(pin,run,entry)
       SELECT ?,?,? WHERE ?=(SELECT id FROM aml_oracles_v1 WHERE protocol=? ORDER BY rowid DESC LIMIT 1)
       AND (? IS NULL OR EXISTS(SELECT 1 FROM aml_approvals_v1 WHERE pin=? AND run=?))
       ON CONFLICT DO NOTHING`,
        args: [
          entry.pin,
          run.id,
          JSON.stringify(entry),
          run.id,
          run.protocol,
          prior ?? null,
          prior ?? null,
          run.id,
        ],
      });
      if (!r.rowsAffected)
        throw new Invalid(
          "This approval has changed. Reload the investigation.",
        );
    },
  };
}
export type AMLStore = Awaited<ReturnType<typeof amlStore>>;
