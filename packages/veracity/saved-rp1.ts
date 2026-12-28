import { readFileSync } from "node:fs";
import { reviewReport, type RPStudy } from "./rp1-comparison.ts";
export function savedRP1() {
  const data = JSON.parse(
    readFileSync(new URL("./rp1-observations.json", import.meta.url), "utf8"),
  ) as RPStudy;
  return reviewReport(data);
}
