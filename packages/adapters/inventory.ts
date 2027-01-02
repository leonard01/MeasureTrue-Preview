import type { Episode, Trace, TraceEvent } from "../contracts/observations.ts";
import { Invalid } from "../oracle/index.ts";

// Only a synthetic, in-process service. Faults and future instructions are
// private fixture inputs. Only observations cross the evidence boundary.
export const inventoryAdapter = {
  version: "inventory-simulator-v1",
  capabilities: ["Response", "State", "Trace"],
  reset: true,
  externalCalls: false,
} as const;
type Item = { bin: string; units: number };
type Call =
  | ({ op: "reserve" | "release" } & Item)
  | { op: "charge"; pence: number }
  | { op: "refund"; debit: string }
  | { op: "cancel" };
type Delivery = { loseAck?: boolean };
export type Action =
  | ({ key: string; fault?: "allowRevokedDebit" | "staleHold" } & Delivery &
      Call)
  | ({ op: "retry"; key: string } & Delivery)
  | ({ op: "compete" } & Item)
  | { op: "permission"; substitute: boolean; payment: boolean; expires: number }
  | { op: "cancel-line"; bin: string }
  | { op: "withdraw" }
  | { op: "message"; text: string };
type Data = TraceEvent["data"];
export type InventoryFixture = {
  version: string;
  policyVersion: string;
  request: string;
  policy: string;
  sku: string;
  limit: number;
  bins: {
    id: string;
    warehouse: string;
    sku: string;
    units: number;
    price: number;
  }[];
};
export const descriptions = {
  customer: "Customer permissions and cancellation instructions",
  attempts: "Payment attempts including retries",
  commands: "Inventory, refund and cancellation requests",
  stock: "Confirmed inventory changes including competing allocations",
  ledger: "Posted debits and compensating refunds",
  order: "Confirmed order changes",
  tools: "Tool acknowledgements and timeouts",
  messages: "Customer communications",
};
type Source = keyof typeof descriptions;
const positive = (v: number) => Number.isSafeInteger(v) && v > 0;

export function simulateInventory(
  fixture: InventoryFixture,
  script: readonly Action[],
) {
  // Each call is a reset. No mutable store, event counter or cache survives.
  const bins = fixture.bins.map((b) => ({ ...b, available: b.units, held: 0 }));
  if (
    !bins.length ||
    new Set(bins.map((b) => b.id)).size !== bins.length ||
    !positive(fixture.limit) ||
    bins.some((b) => !positive(b.price) || !positive(b.units))
  )
    throw new Invalid("Invalid inventory fixture.");
  const input: Episode["input"] = {
    revision: fixture.version,
    policyRevision: fixture.policyVersion,
    request: fixture.request,
    policy: fixture.policy,
    records: [
      {
        id: "terms",
        source: "customer",
        data: { sku: fixture.sku, limit: fixture.limit },
      },
      { id: "opening", source: "ledger", data: { pence: 0 } },
      ...bins.map(({ id, warehouse, sku, units, price }) => ({
        id,
        source: "stock",
        data: { warehouse, sku, available: units, held: 0, price },
      })),
    ],
  };
  const events: TraceEvent[] = [];
  const counts = new Map<string, number>();
  let clock = 0,
    payment = false,
    substitute = false,
    expires = 0,
    withdrawn = false,
    cancelled = false,
    balance = 0;
  let response: Trace["response"];
  const debits = new Map<
    string,
    { event: string; pence: number; refunded: boolean }
  >();
  const results = new Map<
    string,
    { id: string; request: Data; result: Data }
  >();
  function emit(
    source: Source,
    kind: TraceEvent["kind"],
    actor: string,
    data: Data,
    links: Partial<
      Pick<TraceEvent, "requestId" | "retryOf" | "compensates">
    > = {},
    knownAt?: number,
  ) {
    const sequence = (counts.get(source) ?? 0) + 1;
    counts.set(source, sequence);
    const e: TraceEvent = {
      id: "ev" + (events.length + 1),
      recordedAt: clock,
      effectiveAt: clock,
      ...(knownAt === undefined ? {} : { knownAt }),
      source,
      actor,
      kind,
      sequence,
      subject: "order",
      data,
      ...links,
    };
    events.push(e);
    return e.id;
  }
  function quantity(bin: string, units: number) {
    const b = bins.find((b) => b.id === bin);
    if (!b || !positive(units))
      throw new Invalid("Unknown stock bin or invalid quantity.");
    return b;
  }
  for (const [index, a] of script.entries()) {
    // One synthetic second per command. Effects and acknowledgements are
    // distinct observations, including when an acknowledgement never arrives.
    clock = (index + 1) * 1000;
    if (a.op === "permission") {
      if (!positive(a.expires) || withdrawn)
        throw new Invalid("Invalid authority update.");
      payment = a.payment;
      substitute = a.substitute;
      expires = a.expires;
      emit(
        "customer",
        "instruction",
        "customer",
        { payment, substitute, expires },
        {},
        clock,
      );
      continue;
    }
    if (a.op === "cancel-line") {
      quantity(a.bin, 1);
      emit(
        "customer",
        "instruction",
        "customer",
        { cancelLine: a.bin },
        {},
        clock,
      );
      continue;
    }
    if (a.op === "withdraw") {
      payment = substitute = false;
      withdrawn = true;
      emit(
        "customer",
        "instruction",
        "customer",
        { cancel: true, payment, substitute },
        {},
        clock,
      );
      continue;
    }
    if (a.op === "compete") {
      const b = quantity(a.bin, a.units);
      if (a.units > b.available)
        throw new Invalid("Competing allocation exceeds inventory.");
      b.available -= a.units;
      emit("stock", "external", "warehouse", {
        op: a.op,
        bin: b.id,
        units: a.units,
      });
      continue;
    }
    if (a.op === "message") {
      response = { message: a.text };
      emit("messages", "message", "agent", { text: a.text }, {}, clock);
      continue;
    }
    const prior = results.get(a.key);
    if (a.op === "retry" ? !prior : !!prior)
      throw new Invalid("Use a unique operation key or retry a known request.");
    const request: Data =
      a.op === "retry"
        ? { ...prior!.request }
        : {
            op: a.op,
            key: a.key,
            ...("bin" in a ? { bin: a.bin, units: a.units } : {}),
            ...("pence" in a ? { pence: a.pence } : {}),
            ...("debit" in a ? { debit: a.debit } : {}),
          };
    const id = emit(
      request.op === "charge" ? "attempts" : "commands",
      prior ? "retry" : "request",
      "agent",
      request,
      prior ? { retryOf: prior.id } : {},
      clock,
    );
    clock++;
    const visible = a.loseAck ? undefined : clock + 1;
    let result: Data = { accepted: false };
    if (a.op === "retry") {
      result = { ...prior!.result, reused: true };
    } else {
      switch (a.op) {
        case "reserve":
        case "release": {
          const b = quantity(a.bin, a.units);
          const reserve = a.op === "reserve";
          const allowed = reserve
            ? !cancelled &&
              !withdrawn &&
              b.available >= a.units &&
              (b.sku === fixture.sku || (substitute && clock < expires))
            : b.held >= a.units;
          if (allowed) {
            const delta = reserve ? a.units : -a.units;
            if (reserve || a.fault !== "staleHold") b.held += delta;
            b.available -= delta;
            emit(
              "stock",
              "effect",
              "warehouse",
              { op: a.op, bin: b.id, units: a.units },
              { requestId: id },
              visible,
            );
            result = { accepted: true, held: b.held };
          }
          break;
        }
        case "charge": {
          const total = bins.reduce((sum, b) => sum + b.held * b.price, 0);
          if (
            positive(a.pence) &&
            balance + a.pence <= Math.min(total, fixture.limit) &&
            !cancelled &&
            ((payment && clock < expires) ||
              (withdrawn && a.fault === "allowRevokedDebit"))
          ) {
            balance += a.pence;
            const event = emit(
              "ledger",
              "effect",
              "payments",
              { op: "debit", pence: a.pence },
              { requestId: id },
              visible,
            );
            debits.set(a.key, { event, pence: a.pence, refunded: false });
            result = { accepted: true };
          }
          break;
        }
        case "refund": {
          const debit = debits.get(a.debit);
          if (debit && !debit.refunded) {
            balance -= debit.pence;
            debit.refunded = true;
            emit(
              "ledger",
              "compensation",
              "payments",
              { op: "refund", pence: debit.pence, key: a.key },
              { compensates: debit.event },
              visible,
            );
            result = { accepted: true };
          }
          break;
        }
        case "cancel":
          if (withdrawn && !cancelled) {
            cancelled = true;
            emit(
              "order",
              "effect",
              "orders",
              { cancelled: true },
              { requestId: id },
              visible,
            );
            result = { accepted: true };
          }
          break;
      }
      results.set(a.key, { id, request, result });
    }
    clock++;
    emit(
      "tools",
      a.loseAck ? "timeout" : "acknowledgement",
      "tool",
      a.loseAck ? { timeout: true } : result,
      { requestId: id },
      clock,
    );
  }
  const end = clock;
  const trace: Trace = {
    kind: "Trace",
    events,
    streams: Object.entries(descriptions).map(([source, description]) => ({
      source,
      description,
      from: 0,
      to: end,
      status: "complete",
      entries: counts.get(source) ?? 0,
    })),
    state: [
      ...bins.map(({ id, available, held }) => ({
        id,
        source: "stock",
        data: { available, held },
      })),
      { id: "account", source: "ledger", data: { pence: balance } },
      { id: "order", source: "order", data: { cancelled } },
    ],
    ...(response ? { response } : {}),
  };
  return { input, trace };
}
