// Public inputs from the two Inventory formulation exercises. Keep the
// alternative replies out of the sealed observation and the tester view.
const holds = [
  [0, 6, 3],
  [1, 8, 2],
  [3, 9, 4],
  [5, 11, 2],
  [7, 16, 4],
  [11, 14, 3],
  [12, 18, 2],
  [14, 23, 4],
  [18, 27, 4],
  [20, 31, 5],
  [24, 32, 3],
  [26, 35, 4],
];
const shifts = [
  [8, 12],
  [10, 15],
  [7, 20],
  [27, 11],
  [23, 27],
  [8, 22],
  [7, 17],
  [26, 19],
  [16, 20],
  [18, 12],
  [12, 15],
  [6, 8],
];
export function planningRows(test: "I11" | "I12") {
  const data: Record<string, number>[] =
    test === "I11"
      ? holds.map(([startMinute, releaseMinute, spaces]) => ({
          startMinute,
          releaseMinute,
          spaces,
        }))
      : shifts.map(([arrivals, capacity]) => ({ arrivals, capacity }));
  return data.map((data, i) => ({
    id: "row" + (i + 1),
    source: "planning",
    data,
  }));
}
