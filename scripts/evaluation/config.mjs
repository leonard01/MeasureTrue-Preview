import assert from "node:assert/strict";
import { digest } from "../../packages/core/digest.ts";
import { testerInput } from "../../packages/execution/index.ts";
import existing from "./returns.json" with { type: "json" };
import additional from "./candidates.json" with { type: "json" };
import config from "./queue.json" with { type: "json" };

export const targets = {
  TC1: [],
  TC2: ["TP1"],
  TC3: ["TP1", "TP2"],
  TC4: ["TP2", "TP3"],
  "TC5+": ["TP3"],
  baseline: ["TP1", "TP2", "TP3"],
};
export function compile(settings, additions) {
  const int = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max;
  const {
    enabled,
    screen,
    regression,
    confirmationRounds,
    weights,
    repeatVersion,
  } = settings;
  assert.deepEqual(Object.keys(settings).sort(), [
    "confirmationRounds",
    "enabled",
    "regression",
    "regressionHours",
    "repeatVersion",
    "screen",
    "weights",
  ]);
  assert.equal(typeof enabled, "boolean");
  assert.ok(
    Array.isArray(screen) &&
      Array.isArray(regression) &&
      Array.isArray(additions),
  );
  assert.ok(int(confirmationRounds, 20));
  assert.ok(
    settings.regressionHours === 0 ||
      (int(settings.regressionHours, 8760) && settings.regressionHours >= 6),
  );
  assert.deepEqual(Object.keys(weights).sort(), [
    "confirm",
    "regression",
    "screen",
  ]);
  assert.ok(Object.values(weights).every((n) => int(n, 100)));
  assert.ok(
    repeatVersion &&
      typeof repeatVersion === "object" &&
      !Array.isArray(repeatVersion),
  );
  const extras = additions.map((row) => {
    assert.match(row.group, /^N[0-9]{2,5}$/);
    assert.ok(!Object.hasOwn(row, "approved") && row.target !== "baseline");
    assert.equal(row.key, row.group + row.key.slice(-1));
    assert.match(row.key, /^N[0-9]{2,5}[AB]$/);
    assert.equal(typeof row.risk, "string");
    assert.ok(row.risk.length <= 140 && !/[\r\n]/.test(row.risk));
    return { ...row, inputHash: row.inputHash ?? digest(row.input) };
  });
  const rows = [...existing, ...extras];
  const groups = Object.groupBy(rows, (r) => r.group);
  assert.equal(
    new Set(rows.map((r) => r.key)).size,
    rows.length,
    "Duplicate reply",
  );
  for (const [id, items] of Object.entries(groups)) {
    assert.equal(items.length, 2, "Expected a reply pair for " + id);
    const target = items[0].target;
    assert.ok(Object.hasOwn(targets, target));
    assert.ok(
      items.some((x) => Object.values(x.reference).includes("FAIL")) &&
        items.some((x) =>
          Object.values(x.reference).every((g) => g === "PASS"),
        ),
      "Include a passing and a failing reply in " + id,
    );
    for (const row of items) {
      testerInput(row);
      assert.equal(row.target, target);
      assert.equal(Boolean(row.approved), target === "baseline");
      assert.ok(row.input.criteria.length > 0 && row.input.records.length > 0);
      assert.deepEqual(
        Object.keys(row.reference).sort(),
        row.input.criteria.map((c) => c.id).sort(),
      );
      assert.ok(
        Object.values(row.reference).every((v) => ["PASS", "FAIL"].includes(v)),
      );
    }
  }
  const ids = [...screen, ...regression];
  assert.equal(new Set(ids).size, ids.length, "Duplicate queue ID");
  for (const id of ids) {
    assert.ok(typeof id === "string" && groups[id], "Unknown queue ID");
    assert.equal(regression.includes(id), groups[id][0].target === "baseline");
  }
  for (const [id, n] of Object.entries(repeatVersion))
    assert.ok(groups[id] && int(n, 1000000));
  return { settings, groups, rows: ids.flatMap((id) => groups[id]), ids };
}
export const queue = compile(config, additional);
