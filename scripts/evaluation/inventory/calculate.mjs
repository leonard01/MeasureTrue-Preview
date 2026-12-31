// Bounded numeric checks for the synthetic Inventory comparison. No reference inputs.
function schedule(facts, op, inputs, unit, result) {
  const bad = {
    status: "invalid",
    reason: "schedule inputs, units or bounds",
  };
  const queue = op === "carryPeak";
  const fields = queue
    ? ["arrivals", "capacity"]
    : ["startMinute", "releaseMinute", "spaces"];
  const ids = Object.keys(facts)
    .filter((x) => x.endsWith("." + fields[0]))
    .map((x) => x.split(".")[0]);
  if (
    !Array.isArray(inputs) ||
    inputs.length !== 12 ||
    ids.length !== 12 ||
    inputs.some((x, i) => x !== ids[i]) ||
    unit !== (queue ? "spaces" : "spaceMinutes") ||
    typeof result !== "number" ||
    !Number.isSafeInteger(result)
  )
    return bad;
  const rows = ids.map((id) =>
    fields.map((field) => facts[id + "." + field]?.value),
  );
  if (
    rows.some((row) =>
      row.some((x) => !Number.isSafeInteger(x) || x < 0 || x > 10000),
    ) ||
    (!queue && rows.some(([s, t, n]) => s >= t || t > 120 || !n))
  )
    return bad;
  const peaks = [];
  for (let a = 0; a < 11; a++)
    for (let b = a + 1; b < 12; b++) {
      let peak = 0;
      if (queue) {
        let waiting = 0;
        rows.forEach(([arrive, cap], i) => {
          waiting = Math.max(
            0,
            waiting + arrive - (i === a || i === b ? 0 : cap),
          );
          peak = Math.max(peak, waiting);
        });
      } else {
        const occupancy = Array(127).fill(0);
        rows.forEach(([s, t, n], i) => {
          for (let k = s; k < t + (i === a || i === b ? 7 : 0); k++)
            occupancy[k] += n;
        });
        let total = 0;
        occupancy.forEach((n, i) => {
          total += n - (occupancy[i - 10] ?? 0);
          peak = Math.max(peak, total);
        });
      }
      peaks.push(peak);
    }
  const value = [...peaks].sort((a, b) => a - b)[
    Math.ceil(peaks.length * 0.95) - 1
  ];
  return {
    status: value === result ? "checked" : "corrected",
    op,
    inputs: ids,
    unit,
    proposed: result,
    value,
    peaks,
  };
}
export function calculate(facts, proposal) {
  const invalid = (reason) => ({ status: "invalid", reason });
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal))
    return invalid("format");
  const x = proposal;
  if (Object.keys(x).length === 1 && x.unsupported === true)
    return { status: "unsupported" };
  if (Object.keys(x).sort().join() !== "inputs,op,result,unit")
    return invalid("format");
  const { op, inputs, unit, result } = x;
  const planning = Object.keys(facts).some(
    (k) => k.endsWith(".arrivals") || k.endsWith(".startMinute"),
  );
  if (op === "carryPeak" || op === "rollingPeak")
    return schedule(facts, op, inputs, unit, result);
  if (planning) return invalid("schedule operation");
  if (
    typeof op !== "string" ||
    !["sum", "difference", "min", "max"].includes(op)
  )
    return invalid("operation");
  if (
    !Array.isArray(inputs) ||
    inputs.length < 2 ||
    inputs.length > 32 ||
    new Set(inputs).size !== inputs.length ||
    (op === "difference" && inputs.length !== 2)
  )
    return invalid("arity");
  if (!inputs.every((k) => typeof k === "string" && Object.hasOwn(facts, k)))
    return invalid("input");
  if (!inputs.every((k) => facts[k].unit === unit)) return invalid("unit");
  const values = inputs.map((k) => facts[k].value);
  if (!values.every(Number.isSafeInteger) || !Number.isSafeInteger(result))
    return invalid("integer");
  let value = values[0];
  for (const n of values.slice(1)) {
    value =
      op === "difference"
        ? value - n
        : op === "min"
          ? Math.min(value, n)
          : op === "max"
            ? Math.max(value, n)
            : value + n;
    if (!Number.isSafeInteger(value)) return invalid("overflow");
  }
  return {
    status: value === result ? "checked" : "corrected",
    op,
    inputs: inputs,
    values,
    unit: unit,
    proposed: result,
    value,
  };
}
