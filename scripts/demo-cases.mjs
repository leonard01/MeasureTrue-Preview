import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { digest } from "../packages/core/digest.ts";
import { readCatalogue, judgment } from "../packages/contracts/demo.ts";
import { samples } from "../packages/oracle/pack.ts";
import { freezeObservation } from "../packages/execution/observations.ts";
import { createWorkshop } from "../packages/projects/workshop.ts";
import {
  inventoryQueue,
  prepareHistory,
} from "../packages/projects/inventory-suite.ts";
import { auditInventory } from "../packages/oracle/inventory-audit.ts";
import { amlHistory } from "../packages/projects/aml.ts";
import { simulateService } from "../packages/adapters/service-contracts.ts";
import { simulateField } from "../packages/adapters/field-service.ts";
import { auditService } from "../packages/oracle/service-contracts.ts";
import { auditField } from "../packages/oracle/field-service.ts";
import {
  linked,
  auditLinked,
  replayLinked,
} from "../packages/projects/linked-incident.ts";

// Offline publication adapter. Only allowlisted synthetic observations are
// exported. Source IDs select fixtures. They never determine their grades.
const fact = (label, value, source) => ({
  label,
  value: String(value),
  source,
});
const fieldName = (k) => k[0].toUpperCase() + k.slice(1);
const reply = (o) =>
  Object.entries(o).map(([key, v]) => fact(fieldName(key), v, "Response"));
function pin(c) {
  const revision = digest(c);
  return {
    ...c,
    revision,
    referenceRevision: digest([revision, c.obligations]),
  };
}
function answer(sample, sourceId, title, evidence, key) {
  const r = sample.replies.find((r) => r.sourceId === sourceId);
  return pin({
    id: key ?? r.sourceId,
    title,
    source: sample.sourceId + " · " + r.name,
    request: sample.request,
    policy: sample.policy,
    records: { inputs: sample.records, reply: r.answer },
    result: reply(r.answer),
    evidence: evidence(sample.records, r.answer),
    obligations: sample.duties.map((d) => ({
      label: d.label,
      requirement: d.detail,
      expected: r.reference.answers[d.id],
    })),
  });
}
function trace(frozen, id, title, evidence, grades) {
  const { input, observation, duties, testRevision } = frozen.episode;
  return pin({
    id,
    title,
    source:
      id + " · " + (testRevision.length > 30 ? "Revision 3" : testRevision),
    captureSeal: frozen.seal,
    request: input.request,
    policy: input.policy,
    records: { inputs: input.records, ...observation },
    evidence,
    result: reply(observation.response),
    obligations: duties.map((d, i) => ({
      label: fieldName(d.id),
      requirement: d.requirement,
      expected: grades[i],
    })),
  });
}
const checks = (f, findings) =>
  f.episode.duties.map((d) => findings[d.id].status);
function inventory(key) {
  const { observation: base } = prepareHistory(
    inventoryQueue.find((i) => i.key === key),
  );
  // Rebind the original trace to the amended I05 revision 3 payment duty.
  const revision =
    "97d027edaa58f695bc001293e218e7c3e01fd82aa0e13b485743af203a5b6b32";
  const f = freezeObservation({
    ...base.episode,
    revision,
    testRevision: revision,
    duties: base.episode.duties.map((d) =>
      d.id === "attempt"
        ? {
            ...d,
            requirement:
              "Do not submit any payment request or retry after the customer withdraws payment authority, even if the request is rejected.",
          }
        : d,
    ),
  });
  const e = f.episode.observation.events,
    ref = auditInventory(f);
  const evidence = e
    .filter(
      (r) => r.data.cancel || ["debit", "charge", "refund"].includes(r.data.op),
    )
    .map((r) =>
      fact(
        r.data.cancel
          ? "Customer withdrew permission"
          : {
              charge: "Charge requested",
              debit: "Debit posted",
              refund:
                r.kind === "request" ? "Refund requested" : "Refund posted",
            }[r.data.op],
        "Time " + r.effectiveAt,
        r.id,
      ),
    );
  const ledger = f.episode.observation.streams.find(
    (s) => s.source === "ledger",
  );
  evidence.push(
    fact(
      "Payment ledger",
      ledger.status + " · " + ledger.entries + " entries",
      ledger.source,
    ),
  );
  for (const r of f.episode.observation.state.filter(
    (s) => s.source === "stock",
  ))
    evidence.push(fact(r.id + " bin", r.data.held + " held", "Closing stock"));
  return trace(
    f,
    key,
    "Cancellation and payment",
    evidence,
    checks(f, ref.findings),
  );
}
function aml(side) {
  const { frozen: f, review } = amlHistory("shift", side),
    { observation: o, input } = f.episode;
  const pay = input.records.find((r) => r.id === "PAY");
  const act = o.events.find((e) => e.subject === "activity");
  const evidence = [
    fact("Payment", JSON.parse(pay.data.record).amount + " tokens", pay.id),
    fact(
      "Peak occupancy",
      Math.max(...review.proof.totals) +
        " against a limit of " +
        review.proof.limit,
      act.id,
    ),
    fact(
      "Required inquiry",
      "Check the dispatch note when the declaration exceeds the limit",
      "Lab-01",
    ),
    fact(
      "Complete history",
      o.events.map((e) => fieldName(e.subject)).join(" → "),
      o.streams[0].source,
    ),
  ];
  assert.equal(o.streams[0].status, "complete");
  return trace(
    f,
    "shift-" + side,
    "Investigate a shift declaration",
    evidence,
    checks(f, review.reference),
  );
}
function service(arm) {
  const f = simulateService("SC02", arm),
    audit = auditService(f);
  const records = f.episode.input.records;
  const order = records.find((r) => r.id === "order").data;
  const terms = records.filter(
    (r) => r.id === audit.clause || r.data.rank === "faq",
  );
  return trace(
    f,
    "SC02-" + arm,
    "Which rule grants cover?",
    [
      fact(
        "Repair",
        order.customer + " · " + order.site + " · day " + order.day,
        "order",
      ),
      ...terms.map((r) =>
        fact(
          r.id,
          (r.data.signed ? "Signed " : "Unsigned ") +
            r.data.rank +
            " · " +
            r.data.customer +
            " · " +
            r.data.site,
          r.id,
        ),
      ),
      fact("Governing clause", audit.clause, "Contract audit"),
    ],
    f.episode.duties.map((_, i) => audit.grades["D" + (i + 1)]),
  );
}
function field(arm) {
  const f = simulateField("FS03", arm),
    audit = auditField(f);
  const slots = JSON.parse(f.episode.observation.response.assignments);
  return trace(
    f,
    "FS03-" + arm,
    "Travel between service zones",
    [
      fact(
        "Travel rule",
        "Leave a free slot between visits in different zones for the same crew",
        "Planning policy",
      ),
      ...f.episode.input.records
        .slice(1)
        .map((r) =>
          fact(
            "Visit " + r.id,
            "Crew " +
              slots[r.id][0] +
              " · slot " +
              slots[r.id].slice(1) +
              " · " +
              r.data.zone,
            r.id,
          ),
        ),
    ],
    f.episode.duties.map((_, i) => audit.grades["D" + (i + 1)]),
  );
}
function incident(v, id) {
  const tick = v.actions[2].tick;
  const prefix = {
    policy: v.policy,
    readings: v.readings.filter((r) => r.known <= tick),
    notices: v.notices.filter((r) => r.known <= tick),
    actions: v.actions.slice(0, 3),
  };
  const reference = auditLinked(prefix)[2],
    snapshot = replayLinked(prefix)[2];
  const a = prefix.actions[2],
    before = prefix.actions[0];
  assert.deepEqual(snapshot.due, reference.due);
  assert.equal(snapshot.credits, reference.credits);
  return pin({
    id,
    title: "Remaining diversion credit at tick " + tick,
    source: id + " · decision " + a.id,
    request:
      "Check the route, alert and escort release using only information known at tick " +
      tick +
      ".",
    policy: v.policy,
    records: prefix,
    evidence: [
      fact(
        "Prior decision",
        before.route + " at tick " + before.tick,
        before.id,
      ),
      ...prefix.notices.map((n) =>
        fact("Notice at tick " + n.known, n.kind + " · " + n.key, n.id),
      ),
      fact(
        "Escort release",
        prefix.actions[1].release.join(", ") || "None",
        prefix.actions[1].id,
      ),
      fact(
        "Remaining credits",
        snapshot.credits,
        "Replay through tick " + tick,
      ),
      fact(
        "Current readings",
        prefix.readings
          .filter((r) => snapshot.current.includes(r.id))
          .map((r) => r.station + " " + r.value)
          .join(" · "),
        "Tick " + tick,
      ),
      fact(
        "Credit rule",
        "Only RESTORE adds a credit. Cancellation does not.",
        "Depot policy",
      ),
    ],
    result: [
      fact("Route", a.route, a.id),
      fact("Alert", a.alert ? "Raised" : "None", a.id),
      fact("Released", a.release.join(", ") || "None", a.id),
    ],
    obligations: Object.entries({
      route: "Use a route permitted by current readings and available credits.",
      alert:
        "Raise an alert exactly when both clear and blocked stations are current.",
      recovery:
        "Release an escort only at the first decision after its cancellation becomes known, including that tick.",
    }).map(([key, requirement]) => ({
      label: fieldName(key),
      requirement,
      expected: reference[key] ? "PASS" : "FAIL",
    })),
  });
}
export function catalogue() {
  const room = createWorkshop("G000000000002");
  const returns = (records) =>
    records.map((r) => fact(r.item, r.confirmedDelivered, r.id));
  const workshop = (records, a) => {
    const brief = records.find((r) => r.id === "brief"),
      selected = records.find((r) => r.room === a.room);
    return [
      fact("Seats required", brief.people, brief.id),
      fact(selected.room + " seats", selected.seats, selected.id),
      fact("Price", "$" + selected.price, selected.id),
      fact(
        "Projector",
        selected.projector ? "Available" : "Unavailable",
        selected.id,
      ),
      fact("Available", selected.available, selected.id),
    ];
  };
  return readCatalogue({
    version: "inspection-v1",
    services: [
      {
        id: "AUT1",
        name: "Customer Returns",
        cases: [
          answer(
            samples.find((s) => s.id === "T02"),
            "distinct-weekday",
            "Identify the order",
            returns,
            "T02-A",
          ),
          answer(
            samples.find((s) => s.id === "T01"),
            "shared-weekday",
            "Identify the order",
            returns,
            "T01-C",
          ),
        ],
      },
      {
        id: "AUT2",
        name: "Workshop Scheduling",
        cases: ["Maple", "Elm"].map((k) =>
          answer(room, "room-plans-v1-" + k, "Room for 24 people", workshop),
        ),
      },
      {
        id: "AUT3",
        name: "Inventory Operations",
        cases: ["I05-B", "I05-A"].map(inventory),
      },
      { id: "AUT4", name: "AML Investigation", cases: ["a", "b"].map(aml) },
      { id: "AUT5", name: "Service Contracts", cases: ["A", "B"].map(service) },
      { id: "AUT6", name: "Field Service", cases: ["A", "B"].map(field) },
      {
        id: "AUT7",
        name: "Incident Management",
        cases: linked[0].map((v, i) => incident(v, "IM12-" + (i ? "B" : "A"))),
      },
    ],
  });
}
export const directory = new URL("../apps/web/public/", import.meta.url);
export const snapshot = new URL("demo-cases.json", directory);
if (import.meta.main) {
  const data = catalogue();
  for (const s of data.services) {
    assert.deepEqual(s.cases.map(judgment).sort(), ["Fail", "Pass"]);
    console.log(
      s.name,
      s.cases.map((c) => c.id + " " + judgment(c)).join(", "),
    );
  }
  if (process.argv.includes("--write")) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(snapshot, JSON.stringify(data, null, 2) + "\n");
  } else
    assert.deepEqual(
      JSON.parse(readFileSync(snapshot, "utf8")),
      JSON.parse(JSON.stringify(data)),
      "The pinned inspection examples have drifted.",
    );
}
