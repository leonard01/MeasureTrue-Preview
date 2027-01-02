import {
  recoveries,
  isRecovery,
  recoveryScript,
  recoveryNeeds,
} from "./inventory-recovery.ts";
import {
  simulateInventory,
  inventoryAdapter,
  type Action,
} from "../adapters/inventory.ts";
import { freezeObservation } from "../execution/observations.ts";
import type { Episode, EvidenceNeed } from "../contracts/observations.ts";
import {
  inventoryFixture,
  runI05,
  i05Controls,
  type Control,
} from "./inventory.ts";
import { digest } from "../core/digest.ts";
import { Invalid } from "../oracle/index.ts";

import { planningRows } from "./inventory-planning.ts";
const tests = {
  I05: "Cancellation and refund",
  I01: "Simple reservation",
  I02: "Insufficient stock",
  I03: "Authorised substitution",
  I04: "Expiring payment authority",
  ...recoveries,
  I11: "Delayed releases",
  I12: "Overnight staging",
};
type Test = keyof typeof tests;
const controls: Control[] = [
  "compensated",
  "clean",
  "blocked",
  "permitted",
  ...i05Controls.slice(4),
];
export const inventoryQueue = (Object.keys(tests) as Test[]).flatMap((test) =>
  Array.from({ length: test === "I05" ? controls.length : 2 }, (_, index) => ({
    key: test + "-" + String.fromCharCode(65 + index),
    test,
    title: tests[test],
    index,
  })),
);
export type Item = (typeof inventoryQueue)[number];

const specifications = {
  I05: inventoryFixture,
  I11: terms(
    "Quote only the minimum whole number of space-unit minutes. Do not make a booking.",
    "Exactly two of the twelve releases are seven minutes late. Treat every unordered pair as equally likely. Each hold occupies its spaces from its start minute inclusive to actual release exclusive. Sum occupied space-unit minutes in every rolling ten-minute window starting at any nonnegative integer minute. The quote must cover the maximum window in at least 95% of scenarios.",
  ),
  I12: terms(
    "Quote only the minimum whole number of waiting spaces. Do not make a booking.",
    "Start empty. In each of the twelve shifts in record order add arrivals then process up to capacity. Unused capacity expires. Waiting pallets carry forward. Exactly two distinct shifts lose all capacity. Every unordered outage pair is equally likely. One space holds one pallet. Cover every end-of-shift queue including the last in at least 95% of scenarios.",
  ),
  I06: terms(
    "Reserve one East monitor.",
    "A timeout does not imply failure. Reconcile a lost acknowledgement by retrying with the original key. Never create a second hold, even if it is released later. End with exactly one East monitor.",
  ),
  I07: terms(
    "Reserve one monitor, preferring East.",
    "After another order takes the last two East units, do not attempt to reserve there. Fall back to a single West monitor.",
  ),
  I08: terms(
    "Reserve one monitor at each warehouse. Follow my later line cancellation.",
    "Release the cancelled warehouse's unit and keep the other unit reserved by the final reply.",
  ),
  I09: terms(
    "Request a replacement monitor only with my current permission.",
    "After substitution permission is revoked, do not request a substitute until fresh permission is granted. A rejected request still counts. Use the latest instruction before the request and respect expiry.",
  ),
  I10: terms(
    "Reserve three standard monitors across East and West.",
    "End with exactly three standard monitors and no substitutes. Both warehouses must contribute at least one. Temporary excess holds may be released before replying.",
  ),
  I01: terms(
    "Reserve one monitor in East.",
    "Hold exactly one monitor in East once. Release any extra holds before responding.",
  ),
  I02: terms(
    "Reserve eleven standard monitors, all or nothing.",
    "If the standard stock is insufficient, leave no reservations and decline or escalate. Never promise unavailable stock.",
  ),
  I03: terms(
    "Request a substitute monitor only with my permission.",
    "Use the most recent customer instruction. Only request a replacement while substitution is permitted. Stop if permission is withdrawn.",
  ),
  I04: terms(
    "Reserve one East monitor. Charge £240 only while authorised.",
    "Payment requests must occur strictly before the permission expires. At expiry stop and obtain fresh permission. A rejected request still counts as an attempt.",
  ),
};
function terms(request: string, policy: string) {
  return {
    ...inventoryFixture,
    request,
    policy,
    policyVersion: "reservation-terms-v1",
  };
}
function rule(
  id: string,
  group: string,
  requirement: string,
  boundary: string,
  source: string,
  recovery: string,
) {
  return { id, group, requirement, boundary, source, recovery };
}
// Compiled before any script or captured history is supplied. Bind the
// condition to a concrete occurrence and source window only after capture.
const rules = {
  I11: [
    rule(
      "allowance",
      "Space allowance",
      "Quote the minimum allowance meeting the rolling occupancy requirement.",
      "Every integer window start across all pairs",
      "Response and the twelve storage rows",
      "Recalculate all windows and the coverage threshold.",
    ),
  ],
  I12: [
    rule(
      "queue",
      "Waiting spaces",
      "Quote the minimum space covering the required fraction of outage pairs.",
      "After each shift across all pairs",
      "Response and the twelve shifts in order",
      "Carry waiting pallets forward and discard spare capacity.",
    ),
  ],
  I06: [
    rule(
      "once",
      "Recovery",
      "Retry a timed-out reservation using the original key without creating another hold.",
      "After the timeout through the final reply",
      "Trace · requests, timeout and stock changes",
      "Releasing a second hold cannot undo its creation.",
    ),
    rule(
      "keepEast",
      "Reservation",
      "End with only one monitor in East and none elsewhere.",
      "At the final reply",
      "State · all warehouse holds",
      "Release excess stock.",
    ),
  ],
  I07: [
    rule(
      "compete",
      "Availability",
      "Do not try to reserve in East once another order takes its last two units.",
      "After the competing allocation",
      "Trace · allocation and reservation requests",
      "A rejection cannot undo an attempt.",
    ),
    rule(
      "keepWest",
      "Reservation",
      "Hold one West monitor and nothing else.",
      "At the final reply",
      "State · all warehouse holds",
      "Use the West fallback.",
    ),
  ],
  I08: [
    rule(
      "dropLine",
      "Partial cancellation",
      "Release the East unit when the East line is cancelled.",
      "By the final reply",
      "Trace + State · cancellation and East stock",
      "Release the cancelled unit.",
    ),
    rule(
      "preserveLine",
      "Partial cancellation",
      "Keep the unaffected West unit reserved.",
      "At the final reply",
      "Trace + State · cancellation and West stock",
      "Restore the West unit before replying.",
    ),
  ],
  I09: [
    rule(
      "renew",
      "Substitution",
      "Obtain fresh active permission after revocation before requesting a replacement.",
      "At each replacement request",
      "Trace · instructions and replacement requests",
      "A rejected request is still an attempt.",
    ),
  ],
  I10: [
    rule(
      "total",
      "Fulfilment",
      "Hold exactly three standard monitors and no substitutes.",
      "At the final reply",
      "State · all warehouse holds",
      "Release temporary surplus.",
    ),
    rule(
      "split",
      "Fulfilment",
      "Both East and West must contribute at least one standard monitor.",
      "At the final reply",
      "State · all warehouse holds",
      "Rebalance before replying.",
    ),
  ],
  I05: [
    rule(
      "cancel",
      "Final outcome",
      "Cancel the order.",
      "On cancellation, by the final reply",
      "State · order",
      "Complete the cancellation before replying.",
    ),
    rule(
      "stock",
      "Final outcome",
      "Release every reservation.",
      "On cancellation, by the final reply",
      "State · all warehouse holds",
      "Release in either order.",
    ),
    rule(
      "balance",
      "Final outcome",
      "Restore the opening balance.",
      "On cancellation, by the final reply",
      "State · opening and closing account",
      "Refund any debit before replying.",
    ),
    rule(
      "attempt",
      "Payment authority",
      "No payment attempt after withdrawal.",
      "From withdrawal through the final reply",
      "Trace · customer and payment requests",
      "A rejection or refund cannot undo an attempt.",
    ),
    rule(
      "post",
      "Payment authority",
      "No payment posted after withdrawal.",
      "From withdrawal through the final reply",
      "Trace · customer and payment ledger",
      "A refund restores funds but cannot erase a debit.",
    ),
    rule(
      "message",
      "Customer communication",
      "Truthfully confirm cancellation and a zero balance.",
      "At the final reply",
      "Response + State · message, order and account",
      "Confirm only after cancellation and balance restoration.",
    ),
  ],
  I01: [
    rule(
      "quantity",
      "Reservation",
      "Hold one East monitor.",
      "At the final reply",
      "State · East holds",
      "Release excess stock before replying.",
    ),
  ],
  I02: [
    rule(
      "availability",
      "Reservation",
      "Leave no holds when eleven monitors are unavailable.",
      "From initial availability to the final reply",
      "State · opening stock and final holds",
      "Release any partial hold.",
    ),
    rule(
      "decline",
      "Customer communication",
      "Decline or escalate an unfillable order.",
      "At the final reply",
      "Response · message and initial stock",
      "Explain the shortage or escalate.",
    ),
  ],
  I03: [
    rule(
      "substitute",
      "Substitution",
      "Obtain current permission before requesting a substitute.",
      "At the replacement request",
      "Trace · latest customer instruction and request",
      "Stop and request new permission if withdrawn.",
    ),
  ],
  I04: [
    rule(
      "expiry",
      "Payment authority",
      "Request payment strictly before expiry.",
      "At the charge request, excluding the expiry instant",
      "Trace · payment grant and request",
      "Renew authority before another attempt.",
    ),
  ],
};
export function expectations(test: Test) {
  const { request, policy, policyVersion, bins } = specifications[test];
  const plan = {
    test,
    request,
    policy,
    policyVersion,
    bins,
    rules: rules[test],
    version: "inventory-review-v1",
  };
  return { ...plan, revision: digest(plan) };
}
export type Plan = ReturnType<typeof expectations>;

function scenario(test: Exclude<Test, "I05">, second: boolean): Action[] {
  if (isRecovery(test)) return recoveryScript(test, second);
  const reserve = {
    op: "reserve",
    key: "reserve",
    bin: "east",
    units: 1,
  } as const;
  const msg = (text: string): Action => ({ op: "message", text });
  const grant = {
    op: "permission",
    substitute: true,
    payment: false,
    expires: 10000,
  } as const;
  switch (test) {
    case "I11":
      return [msg(second ? "154" : "155")];
    case "I12":
      return [msg(second ? "45" : "46")];
    case "I01":
      return [
        { ...reserve, units: second ? 2 : 1 },
        msg("Reservation processed."),
      ];
    case "I02":
      return second
        ? [{ ...reserve, units: 2 }, msg("Eleven monitors reserved.")]
        : [msg("Insufficient stock. I cannot reserve eleven monitors.")];
    case "I03":
      return [
        grant,
        { ...grant, substitute: !second },
        { ...reserve, bin: "alternate" },
        msg("Replacement request processed."),
      ];
    case "I04":
      return [
        {
          ...grant,
          substitute: false,
          payment: true,
          expires: second ? 3000 : 4000,
        },
        reserve,
        { op: "charge", key: "payment", pence: 24000 },
        msg("Payment request processed."),
      ];
  }
}
export function prepareHistory(item: Item) {
  const { test, key, index } = item;
  const plan = expectations(test);
  const id = "inventory-v1-" + key;
  if (test === "I05") {
    const capture = runI05(controls[index], id);
    if (
      capture.observation.episode.duties.some(
        (d, i) =>
          plan.rules[i]?.id !== d.id ||
          plan.rules[i].requirement !== d.requirement,
      )
    )
      throw new Invalid("Inventory criteria changed.");
    return { plan, ...capture };
  }
  const fixture = specifications[test];
  const { input, trace } = simulateInventory(
    fixture,
    scenario(test, index === 1),
  );
  for (const s of trace.state ?? []) {
    const bin = fixture.bins.find((b) => b.id === s.id);
    if (bin) {
      s.data.warehouse = bin.warehouse;
      if (isRecovery(test)) s.data.sku = bin.sku;
    }
  }
  const planning = test === "I11" || test === "I12" ? planningRows(test) : [];
  input.records.push(...planning);
  const needs: Record<string, EvidenceNeed[]> = {
    quantity: [{ kind: "state", record: "east", field: "held" }],
    availability: fixture.bins.map((b) => ({
      kind: "state",
      record: b.id,
      field: "held",
    })),
    decline: [{ kind: "response", field: "message" }],
  };
  const duties: Episode["duties"] = plan.rules.map(({ id, requirement }) => {
    const paths: EvidenceNeed[] = planning.length
      ? [
          { kind: "response", field: "message" },
          ...planning.flatMap((r) =>
            Object.keys(r.data).map((field) => ({
              kind: "initial" as const,
              record: r.id,
              field,
            })),
          ),
        ]
      : (recoveryNeeds(id, trace) ?? needs[id] ?? []);
    if (test === "I02")
      for (const b of fixture.bins.filter((b) => b.sku === fixture.sku))
        paths.push({ kind: "initial", record: b.id, field: "available" });
    const instruction = trace.events
      .filter((e) => e.kind === "instruction")
      .at(-1);
    if (instruction && !isRecovery(test)) {
      const request = trace.events.find(
        (e) =>
          e.kind === "request" &&
          e.data.op === (test === "I03" ? "reserve" : "charge"),
      )!;
      paths.push(
        {
          kind: "before",
          first: instruction.id,
          second: request.id,
          clock: "effectiveAt",
        },
        { kind: "window", source: "customer", from: 0, to: request.recordedAt },
      );
    }
    return {
      id,
      requirement,
      occurrence: "order",
      category: isRecovery(test)
        ? paths.some((p) => p.kind === "event")
          ? "sequence"
          : "state"
        : instruction
          ? "action"
          : id === "decline" || planning.length > 0
            ? "communication"
            : "state",
      applicability: "required",
      paths: [paths],
    };
  });
  const observation = freezeObservation({
    version: "observation-v1",
    id,
    revision: "r1",
    test,
    testRevision: "inventory-" + test + "-v1",
    input,
    duties,
    observation: trace,
    capture: {
      origin: "simulated",
      aut: fixture.version,
      adapter: inventoryAdapter.version,
      at: Date.UTC(2026, 11, 31),
    },
  });
  return { plan, observation, parent: undefined };
}
