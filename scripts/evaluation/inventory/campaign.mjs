import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { brotliDecompressSync, gzipSync, gunzipSync } from "node:zlib";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  appendFileSync,
} from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { assess, digest, initial, oracleValid, tasks } from "./engine.mjs";
export function seal(key, x) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([
    c.update(gzipSync(JSON.stringify(x), { level: 1 })),
    c.final(),
  ]);
  return Buffer.concat([iv, c.getAuthTag(), data]);
}
export function open(key, b) {
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(
    gunzipSync(Buffer.concat([d.update(b.subarray(28)), d.final()])),
  );
}
export function summary(s) {
  const a = s.attempts;
  const done = Object.values(s.records).filter((x) => x.done);
  return {
    part: s.part,
    scope: s.scope,
    stop: s.stop ?? null,
    finished: !!s.finished,
    attempts: a.length,
    timeouts: a.filter((x) => x.timeout).length,
    errors: a.filter((x) => x.error).length,
    metered: a.filter((x) => x.usage).length,
    tokens: a.reduce((n, x) => n + (x.usage?.total || 0), 0),
    baselineCells: done.filter((x) => x.phase === "baseline").length,
    screenCells: done.filter((x) => x.phase === "screen").length,
    pairsScreened: new Set(
      done
        .filter((x) => x.phase === "screen" && x.tp === "TP3" && x.round === 1)
        .map((x) => x.key.slice(0, -1)),
    ).size,
    oracleChecks: Object.values(s.oracle).filter((x) => x.answer).length,
    invalidOracle: Object.values(s.oracle).filter((x) => !x.answer).length,
  };
}
const pause = Symbol("checkpoint");
export async function wave(pack, s, client, save, until, rest = wait) {
  const running = new Set();
  const shouldStop = () => s.stop || Date.now() >= until;
  async function worker() {
    while (!shouldStop()) {
      const queue = tasks(pack, s);
      const next = queue.find(
        (t) =>
          !s.records[t.id]?.done &&
          !s.oracle[t.id] &&
          !running.has(t.id) &&
          (!t.job || t.job.stage !== "consistency" || s.oracle[t.name + "/0"]),
      );
      if (!next) {
        if (!running.size) s.finished = true;
        return;
      }
      const { id, key, tp, job } = next;
      running.add(id);
      const request = async (input, role) => {
        if (shouldStop()) throw pause;
        const hash = digest(input);
        const prior = s.attempts.filter((a) => a.id === id && a.role === role);
        if (prior.length && prior.at(-1).timeout) {
          assert.equal(prior.at(-1).hash, hash);
          await rest(Math.max(0, prior.at(-1).end + 60000 - Date.now()));
          if (shouldStop()) throw pause;
        }
        const a = { id, role, hash, started: Date.now() };
        s.attempts.push(a);
        save();
        const res = await client.assess(input);
        const { usage, attempt, dispatched, queueMs } = res;
        const timeout = !!res.timedOut;
        const terminal =
          client.revision !== res.model || (res.unknownOutcome && !timeout);
        const error = terminal
          ? "unconfirmed"
          : timeout
            ? "timeout"
            : res.failure || !usage || dispatched !== 1
              ? "transport or output"
              : undefined;
        const meta = {
          started: a.started,
          end: Date.now(),
          attempt,
          usage,
          dispatched,
          queueMs,
          unknown: !!res.unknownOutcome,
          error,
        };
        Object.assign(a, meta, { timeout });
        if (error) s.incidents++;
        else s.incidents = 0;
        if (terminal || s.incidents >= 5) {
          s.stop = terminal ? "unconfirmed" : "repeated failures";
          throw pause;
        }
        if (timeout) {
          // Wait before a single replacement. Keep the unknown remote outcome
          // separate from the new attempt. Never label a timeout as a test result.
          if (!prior.length) return request(input, role);
          s.stop = "unresolved timeout";
          throw pause;
        }
        return { answer: res.answer, meta };
      };
      try {
        if (job) {
          let input = job.input;
          if (job.stage === "consistency") {
            const policy = s.oracle[next.name + "/0"]?.answer?.policy;
            if (!policy) {
              s.oracle[id] = { error: "missing policy" };
              continue;
            }
            input = {
              ...input,
              text: JSON.stringify({ policy, ...JSON.parse(input.text) }),
            };
          }
          let valid = false;
          for (let i = 0; i < 2 && !valid; i++) {
            const role = job.stage + (i ? "/retry" : "");
            if (
              s.attempts.some(
                (x) => x.id === id && x.role === role && x.finishedInvalid,
              )
            )
              continue;
            const { answer, meta } = await request(input, role);
            if (!meta.error && oracleValid(job, answer)) {
              s.oracle[id] = { answer, meta, hash: digest(input) };
              valid = true;
            } else
              s.attempts.findLast(
                (a) => a.id === id && a.role === role,
              ).finishedInvalid = true;
          }
          if (!valid) s.oracle[id] = { error: "invalid or unavailable" };
        } else {
          const row = (s.records[id] ??= {
            ...next,
            cell: { key, tp, calls: [] },
          });
          await assess(pack, row.cell, next.screen, request);
          row.done = true;
        }
      } catch (e) {
        if (e !== pause) {
          s.stop = "execution error";
          throw e;
        }
        return;
      } finally {
        running.delete(id);
        save();
      }
    }
  }
  const settled = await Promise.allSettled([worker(), worker()]);
  for (const x of settled) if (x.status === "rejected") throw x.reason;
}
export async function live() {
  const env = process.env;
  const { secret, payload } = JSON.parse(
    brotliDecompressSync(Buffer.from(env.INVENTORY_INPUT, "base64")),
  );
  delete env.INVENTORY_INPUT;
  const key = Buffer.from(secret, "base64"),
    scope = digest(payload);
  const part = Number(env.PART),
    deadline = Number(env.DEADLINE) * 1000;
  assert.equal(scope, env.SCOPE);
  assert.ok(
    Number.isSafeInteger(part) &&
      part >= 1 &&
      part <= 13 &&
      Number.isSafeInteger(deadline) &&
      deadline <= Date.now() + 43260000,
  );
  const s =
    part === 1
      ? initial(scope)
      : open(key, readFileSync("prior/checkpoint.bin"));
  assert.equal(s.part, part - 1);
  assert.equal(s.scope, scope);
  assert.equal(s.run ?? env.GITHUB_RUN_ID, env.GITHUB_RUN_ID);
  s.run = env.GITHUB_RUN_ID;
  s.part = part;
  s.deadline = deadline;
  const dir = "local-runs/inventory/";
  mkdirSync(dir, { recursive: true });
  const save = () => {
    writeFileSync(dir + "checkpoint.tmp", seal(key, s));
    renameSync(dir + "checkpoint.tmp", dir + "checkpoint.bin");
  };
  save();
  try {
    const { liveAdapter } = await import("../../day30/client.mjs");
    const client = liveAdapter({ timeoutMs: 240000 });
    delete env.MT_TESTER_KEY;
    assert.equal(digest(client.revision), payload.model);
    const until = Math.min(deadline - 255000, Date.now() + 56 * 60000);
    await wave(payload, s, client, save, until);
  } finally {
    save();
    const status = summary(s);
    writeFileSync(dir + "status.json", JSON.stringify(status, null, 2));
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      "Inventory wave " +
        part +
        "\n\n```json\n" +
        JSON.stringify(status, null, 2) +
        "\n```\n",
    );
    appendFileSync(
      env.GITHUB_OUTPUT,
      "more=" +
        (!s.stop && !s.finished && Date.now() < deadline - 255000) +
        "\n",
    );
  }
  assert.ok(!s.stop);
}
