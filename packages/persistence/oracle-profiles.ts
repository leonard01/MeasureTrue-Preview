import type { Client } from "@libsql/client";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";
import {
  evaluate,
  commit,
  interpret,
  type Persistence,
} from "../oracle/window-study.ts";
import type { Clarification, Ruling } from "../contracts/oracle-profiles.ts";

export async function oracleProfileStore(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS oracle_study_evidence (pin TEXT PRIMARY KEY, snapshot TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS oracle_study_history (scope TEXT, version INTEGER, ruling TEXT NOT NULL, prior TEXT NOT NULL, PRIMARY KEY(scope,version))",
  );
  // Freeze both blind calculations before comparing them with each other,
  // the policy reading, candidate check or reply. Reuse only exact inputs.
  async function frozen<T>(key: unknown, make: () => T) {
    const pin = digest(key);
    const existing = (
      await client.execute({
        sql: "SELECT snapshot FROM oracle_study_evidence WHERE pin=?",
        args: [pin],
      })
    ).rows[0];
    if (existing)
      return { pin, value: JSON.parse(String(existing.snapshot)) as T };
    const value = make();
    await client.execute({
      sql: "INSERT OR IGNORE INTO oracle_study_evidence VALUES (?,?)",
      args: [pin, JSON.stringify(value)],
    });
    return { pin, value };
  }
  const storage: Persistence = {
    async seal(input, binding) {
      const { pin, value } = await frozen(["blind", binding, input], () =>
        commit(input),
      );
      return { pin, seal: value };
    },
    async readRule(source, method) {
      const result = await frozen(["policy", method, source], () => ({
        source,
        method,
        reading: interpret(source),
      }));
      return result.value.reading;
    },
  };
  async function report() {
    const records = (
      await client.execute(
        "SELECT ruling FROM oracle_study_history ORDER BY version",
      )
    ).rows.map((r) => JSON.parse(String(r.ruling)) as Ruling);
    return {
      OP1a: await evaluate("OP1a", records, storage),
      OP2a: await evaluate("OP2a", records, storage),
    };
  }
  async function decide(command: Clarification) {
    const { scope, choice, version } = command;
    const groups = Object.values(await report()).flatMap((p) => p.reviews);
    const group = groups.find((r) => r.scope === scope);
    const stale = "This policy decision changed. Refresh the comparison.";
    if (!group?.question || group.tests.some((t) => t.challenged))
      throw new Invalid("No applicable clarification for this scope.");
    if ((group.current?.version ?? 0) !== version) throw new Invalid(stale);
    if (group.current?.choice === choice)
      throw new Invalid("This choice is already recorded.");
    const ruling: Ruling = {
      scope,
      version: version + 1,
      choice,
      authority: "local operator",
      at: new Date().toISOString(),
    };
    const saved = await client.execute({
      sql: "INSERT OR IGNORE INTO oracle_study_history VALUES (?,?,?,?)",
      args: [
        scope,
        ruling.version,
        JSON.stringify(ruling),
        JSON.stringify(group),
      ],
    });
    if (saved.rowsAffected !== 1) throw new Invalid(stale);
    return report();
  }
  return { report, decide };
}
export type OracleStudy = Awaited<
  ReturnType<Awaited<ReturnType<typeof oracleProfileStore>>["report"]>
>;
