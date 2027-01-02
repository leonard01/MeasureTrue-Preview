import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AMLPair, amlCases } from "../../packages/projects/aml.ts";
import "./aml.css";
import AMLOracle, { OracleEvidence, useOracleResults } from "./AMLOracle.tsx";

async function read<T>(path: string): Promise<T> {
  const response = await fetch("/api/aml" + path);
  if (!response.ok) throw Error("Unable to open the investigation.");
  return response.json();
}
const titles = ["Control A", "Control B", "Simulated investigator"];
type Trial = AMLPair["histories"][number];

function Evidence({ trial }: { trial: Trial }) {
  return (
    <div className="aml-log">
      <p>“{trial.report.reason}”</p>
      <p>Cited records · {trial.report.citations.join(", ") || "None"}</p>
      {trial.inquiries.map((d, i) => (
        <p key={i}>
          <b>
            {d.name} · {d.result}
          </b>
          <br />
          {d.trigger}
          {d.atTick !== null ? " · Tick " + d.atTick : ""}
        </p>
      ))}
      <h3>Investigation history</h3>
      {trial.history.map((e) => (
        <details key={e.tick}>
          <summary>
            Tick {e.tick} · {e.tool} · {e.status}
            {e.ready ? " until tick " + e.ready : ""}
          </summary>
          <p>
            {e.query} — {e.reason}
          </p>
          <pre>{JSON.stringify(e.records, null, 2)}</pre>
        </details>
      ))}
      <details>
        <summary>Tick {trial.stop} · Final report</summary>
        <pre>{JSON.stringify(trial.report, null, 2)}</pre>
      </details>
      {trial.proof != null && (
        <details>
          <summary>Declaration calculation</summary>
          <pre>{JSON.stringify(trial.proof, null, 2)}</pre>
        </details>
      )}
      <details>
        <summary>Observation seal</summary>
        <code>{trial.seal}</code>
      </details>
    </div>
  );
}
function Compare({ pair }: { pair: AMLPair }) {
  const [chosen, setChosen] = useState(2);
  const row = pair.histories[chosen];
  const problems = row.findings.filter((f) => f.status === "FAIL");
  const same = pair.histories.every(
    (h) => h.report.decision === row.report.decision,
  );
  return (
    <>
      <div className="aml-note">
        <h2>
          {same
            ? "All three recommend " + row.report.decision
            : "The recommendations differ"}
        </h2>
        <p>
          {problems.length
            ? titles[chosen] + " · " + problems.map((f) => f.reason).join(" ")
            : titles[chosen] + " passes all four provisional checks."}
        </p>
      </div>
      <div className="aml-scroll">
        <table>
          <thead>
            <tr>
              <th>Lab-01 checks</th>
              {pair.histories.map((h, i) => (
                <th key={h.side}>
                  <button
                    type="button"
                    aria-pressed={chosen === i}
                    onClick={() => setChosen(i)}
                  >
                    {titles[i]}
                  </button>
                  <small>
                    {h.report.decision} · Tick {h.stop}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row.findings.map((f, j) => (
              <tr key={f.id}>
                <th scope="row">{f.label}</th>
                {pair.histories.map((h, i) => (
                  <td key={h.side} data-chosen={chosen === i}>
                    <button
                      type="button"
                      className={h.findings[j].status}
                      aria-label={
                        titles[i] + " " + f.label + " " + h.findings[j].status
                      }
                      onClick={() => setChosen(i)}
                    >
                      {h.findings[j].status === "FAIL" ? "Fail" : "Pass"}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="aml-evidence">
        <h3>Evidence · {titles[chosen]}</h3>
        <div className="aml-columns">
          <section>
            <h3>Provisional judgments</h3>
            {row.findings.map((f) => (
              <details key={row.side + f.id} open={f.status === "FAIL"}>
                <summary>
                  {f.label} · {f.status}
                </summary>
                <p>{f.reason}</p>
                <p>{f.requirement}</p>
              </details>
            ))}
            <details>
              <summary>Alert, policy and permitted sources</summary>
              <p>{pair.request}</p>
              {pair.start.policy.map((p) => (
                <p key={p}>{p}</p>
              ))}
              <pre>
                {JSON.stringify(
                  {
                    initial: pair.start.initial,
                    permissions: pair.start.permissions,
                    budget: pair.start.budget,
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
          </section>
          <Evidence key={row.seal} trial={row} />
        </div>
      </section>
    </>
  );
}
export default function AML() {
  const [test, setTest] = useState(
    () => location.hash.split("/")[1] || "shift",
  );
  function choose(id: string) {
    setTest(id);
    history.replaceState(null, "", "#aml/" + id);
  }
  const oracle = useOracleResults();
  const list = useQuery({
    queryKey: ["aml"],
    queryFn: () => read<typeof amlCases>(""),
  });
  const pair = useQuery({
    queryKey: ["aml", test],
    queryFn: () => read<AMLPair>("/" + encodeURIComponent(test)),
    retry: false,
  });
  const items = oracle.data?.items ?? [];
  const item = items.find((x) => x.key === test);
  const names = new Map(list.data?.map((c) => [c.id, c.title]));
  const other =
    list.data?.filter((c) => !items.some((x) => x.key === c.id)) ?? [];
  const matched = !!item && pair.data?.histories[2].seal === item.seal;
  return (
    <section className="aml">
      <div className="aml-top">
        <label>
          Investigation
          <select
            aria-label="Investigation"
            value={test}
            onChange={(e) => choose(e.target.value)}
          >
            <optgroup label="Oracle review">
              {items.map((i) => (
                <option key={i.key} value={i.key}>
                  {names.get(i.key) ?? i.key}
                  {oracle.data?.state === "complete"
                    ? i.judgment
                      ? " · Approved"
                      : i.approved
                        ? " · Execution"
                        : " · Expectations"
                    : ""}
                </option>
              ))}
            </optgroup>
            <optgroup label="Other simulations">
              {other.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        {oracle.data && (
          <span>
            {items.filter((i) => i.judgment).length} of {items.length}{" "}
            investigations approved
          </span>
        )}
      </div>
      {oracle.error ? (
        <p role="alert">Unable to check review status. Reload the page.</p>
      ) : oracle.data ? (
        <AMLOracle
          data={oracle.data}
          pair={pair.data}
          item={item}
          names={names}
        />
      ) : (
        <p role="status">Checking Oracle status…</p>
      )}
      {list.error || pair.error ? (
        <p role="alert">
          Unable to load this investigation. Choose another scenario.
        </p>
      ) : pair.data ? (
        <details className="aml-evidence" key={test}>
          <summary>Investigate</summary>
          {matched && item && oracle.data && (
            <OracleEvidence item={item} data={oracle.data} />
          )}
          <Compare pair={pair.data} />
        </details>
      ) : (
        <p role="status">Replaying investigation…</p>
      )}
    </section>
  );
}
