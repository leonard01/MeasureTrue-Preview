// The environment supplies a pinned client lockfile and version, never executable source.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { networks } from "./network.mjs";
import { liveNetwork } from "./plan.mjs";

const spec = Buffer.from(process.env.MT_DRIVER ?? "", "base64");
delete process.env.MT_DRIVER;
if (
  createHash("sha256").update(spec).digest("hex") !==
  "9d8315dc654a3b9e0a845954f4e264f091351f57f5637a27e88b532314e0bd6f"
)
  throw Error("Unexpected driver settings");
const { lock, endpoint, revision } = JSON.parse(spec);
if (
  new URL(endpoint).protocol !== "https:" ||
  networks("live", revision).version !== liveNetwork
)
  throw Error("Unexpected service version");
const dir = import.meta.dirname;
writeFileSync(
  dir + "/package.json",
  JSON.stringify({ ...lock.packages[""], type: "module", private: true }),
);
writeFileSync(dir + "/package-lock.json", JSON.stringify(lock));
try {
  execFileSync(
    "npm",
    ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--workspaces=false"],
    { cwd: dir, stdio: "ignore" },
  );
} catch {
  throw Error("Could not provision locked client dependencies");
}
writeFileSync(
  dir + "/node_modules/.settings.json",
  JSON.stringify({ endpoint, revision }),
  { mode: 0o600 },
);
