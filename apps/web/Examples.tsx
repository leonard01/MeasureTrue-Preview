import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Database,
  FileSearch,
  MessageSquareText,
  Layers,
} from "lucide-react";
import {
  readCatalogue,
  judgment,
  type DemoCase,
} from "../../packages/contracts/demo.ts";
import pins from "../../scripts/demo-approval-pins.json";
import "./examples.css";

async function fingerprint(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
function Approval({ entry }: { entry: DemoCase }) {
  const [verified, setVerified] = useState(false);
  const { revision, referenceRevision, ...source } = entry;
  const pin: {revision?:number,owner?:boolean} | undefined = (pins as Record<string,{revision?:number,owner?:boolean}>)[referenceRevision];
  useEffect(() => {
    let valid = true;
    if (pin && crypto.subtle)
      void Promise.all([
        fingerprint(source),
        fingerprint([revision, entry.obligations]),
      ])
        .then(([a, b]) => {
          if (valid) setVerified(a === revision && b === referenceRevision);
        })
        .catch(() => {
          if (valid) setVerified(false);
        });
    return () => {
      valid = false;
    };
  }, [entry]);
  return (
    <p className="exNote">
      Synthetic example ·{" "}
      {verified && pin
        ? pin.owner ? "Reference approved by owner" : "Reference approved locally · Revision " + pin.revision
        : "Reference approval pending"}
    </p>
  );
}

function Facts({ rows }: { rows: DemoCase["evidence"] }) {
  return rows.length ? (
    <dl className="exFacts">
      {rows.map((f, i) => (
        <div key={i}>
          <dt>{f.label}</dt>
          <dd>
            {f.value} <small>{f.source}</small>
          </dd>
        </div>
      ))}
    </dl>
  ) : (
    <p className="muted">No records available.</p>
  );
}
function Inspection({ entry }: { entry: DemoCase }) {
  const verdict = judgment(entry);
  return (
    <article className="exEntry">
      <div className="exIntro">
        <div className="exKicker">{entry.source}</div>
        <h2>{entry.title}</h2>
        <p>{entry.request}</p>
      </div>
      <div className="exPair">
        <section>
          <h3>
            <MessageSquareText /> Saved result
          </h3>
          <Facts rows={entry.result} />
        </section>
        <section>
          <h3>
            <Database /> Deciding evidence
          </h3>
          <Facts rows={entry.evidence} />
        </section>
      </div>
      <section className="exReview">
        <div className="exLine">
          <h3>Expected judgment</h3>
          <strong className={"exVerdict " + verdict} role="status">
            {verdict === "Pass" ? <CheckCircle2 /> : <CircleAlert />}
            {verdict}
          </strong>
        </div>
        {verdict === "Unresolved" && (
          <p className="muted">
            A result, evidence or reference is missing. The case remains open.
          </p>
        )}
        <ul>
          {entry.obligations.map((d, i) => (
            <li key={i} className={d.expected}>
              <div>
                <b>{d.label}</b>
                <p>{d.requirement}</p>
              </div>
              <span>
                {d.expected === "PASS"
                  ? "Pass"
                  : d.expected === "FAIL"
                    ? "Fail"
                    : "Unresolved"}
              </span>
            </li>
          ))}
        </ul>
        <Approval entry={entry} />
      </section>
      <details className="exInspect">
        <summary>
          <FileSearch /> Investigate
        </summary>
        <h3>Policy</h3>
        <p>{entry.policy}</p>
        <h3>Case revision</h3>
        <code>{entry.revision}</code>
        <h3>Reference revision</h3>
        <code>{entry.referenceRevision}</code>
        <h3>Source records</h3>
        <pre tabIndex={0}>
          {JSON.stringify(entry.records, null, 2) ??
            "No source records available."}
        </pre>
      </details>
    </article>
  );
}
function Catalogue() {
  const [path, navigate] = useState(location.hash);
  useEffect(() => {
    const sync = () => navigate(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const { data, error, refetch } = useQuery({
    queryKey: ["inspection-catalogue"],
    queryFn: async () => {
      const response = await fetch("/demo-cases.json");
      if (!response.ok) throw Error("Unable to load examples");
      return readCatalogue(await response.json());
    },
  });
  if (error)
    return (
      <p className="warning" role="alert">
        The example library could not be loaded.{" "}
        <button onClick={() => refetch()}>Try again</button>
      </p>
    );
  if (!data) return <p role="status">Loading saved cases…</p>;
  const [, serviceId, caseId, ...extra] = path.split("/");
  const service = serviceId
    ? data.services.find((s) => s.id === serviceId)
    : data.services[0];
  const item = caseId
    ? service?.cases.find((c) => c.id === caseId)
    : service?.cases[0];
  if (!service || !item || extra.length)
    return (
      <p role="alert">
        This example is unavailable.{" "}
        <a href="#examples">Browse available cases</a>
      </p>
    );
  function select(id: string, key: string) {
    const next = "#examples/" + id + "/" + key;
    history.replaceState(null, "", next);
    navigate(next);
  }
  return (
    <>
      <div className="exLine exTitle">
        <div>
          <h1>Agent examples</h1>
          <p>
            {data.services.length} agents ·{" "}
            {data.services.reduce((n, s) => n + s.cases.length, 0)} saved cases
          </p>
        </div>
        <a className="exStart" href="#review/T06">
          Start T06 walkthrough <ArrowRight />
        </a>
      </div>
      <div className="exLayout">
        <aside className="panel" aria-label="Agents under test">
          <h2>
            <Layers /> Agents under test
          </h2>
          <div className="exChoices">
            {data.services.map((s) => (
              <button
                type="button"
                key={s.id}
                aria-pressed={service.id === s.id}
                onClick={() => select(s.id, s.cases[0].id)}
              >
                <small>{s.id}</small>
                <span>{s.name}</span>
                <ChevronRight />
              </button>
            ))}
          </div>
        </aside>
        <div className="panel exDetail">
          <div className="exLine exCases">
            <strong>{service.name}</strong>
            <div role="group" aria-label="Saved cases">
              {service.cases.map((c) => (
                <button
                  type="button"
                  aria-pressed={c.id === item.id}
                  key={c.id}
                  onClick={() => select(service.id, c.id)}
                >
                  {c.id}
                </button>
              ))}
            </div>
          </div>
          <Inspection entry={item} key={service.id + "/" + item.id} />
        </div>
      </div>
    </>
  );
}
export default function Examples({ brand }: { brand: React.ReactNode }) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <>
      <header>
        <div className="wrap exBar">
          {brand}
          <a href="#paired">
            <ArrowLeft /> Back to Oracle
          </a>
        </div>
      </header>
      <main className="wrap exLibrary">
        <p className="crumb">
          Inspection library <ChevronRight /> Read-only
        </p>
        <Catalogue />
      </main>
    </>
  );
}
