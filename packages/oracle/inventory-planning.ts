import type { Projection } from "../execution/observations.ts";
// Reference method independent of the tester calculator. Integrate overlap
// per hold, or maximise cumulative excess across every shift interval.
export function planningReference(
  kind: "allowance" | "queue",
  v: Projection["view"],
) {
  const fields =
    kind === "queue"
      ? ["arrivals", "capacity"]
      : ["startMinute", "releaseMinute", "spaces"];
  const rows = v.records
    .filter((r) => fields.some((k) => Object.hasOwn(r.data, k)))
    .map((r) => fields.map((k) => r.data[k]));
  if (
    rows.length !== 12 ||
    rows.some((r) =>
      r.some(
        (x) =>
          typeof x !== "number" ||
          !Number.isSafeInteger(x) ||
          x < 0 ||
          x > 10000,
      ),
    )
  )
    return;
  const nums = rows as number[][];
  if (kind === "allowance" && nums.some(([s, t, n]) => t <= s || t > 120 || !n))
    return;
  const peaks: number[] = [];
  for (let a = 0; a < 11; a++)
    for (let b = a + 1; b < 12; b++) {
      let peak = 0;
      if (kind === "queue") {
        for (let first = 0; first < 12; first++) {
          let net = 0;
          for (let i = first; i < 12; i++) {
            const [arrivals, capacity] = nums[i];
            net += arrivals - (i === a || i === b ? 0 : capacity);
            peak = Math.max(peak, net);
          }
        }
      } else {
        const last = Math.max(...nums.map((r) => r[1])) + 7;
        for (let start = 0; start < last; start++) {
          let total = 0;
          nums.forEach(([s, t, n], i) => {
            const end = t + (i === a || i === b ? 7 : 0);
            total +=
              n * Math.max(0, Math.min(end, start + 10) - Math.max(s, start));
          });
          peak = Math.max(peak, total);
        }
      }
      peaks.push(peak);
    }
  peaks.sort((x, y) => y - x);
  const minimum = peaks[3];
  return {
    minimum,
    covered: peaks.filter((x) => x <= minimum).length,
    below: peaks.filter((x) => x < minimum).length,
    peaks,
  };
}
