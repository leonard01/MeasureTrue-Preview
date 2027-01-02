import { amlStore } from "./aml.ts";
import { recheckStore } from "./reverification.ts";
import type { EditEvent } from "../contracts/inventory-edits.ts";
import { traceRuns } from "./trace-runs.ts";
import type { Client } from "@libsql/client";
import {
  freezeObservation,
  verifyObservation,
  type FrozenObservation,
} from "../execution/observations.ts";
import { Invalid } from "../oracle/index.ts";

export async function observationStore(client: Client) {
  await client.execute(`CREATE TABLE IF NOT EXISTS observations_v1 (
 seal TEXT PRIMARY KEY, test TEXT NOT NULL, episode TEXT NOT NULL, revision TEXT NOT NULL,
 snapshot TEXT NOT NULL, UNIQUE(test,episode,revision))`);
  // Keep control selection and lineage outside role inputs and evidence seals.
  await client.execute(`CREATE TABLE IF NOT EXISTS simulation_runs_v1 (
 seal TEXT PRIMARY KEY, control TEXT NOT NULL, parent TEXT)`);
  await client.execute(`CREATE TABLE IF NOT EXISTS inventory_reviews_v1 (
 scope TEXT NOT NULL, version INTEGER NOT NULL, entry TEXT NOT NULL, PRIMARY KEY(scope, version))`);
  await client.execute(
    "CREATE TABLE IF NOT EXISTS inventory_expectations_v1(scope TEXT PRIMARY KEY, entry TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS inventory_edits_v1(base TEXT NOT NULL,version INTEGER NOT NULL,entry TEXT NOT NULL,PRIMARY KEY(base,version))",
  );
  const insert =
    "INSERT INTO observations_v1(seal,test,episode,revision,snapshot) VALUES (?,?,?,?,?)";
  const args = ({ episode, seal }: FrozenObservation) => [
    seal,
    episode.test,
    episode.id,
    episode.revision,
    JSON.stringify(episode),
  ];
  async function read(seal: string): Promise<FrozenObservation> {
    const result = await client.execute({
      sql: "SELECT snapshot FROM observations_v1 WHERE seal=?",
      args: [seal],
    });
    if (!result.rows.length) throw new Invalid("Unknown observation.");
    return verifyObservation({
      episode: JSON.parse(String(result.rows[0].snapshot)),
      seal,
    });
  }
  return {
    read,
    traceRuns: await traceRuns(client),
    rechecks: await recheckStore(client),
    aml: await amlStore(client),
    async edits(base: string): Promise<EditEvent[]> {
      const rows = await client.execute({
        sql: "SELECT entry FROM inventory_edits_v1 WHERE base=? ORDER BY version",
        args: [base],
      });
      return rows.rows.map((r) => JSON.parse(String(r.entry)));
    },
    async saveEdit(
      base: string,
      version: number,
      scope: string,
      approved: boolean,
      event: EditEvent,
    ) {
      const result = await client.execute({
        sql: "INSERT INTO inventory_edits_v1(base,version,entry) SELECT ?,?,? WHERE ?=(SELECT count(*) FROM inventory_edits_v1 WHERE base=?) AND ?=EXISTS(SELECT 1 FROM inventory_expectations_v1 WHERE scope=?) ON CONFLICT DO NOTHING",
        args: [
          base,
          version + 1,
          JSON.stringify(event),
          version,
          base,
          Number(approved),
          scope,
        ],
      });
      if (!result.rowsAffected)
        throw new Invalid("The shared checks changed. Reload before saving.");
    },
    async expectation(
      scope: string,
    ): Promise<
      import("../oracle/inventory-review.ts").ExpectationApproval | undefined
    > {
      const result = await client.execute({
        sql: "SELECT entry FROM inventory_expectations_v1 WHERE scope=?",
        args: [scope],
      });
      return result.rows[0]
        ? JSON.parse(String(result.rows[0].entry))
        : undefined;
    },
    async approveExpectation(
      entry: import("../oracle/inventory-review.ts").ExpectationApproval,
      base: string,
      version: number,
      runId?: string,
    ) {
      const result = await client.execute({
        sql: "INSERT INTO inventory_expectations_v1(scope,entry) SELECT ?,? WHERE ?=(SELECT count(*) FROM inventory_edits_v1 WHERE base=?) AND (? IS NULL OR ?=(SELECT id FROM inventory_op_runs ORDER BY rowid DESC LIMIT 1)) ON CONFLICT DO NOTHING",
        args: [
          entry.scope,
          JSON.stringify(entry),
          version,
          base,
          runId ?? null,
          runId ?? null,
        ],
      });
      if (!result.rowsAffected)
        throw new Invalid("Expectations or review changed. Reload the test.");
    },
    async reviewHistory(scope: string) {
      const result = await client.execute({
        sql: "SELECT entry FROM inventory_reviews_v1 WHERE scope=? ORDER BY version",
        args: [scope],
      });
      return result.rows.map(
        (r) =>
          JSON.parse(
            String(r.entry),
          ) as import("../oracle/inventory-review.ts").ReviewEvent,
      );
    },
    async appendReview(
      scope: string,
      version: number,
      entry: import("../oracle/inventory-review.ts").ReviewEvent,
      base: string,
      editVersion: number,
      runId?: string,
    ) {
      const result = await client.execute({
        sql: "INSERT INTO inventory_reviews_v1(scope,version,entry) SELECT ?,?,? WHERE ?=(SELECT count(*) FROM inventory_edits_v1 WHERE base=?) AND (? IS NULL OR ?=(SELECT id FROM inventory_op_runs ORDER BY rowid DESC LIMIT 1)) ON CONFLICT DO NOTHING",
        args: [
          scope,
          version + 1,
          JSON.stringify(entry),
          editVersion,
          base,
          runId ?? null,
          runId ?? null,
        ],
      });
      if (!result.rowsAffected)
        throw new Invalid("Review changed. Reload this history.");
    },
    async saveSimulation(
      control: string,
      observation: FrozenObservation,
      parent?: FrozenObservation,
    ) {
      const captures = parent ? [parent, observation] : [observation];
      await client.batch(
        [
          ...captures.map((f) => ({
            sql: insert,
            args: args(verifyObservation(f)),
          })),
          {
            sql: "INSERT INTO simulation_runs_v1(seal,control,parent) VALUES(?,?,?)",
            args: [observation.seal, control, parent?.seal ?? null],
          },
        ],
        "write",
      );
    },
    async simulation(seal: string) {
      const row = (
        await client.execute({
          sql: "SELECT control,parent FROM simulation_runs_v1 WHERE seal=?",
          args: [seal],
        })
      ).rows[0];
      if (!row) throw new Invalid("Unknown simulation.");
      return {
        observation: await read(seal),
        control: String(row.control),
        parentSeal: row.parent ? String(row.parent) : undefined,
      };
    },
    async capture(value: unknown) {
      const { episode, seal } = freezeObservation(value);
      const result = await client.execute({
        sql: insert + " ON CONFLICT DO NOTHING",
        args: args({ episode, seal }),
      });
      if (!result.rowsAffected) {
        const prior = await client.execute({
          sql: "SELECT seal FROM observations_v1 WHERE test=? AND episode=? AND revision=?",
          args: [episode.test, episode.id, episode.revision],
        });
        if (prior.rows[0]?.seal !== seal)
          throw new Invalid("Observation changed. Supply a new revision.");
        await read(seal);
      }
      return { seal, created: !!result.rowsAffected };
    },
  };
}
