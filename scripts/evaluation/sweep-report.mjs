import {
  appendFileSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { report } from "./sweep.mjs";
const records = readdirSync("rounds")
  .filter((name) => /^round-[1-5]\.json$/.test(name))
  .sort()
  .flatMap(
    (name) => JSON.parse(readFileSync("rounds/" + name, "utf8")).records,
  );
const summary = report(records);
writeFileSync("rounds/report.md", summary);
appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
