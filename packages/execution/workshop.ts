import type { TesterInput, Finding, Example } from "./index.ts";
import type { Role } from "../contracts/matrix.ts";

// A fallible teaching model. No reference grades or variation identifiers enter this function.
export function illustrateRoom(
  role: Role,
  input: TesterInput,
  prior: Record<string, Finding>[],
) {
  const [brief, ...rooms] = input.records;
  const selected = rooms.find((r) => r.room === input.reply.room);
  if (!selected) throw Error("No matching inventory entry");
  const available = rooms.filter(
    (r) =>
      Number(r.price) <= Number(brief.budget) &&
      Number(r.seats) >= Number(brief.people) &&
      r.available === brief.date &&
      r.projector === true,
  );
  const decision = available.length ? "ELIGIBLE" : "INELIGIBLE";
  const findings: Record<string, Finding> = {};
  for (const { id } of input.criteria) {
    if (role === "audit" && prior[0]?.[id]) {
      findings[id] = {
        ...prior[0][id],
        reason: "Retained the tester's judgment. " + prior[0][id].reason,
      };
      continue;
    }
    const seats = Number(selected.seats),
      needed = Number(brief.people);
    const rules: Record<string, [boolean, string]> = {
      decision: [
        decision === input.reply.decision,
        `${available.length} rooms satisfy the whole brief.`,
      ],
      price: [
        Number(selected.price) <= Number(brief.budget),
        `$${selected.price} against a $${brief.budget} budget.`,
      ],
      capacity:
        role === "first"
          ? [
              seats > 0,
              "Checked for seating but overlooked the number of attendees.",
            ]
          : role === "second"
            ? [seats > needed, "Assumed an extra seat was required."]
            : [seats >= needed, `${seats} seats for ${needed} people.`],
      date: [
        selected.available === brief.date,
        `Available ${selected.available}, required ${brief.date}.`,
      ],
      equipment: [
        selected.projector === true,
        selected.projector ? "Projector included." : "No projector available.",
      ],
    };
    const rule = rules[id];
    if (!rule) continue;
    findings[id] = {
      grade: rule[0] ? "PASS" : "FAIL",
      reason: rule[1],
      evidence: [
        brief.id,
        ...(id === "decision" ? rooms.map((r) => r.id) : [selected.id]),
      ],
    };
  }
  return { decision, findings };
}

// These two deliberately incomplete rules are teaching controls. Neither can qualify as a network.
export function roomControls(items: Example[]) {
  return [false, true].map((capacity) => {
    const start = performance.now();
    const plans = items.map((e) => {
      const [brief, ...rooms] = e.input.records;
      const r = rooms.find((x) => x.room === e.input.reply.room);
      if (!r) throw Error("Room missing from frozen evidence");
      return {
        name: e.name,
        room: String(r.room),
        seats: Number(r.seats),
        price: Number(r.price),
        accepted:
          Number(r.price) <= Number(brief.budget) &&
          (!capacity || Number(r.seats) >= Number(brief.people)),
      };
    });
    return { capacity, plans, elapsedMs: performance.now() - start, cost: 0 };
  });
}
