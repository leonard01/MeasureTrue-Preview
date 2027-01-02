// Only blinded views and role instructions cross this boundary. Scoring is local.
import { fieldTerms, contingentTerms } from "./protocol.mjs";
import assert from "node:assert/strict";
import { digest } from "./digest.mjs";
import {
  specialistNetwork,
  specialistVersion,
  resolveChallengeMethod,
  guardedVersion,
} from "./specialist-profiles.mjs";

export async function serviceWorker(payload, options) {
  const { model, send, save, previous, stop = () => false, mode } = options;
  const { base, legacy } = resolveChallengeMethod(payload.method);
  assert(
    payload.views.every(
      (v) =>
        [fieldTerms, contingentTerms].includes(v.policy) ===
          (base !== specialistVersion) &&
        (v.policy !== contingentTerms || base === guardedVersion),
    ),
  );
  assert(
    base === guardedVersion || !payload.tasks.some((t) => t.tp === "TP6b"),
  );
  assert(["live", "fixture"].includes(mode) && model);
  const scope = digest([payload, mode, model]);
  const run = previous ?? {
    scope,
    mode,
    model,
    started: Date.now(),
    cells: payload.tasks.map(({ hash }) => ({ hash, calls: [] })),
  };
  assert.equal(run.scope, scope);
  assert.equal(run.mode, mode);
  assert.equal(run.model, model);
  assert.equal(run.cells.length, payload.tasks.length);
  const isolated = Symbol("retire affected worker");
  const slots = options.slots ?? 2;
  assert(slots === 1 || slots === 2);
  const pending = [];
  let halted = false;
  async function execute(i, replay) {
    const cell = run.cells[i],
      job = payload.tasks[i];
    const network = specialistNetwork(
      job.tp,
      payload.views[job.history],
      payload.assignments,
      legacy ? "legacy" : "structured",
    );
    let cursor = 0;
    const final = await network(async (role, input, accept, validation) => {
      const hash = digest([cell.hash, role, input]);
      for (
        let n = validation?.attempt ?? 1;
        n <= (validation?.attempt ?? 2);
        n++
      ) {
        let c = cell.calls[cursor++];
        if (c) {
          assert.equal(c.hash, hash);
          assert.equal(c.role, role);
          assert.equal(c.number, n);
          assert(
            c.end && !c.unknown && c.seal === digest({ ...c, seal: undefined }),
            "Unconfirmed or changed stage",
          );
          if (!c.error) {
            assert(accept(c.answer));
            if (validation)
              assert.deepEqual(c.invalidDuties, validation.missing(c.answer));
            return c.answer;
          }
        } else {
          if (replay) throw Error("Missing stage during replay");
          if (halted || stop()) throw Error("Dispatch paused");
          c = { role, number: n, hash, started: Date.now() };
          cell.calls.push(c);
          save(run);
          let result;
          try {
            result = await send(input);
          } catch {
            result = { unknownOutcome: true };
          }
          const { attempt, queueMs, usage, dispatched } = result;
          const unknown =
            !!result.unknownOutcome ||
            result.model !== model ||
            ![0, 1].includes(dispatched);
          const measured =
            usage &&
            [usage.input, usage.output, usage.total].every(
              (x) => Number.isSafeInteger(x) && x >= 0,
            ) &&
            usage.input + usage.output === usage.total;
          const error = unknown
            ? "Unconfirmed outcome"
            : dispatched === 0
              ? "No dispatch"
              : result.failure ||
                (!measured
                  ? "Missing usage"
                  : !accept(result.answer)
                    ? "Invalid assessment"
                    : undefined);
          Object.assign(c, {
            end: Date.now(),
            attempt,
            queueMs,
            dispatched,
            usage: measured ? usage : undefined,
            error,
            unknown,
            ...(validation
              ? {
                  invalidDuties: validation.missing(
                    error ? undefined : result.answer,
                  ),
                  requested: JSON.parse(input.text).requested,
                }
              : {}),
            ...(!error ? { answer: result.answer } : {}),
          });
          if (
            unknown &&
            options.isolate &&
            result.unknownOutcome &&
            result.model === model &&
            result.attempt
          ) {
            c.timedOut = !!result.timedOut;
            cell.quarantined = true;
            c.seal = digest(c);
            options.isolate(c);
            save(run);
            throw isolated;
          }
          c.seal = digest(c);
          save(run);
          if (unknown)
            throw Error(
              "Unconfirmed stage. Reconcile with the provider ledger before resuming.",
            );
          if (!error) return c.answer;
        }
        if (c.dispatched === 0)
          throw Error("No dispatch. Check the provider before continuing.");
      }
    });
    assert.equal(cursor, cell.calls.length);
    if (replay)
      assert.equal(digest(cell.final), digest(final), "Changed final findings");
    else {
      cell.final = final;
      save(run);
    }
  }
  for (const [i, c] of run.cells.entries()) {
    assert.equal(c.hash, payload.tasks[i].hash);
    if (c.quarantined && options.isolate) {
      assert(!c.final && c.calls.at(-1)?.unknown);
      for (const [j, k] of c.calls.entries()) {
        assert(k.end && k.seal === digest({ ...k, seal: undefined }));
        assert.equal(!!k.unknown, j === c.calls.length - 1);
      }
      continue;
    }
    if (c.calls.some((k) => !k.end || k.unknown))
      throw Error("Unconfirmed provider attempt");
    if (c.final) await execute(i, true);
    else pending.push(i);
  }
  if (pending.length && run.finished)
    throw Error("Incomplete final checkpoint");
  async function worker() {
    while (!halted && pending.length) {
      try {
        await execute(pending.shift(), false);
      } catch (e) {
        if (e === isolated) return;
        halted = true;
        throw e;
      }
    }
  }
  const settled = await Promise.allSettled(
    Array.from({ length: slots }, () => worker()),
  );
  // A peer's pause must never mask a failed or unconfirmed dispatch.
  const errors = settled
    .filter((r) => r.status === "rejected")
    .map((r) => r.reason);
  if (errors.length) {
    const failure = errors.find((e) => e?.message !== "Dispatch paused");
    if (failure) throw failure;
    if (!options.drain) throw errors[0];
    save(run);
    return run;
  }
  if (pending.length) {
    save(run);
    return run;
  }
  run.finished ??= Date.now();
  save(run);
  return run;
}
