import { useMemo, useSyncExternalStore } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  MarkerType,
  Background,
  Controls,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Network } from "../../packages/contracts/matrix.ts";

function Box({ data }: NodeProps<Node<{ label: string; kind: string }>>) {
  return (
    <div className={"flowBox " + data.kind}>
      {Object.values(Position).map((p) => (
        <span key={p}>
          <Handle type="target" position={p} id={"in" + p} />
          <Handle type="source" position={p} id={"out" + p} />
        </span>
      ))}
      {data.label}
    </div>
  );
}
const types = { role: Box };
const narrow = window.matchMedia("(max-width:650px)");
const subscribe = (fn: () => void) => {
  narrow.addEventListener("change", fn);
  return () => narrow.removeEventListener("change", fn);
};
function layout(g: Network, mobile: boolean) {
  const branch = g.testing.includes("second");
  const bound = g.tp === "TP1b";
  const last = !bound && g.testing.length === 1 ? 226 : 326;
  const positions: Record<string, number[]> = {
    source: [0, 0],
    request: [232, 0],
    aut: [464, 0],
    reply: [696, 0],
    facts: [110, 112],
    bind: [348, 217],
    first: [branch ? 124 : bound ? 696 : 348, 112],
    second: [572, 112],
    internal: [348, 217],
    resolve: [348, 217],
    audit: [106, last],
    coverage: [106, last],
    score: [348, last],
    oracle: [590, last],
  };
  if (mobile) {
    const bottom = !bound && g.testing.length === 1 ? 360 : 450;
    Object.assign(positions, {
      source: [0, 0],
      request: [225, 0],
      aut: [225, 86],
      reply: [225, 172],
      facts: [0, 172],
      bind: [0, 355],
      first: [bound ? 225 : 0, 265],
      second: [225, 265],
      internal: [0, 355],
      resolve: [0, 355],
      audit: [0, bottom],
      coverage: [0, bottom],
      score: [0, bottom + 95],
      oracle: [225, bottom + 95],
    });
  }
  if (g.tp === "TP3b") {
    Object.assign(
      positions,
      mobile
        ? {
            facts: [0, 172],
            first: [0, 265],
            bind: [225, 355],
            resolve: [0, 450],
          }
        : {
            facts: [348, 112],
            first: [0, 112],
            second: [696, 112],
            bind: [580, 217],
            resolve: [256, 260],
          },
    );
    for (const id of ["audit", "coverage", "score", "oracle"])
      positions[id][1] += 100;
  }
  if (g.review === "blind") {
    const row = positions.audit[1];
    positions.blind = mobile ? [225, row] : [920, row];
    if (g.wording) positions.recheck = mobile ? [0, row + 95] : [65, row + 106];
    positions.adjudicate = mobile ? [0, row] : [348, row];
    positions.score = mobile ? [0, row + 95] : [348, row + 106];
    positions.oracle = mobile ? [225, row + 95] : [590, row + 106];
  }
  if (g.wording && mobile) {
    positions.score[1] += 95;
    positions.oracle[1] += 95;
  }
  const nodes = g.nodes.map((n) => ({
    id: n.id,
    type: "role",
    data: { label: n.label, kind: n.kind },
    position: { x: positions[n.id][0], y: positions[n.id][1] },
  }));
  const edges = g.edges.map(({ from, to, label }) => {
    const [x, y] = positions[from],
      [x2, y2] = positions[to];
    const vertical = y !== y2;
    const [a, b] =
      !mobile && to === "blind" && from === "source"
        ? ["top", "top"]
        : !mobile && to === "blind" && from === "reply"
          ? ["right", "top"]
          : mobile && from === "source" && to === "second"
            ? ["bottom", "left"]
            : vertical
              ? ["bottom", "top"]
              : x < x2
                ? ["right", "left"]
                : ["left", "right"];
    return {
      id: from + "-" + to,
      ...(!mobile && from === "source" && to === "blind"
        ? { type: "smoothstep" }
        : {}),
      ...(bound && from === "reply" && to === "bind"
        ? { type: "straight" }
        : {}),
      source: from,
      target: to,
      sourceHandle: "out" + a,
      targetHandle: "in" + b,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: "#53728b",
        width: 18,
        height: 18,
      },
      style: { stroke: "#53728b", strokeWidth: 1.5 },
      label:
        vertical && !branch && from !== "internal" && !mobile
          ? label
          : undefined,
      labelStyle: { fill: "#385266", fontSize: 13 },
      labelBgStyle: { fill: "#f7fafc" },
    };
  });
  return { nodes, edges };
}
export function NetworkView({ graph: g }: { graph: Network }) {
  const mobile = useSyncExternalStore(subscribe, () => narrow.matches);
  const flow = useMemo(() => layout(g, mobile), [g, mobile]);
  return (
    <div className="netDiagram">
      <div className="netLine">
        <b>{g.id} · Testing network</b>
        <small>Version {g.version.slice(0, 10)}</small>
      </div>
      <div
        className="netCanvas"
        style={{
          height:
            g.review === "blind" || g.tp === "TP3b"
              ? mobile
                ? 555
                : 530
              : mobile
                ? !g.protocol && g.testing.length === 1
                  ? 400
                  : 476
                : !g.protocol && g.testing.length === 1
                  ? 304
                  : 404,
        }}
        aria-label={"Testing network for " + g.id}
      >
        <ReactFlow
          key={g.version + mobile}
          nodeTypes={types}
          defaultNodes={flow.nodes}
          defaultEdges={flow.edges}
          nodesConnectable={false}
          deleteKeyCode={null}
          fitView
          fitViewOptions={{ padding: 0.08, maxZoom: 1.05 }}
          minZoom={0.15}
          maxZoom={2}
          zoomOnScroll={false}
          preventScrolling={false}
        >
          <Background color="#d7e3ec" gap={18} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <p>
        {g.protocol && (
          <>
            Freeze source facts before reading the reply. Extract claims from
            the message or room name alone. Compare fields independently against
            the frozen facts. {g.protocol} ·{" "}
          </>
        )}
        {g.review === "blind" &&
          `${g.rp} grades all duties from primary evidence before seeing any tester verdict. Only disputes go to adjudication. `}
        {g.rp === "RP3c" &&
          (g.wording
            ? "A shared reading checks the original wording. A rejection needs a specific contradiction or an answer that fits both orders. Missing rules go to the Oracle. "
            : "Check supported decisions against the source. Refer missing rules to the Oracle. ")}
        {g.rp === "RP3b" &&
          (g.wording
            ? "One independent check can read the original wording alone. Missing rules go to the Oracle. "
            : "Check disputed calculations against the records. Unresolved evidence goes to the Oracle. ")}
        {g.tp === "TP3b" &&
          "The direct tester works separately from extraction. Both paths share masked source evidence and the same runtime. "}
        {g.tp.startsWith("TP3")
          ? "The two branches work independently. Only disagreements need a third assessment. "
          : ""}
        The approved reference enters at comparison. The AUT path shows where
        the scenario originates. Runs use frozen replies.
      </p>
      <details>
        <summary>Read network connections</summary>
        <ul>
          {g.edges.map((e) => (
            <li key={e.from + e.to}>
              {g.nodes.find((n) => n.id === e.from)?.label} →{" "}
              {g.nodes.find((n) => n.id === e.to)?.label} · {e.label}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
