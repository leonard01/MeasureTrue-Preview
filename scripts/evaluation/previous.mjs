// Only accept a checkpoint produced on main by this same workflow.
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { predecessor } from "./predecessor.mjs";
const {
  GITHUB_REPOSITORY: repo,
  GITHUB_RUN_NUMBER: number,
  GITHUB_OUTPUT: output,
  RECOVER: recover,
} = process.env;
const get = (path) =>
  JSON.parse(
    execFileSync("gh", ["api", "repos/" + repo + "/actions/" + path], {
      encoding: "utf8",
    }),
  );
const workflow = "evaluate.yml";
const { id } = get("workflows/" + workflow);
let previous = "";
if (recover === "new-campaign") {
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.GITHUB_ACTOR, "leonard01");
} else if (recover || Number(number) > 1) {
  let run;
  if (recover) {
    assert.match(recover, /^[0-9]+$/);
    run = get("runs/" + recover);
  } else {
    const { workflow_runs: runs } = get(
      "workflows/" + workflow + "/runs?branch=main&per_page=40",
    );
    run = predecessor(runs, Number(number), (n) => get("runs/" + n + "/jobs"));
  }
  assert.ok(
    run &&
      run.workflow_id === id &&
      run.head_branch === "main" &&
      run.head_repository?.full_name === repo &&
      run.repository?.full_name === repo &&
      ["schedule", "workflow_dispatch"].includes(run.event) &&
      run.run_number < Number(number) &&
      (run.conclusion === "success" ||
        (recover === "52537507640" &&
          run.conclusion === "failure" &&
          process.env.GITHUB_ACTOR === "leonard01" &&
          process.env.GITHUB_EVENT_NAME === "workflow_dispatch")),
    "Previous batch missing or interrupted. Inspect it before resuming.",
  );
  previous = String(run.id);
}
// Hold the normal schedule while the bounded overnight study owns the slots.
const night = get("runs?branch=main&per_page=40").workflow_runs.some(
  (r) =>
    r.status !== "completed" &&
    ((r.name === "Overnight profile discovery" &&
      r.event === "workflow_dispatch") ||
      (r.name === "Overnight checkpoint recovery" &&
        r.event === "workflow_run")),
);
appendFileSync(
  output,
  "previous=" +
    previous +
    "\ncheckpoint=" +
    (recover === "52537507640" || night) +
    "\n",
);
