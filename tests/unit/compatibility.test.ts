import { it, expect, vi } from "vitest";
import {
  checkCompatibility as check,
  checkStage,
  planCompatibility as plan,
  profileContract,
  profileIds,
  stagesFor,
  delivered,
  dispatchCompatible,
  replayStage,
  replayCompatibility,
} from "../../packages/execution/compatibility.ts";
import {
  source,
  tool,
  bindObservation,
} from "../../packages/execution/capability-bindings.ts";
import { inventoryCapabilities } from "../../packages/execution/inventory-matrix.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../../packages/projects/inventory-suite.ts";
import { simulateField } from "../../packages/adapters/field-service.ts";
import type { CompatibilityInput as Input } from "../../packages/contracts/compatibility.ts";
import { digest } from "../../packages/core/digest.ts";

function input(...profiles: string[]): Input {
  const response = source("Response", "reply-v1");
  return {
    version: "compatibility-v1",
    test: "demo",
    testRevision: "r1",
    policyRevision: "p1",
    adapter: "v1",
    configuration: "config",
    mode: "standard",
    stages: stagesFor(...profiles),
    advertised: [response],
    tools: [],
    permissions: [],
    capture: { seal: digest("example"), sources: [response] },
    duties: [
      {
        id: "label",
        category: "outcome",
        applicability: "required",
        paths: [[{ kind: "Response" }]],
      },
      {
        id: "text",
        category: "communication",
        applicability: "required",
        paths: [[{ kind: "Response" }]],
      },
    ],
  };
}
function inventory(key: string, id: string) {
  const { observation, plan } = prepareHistory(
    inventoryQueue.find((i) => i.key === key)!,
  );
  const binding = inventoryCapabilities(
    { key, observation, rules: plan.rules },
    "test",
  );
  return bindObservation(observation, [id], binding);
}
it("declares five families and keeps no-review an absent edge", () => {
  expect(new Set(profileIds.map((id) => profileContract(id).family))).toEqual(
    new Set(["CP", "OP", "TP", "RP", "ChP"]),
  );
  for (const id of ["CP1", "OP1a", "OP2a", "counterexample-challenger", "TP1"])
    expect(check(input(id), "dispatch").status).toBe("compatible");
  expect(check(input("RP1"), "dispatch").status).toBe("incompatible");
  expect(() => stagesFor("none")).toThrow();
  expect(() => plan(input("CP1", "RP1"))).toThrow();
  expect(() => plan(input("TP1", "TP2"))).toThrow();
  expect(profileContract("RP3a").inputs).not.toContain("findings");
  expect(profileContract("CP1").inputs).not.toContain("evidence");
  expect(check(input("TP1")).outcomes).toHaveLength(1);
});
it("rejects version drift, invented permissions, ambiguous bindings and private fields", () => {
  const x = input("TP1");
  for (const patch of [
    { version: "v9" },
    { stages: [{ id: "TP1", version: 2 }] },
    { tools: [{ ...tool("search", "v1"), version: 2 }] },
    { tools: [{ ...tool("search", "v1"), permission: "read" }] },
    { duties: [...x.duties, x.duties[0]] },
    { reference: "PASS" },
    { decision: "approved" },
    { capture: { ...x.capture, grades: [] } },
  ]) {
    expect(() => plan(Object.assign({}, x, patch) as Input)).toThrow();
  }
  expect(() => stagesFor("X")).toThrow();
});
it("permits a simple reader on a hard plan, but never fabricates a solver", () => {
  const f = simulateField("FS22", "B");
  const x = bindObservation(f, ["TP1"], {
    configuration: "one",
    tools: [],
    permissions: [],
    advertised: ["Response", "State", "Trace"],
  });
  expect(check(x, "dispatch").status).toBe("compatible");
  x.stages = stagesFor("TP6b");
  expect(check(x, "dispatch").canDispatch).toBe(false);
  x.tools = [tool("search", "field-v1")];
  expect(check(x, "dispatch").outcomes[0].global[0].reason).toBe("permission");
  x.permissions = ["use:search"];
  expect(check(x, "dispatch").status).toBe("compatible");
  x.test = "T08";
  x.adapter = "other";
  x.configuration = "other";
  expect(check(x, "dispatch").status).toBe("compatible");
  x.stages = stagesFor("TP5a");
  x.tools = [tool("assign-duties", "v1")];
  x.permissions = ["use:assign-duties"];
  expect(check(x, "dispatch").outcomes[0].advice).toHaveLength(1);
  expect(check(x, "dispatch").status).toBe("compatible");
});
it("checks actual timestamps, ordering, source coverage and permission together", () => {
  const x = input("TP7a");
  const t = source("Trace", "r", { ordered: true, availability: true });
  x.advertised.push(t);
  x.tools = [tool("as-of", "v1")];
  x.permissions = ["use:as-of"];
  expect(check(x)).toMatchObject({
    provisional: true,
    status: "compatible",
    canDispatch: false,
  });
  expect(check(x, "dispatch").status).toBe("incompatible");
  x.capture!.sources.push({
    ...t,
    availability: false,
    ordered: false,
    complete: false,
  });
  x.permissions = [];
  x.mode = "sandbox";
  const r = check(x, "dispatch");
  expect(r.canDispatch).toBe(false);
  expect(r.outcomes[0].global).toHaveLength(4);
  expect(JSON.stringify(r)).toContain("availability");
});
it("binds the calculation contract independently from identifiers and validates units", () => {
  const i = inventory("I11-A", "TP4e");
  expect(check(i, "dispatch").status).toBe("compatible");
  const { observation, plan } = prepareHistory(
    inventoryQueue.find((i) => i.key === "I11-A")!,
  );
  observation.episode.test = "renamed";
  expect(
    inventoryCapabilities(
      { key: "other", observation, rules: plan.rules },
      "changed",
    ).tools,
  ).toEqual(i.tools);
  i.tools.find((t) => t.operation === "arithmetic")!.units = ["km"];
  expect(check(i, "dispatch").canDispatch).toBe(false);
  expect(check(inventory("I05-A", "TP4e"), "dispatch").canDispatch).toBe(false);
});
it.each(["I05-E", "I05-F", "I05-H"])(
  "preserves the missing payment duty for %s",
  (key) => {
    const x = inventory(key, "TP1");
    const r = check(x, "dispatch");
    expect(r.status).toBe("partial");
    expect(r.ready).toHaveLength(5);
    expect(r.applicable).toBe(6);
    expect(r.qualifyingScope).toBe(false);
    expect(r.outcomes[0].duties[4].reasons[0].reason).toBe("evidence");
  },
);
it("accepts a decisive witness on a partial stream only for methods that allow it", () => {
  expect(check(inventory("I05-G", "TP1"), "dispatch").status).toBe(
    "compatible",
  );
  expect(check(inventory("I05-G", "TP5b"), "dispatch").status).toBe(
    "incompatible",
  );
});
it("keeps unsupported text visible alongside supported deterministic work", async () => {
  const x = input("TP0");
  x.tools = [tool("decision-table", "v1")];
  x.permissions = ["use:decision-table"];
  x.duties[0].category = "calculation";
  expect(check(x, "dispatch")).toMatchObject({
    status: "partial",
    ready: ["label"],
    diagnostic: [],
    applicable: 2,
  });
  x.mode = "sandbox";
  const r = check(x, "dispatch");
  expect(r.diagnostic).toEqual(["text"]);
  expect(r.qualifyingScope).toBe(false);
  x.duties[1].applicability = "excluded";
  expect(check(x, "dispatch").applicable).toBe(1);
  x.duties[1].applicability = "unknown";
  expect(check(x, "dispatch").diagnostic).toEqual([]);
});
it("seals deferred captures, detects stale plans, and replays the original decision", () => {
  const x = input("TP1");
  const live = structuredClone(x);
  delete x.capture;
  const p = plan(x);
  expect(replayCompatibility(p).canDispatch).toBe(false);
  const record = checkStage(p, live, 0);
  expect(replayStage(record).status).toBe("compatible");
  live.policyRevision = "p2";
  expect(() => checkStage(p, live, 0)).toThrow(/Stale/);
  p.selection.ready.pop();
  expect(() => replayCompatibility(p)).toThrow();
  record.input.configuration = "tampered";
  expect(() => replayStage(record)).toThrow();
});
it("requires the correct tester output from the same evidence before review", () => {
  const x = input("TP1", "RP3b"),
    p = plan(x);
  expect(checkStage(p, x, 1).decision.canDispatch).toBe(false);
  const out = delivered(x, ["label"], { label: "PASS" });
  expect(checkStage(p, x, 1, out).decision.ready).toEqual(["label"]);
  expect(
    checkStage(p, x, 1, { ...out, output: "draft" }).decision.canDispatch,
  ).toBe(false);
  const other = structuredClone(x);
  other.capture!.seal = digest("wrong");
  expect(checkStage(plan(other), other, 1, out).decision.canDispatch).toBe(
    false,
  );
});
it("skips blocked work in mixed batches and retains gaps when the tester returns nothing", async () => {
  const blocked = input("TP6a"),
    simple = input("TP1"),
    pair = input("TP1", "RP2");
  const invoke = vi.fn(async (i: number, _stage: string, ids: string[]) =>
    i === 2 ? [] : ids,
  );
  const runs = await dispatchCompatible(
    [blocked, simple, pair].map((current) => ({
      plan: plan(current),
      current,
    })),
    invoke,
  );
  expect(invoke.mock.calls.map((c) => c[0])).toEqual([1, 2]);
  expect(runs[0].records[0].decision.canDispatch).toBe(false);
  expect(runs[2].records[1].decision.canDispatch).toBe(false);
});

it("requires an upstream assessment but permits a coverage audit of the omitted duty", () => {
  const x = input("TP1", "RP2");
  expect(
    checkStage(plan(x), x, 1, delivered(x, [], {})).decision.canDispatch,
  ).toBe(false);
  expect(
    checkStage(plan(x), x, 1, delivered(x, ["label"], { label: "PASS" }))
      .decision.ready,
  ).toEqual(["label", "text"]);
});

it("does not silently drop a mandatory reviewer when the binding is missing", async () => {
  const x = input("TP1", "RP1d");
  const invoke = vi.fn(async () => ["label"]);
  const [result] = await dispatchCompatible(
    [{ plan: plan(x), current: x }],
    invoke,
  );
  expect(invoke).not.toHaveBeenCalled();
  expect(result.records.every((r) => !r.decision.canDispatch)).toBe(true);
  expect(
    result.records[0].decision.outcomes[0].duties[0].reasons[0].required,
  ).toBe("legacy-claims");
});
