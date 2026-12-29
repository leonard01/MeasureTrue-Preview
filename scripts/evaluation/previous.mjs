// Only accept a checkpoint produced on main by this same workflow.
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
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
    run = runs
      .filter(
        (x) => x.run_number < Number(number) && x.event !== "pull_request",
      )
      .sort((a, b) => b.run_number - a.run_number)[0];
  }
  assert.ok(
    run &&
      run.workflow_id === id &&
      run.head_branch === "main" &&
      run.head_repository?.full_name === repo &&
      run.repository?.full_name === repo &&
      ["schedule", "workflow_dispatch"].includes(run.event) &&
      run.run_number < Number(number) &&
      run.conclusion === "success",
    "Previous batch missing or interrupted. Inspect it before resuming.",
  );
  previous = String(run.id);
}
appendFileSync(output, "previous=" + previous + "\n");
