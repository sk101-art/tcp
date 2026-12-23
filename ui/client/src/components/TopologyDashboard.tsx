import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import dagre from 'dagre';
import { flip, offset, shift, useFloating } from '@floating-ui/react';
import { Eye, EyeOff, Info, RefreshCw } from 'lucide-react';
import { AtelierButton, Badge, PageHeader, Panel, StatusLED, Well } from './atelier';

interface TopoNode {
  id: string;
  health: string;
  health_score: number;
  cpu_pct: number;
  mem_pct: number;
  p95_ms: number;
  error_rate: number;
  req_per_min: number;
  effective_d: number;
  measured_at?: string | null;
}

interface TopoEdge {
  from: string;
  to: string;
  coupling: number;
  kind: 'hard' | 'soft' | 'async';
  flow: string;
}

const HTTP_SERVICES = new Set(['api-gateway', 'auth-service', 'order-service', 'payment-service']);
const DATA_STORES = new Set(['postgres-db', 'redis', 'rabbitmq']);
const OBS_STACK = new Set(['otel-collector', 'prometheus', 'loki', 'jaeger', 'grafana']);

const NODE_W = 200;
const NODE_H = 88;

export const TopologyDashboard: React.FC = () => {
  const [nodes, setNodes] = useState<TopoNode[]>([]);
  const [edges, setEdges] = useState<TopoEdge[]>([]);
  const [blastFlows, setBlastFlows] = useState<any[]>([]);
  const [showObs, setShowObs] = useState(false);
  const [activeNode, setActiveNode] = useState<TopoNode | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const { refs, floatingStyles } = useFloating({
    open: Boolean(activeNode && anchorEl),
    elements: { reference: anchorEl },
    placement: 'right',
    middleware: [offset(12), flip(), shift({ padding: 12 })],
  });

  const loadGraph = async () => {
    try {
      const res = await fetch('/api/topology/graph');
      if (!res.ok) return;
      const d = await res.json();
      setNodes(Array.isArray(d.nodes) ? d.nodes : []);
      setEdges(Array.isArray(d.edges) ? d.edges : []);
      setBlastFlows(Array.isArray(d.blast_radius?.affected_flows) ? d.blast_radius.affected_flows : []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadGraph();
    const t = window.setInterval(() => void loadGraph(), 5000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinnedId(null);
        setActiveNode(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visibleNodes = useMemo(
    () => nodes.filter((n) => showObs || !OBS_STACK.has(n.id)),
    [nodes, showObs],
  );

  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'LR', nodesep: 36, ranksep: 90, marginx: 28, marginy: 28 });
    g.setDefaultEdgeLabel(() => ({}));

    for (const n of visibleNodes) {
      g.setNode(n.id, { width: NODE_W, height: NODE_H });
    }
    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to));
    for (const e of visibleEdges) {
      g.setEdge(e.from, e.to);
    }
    dagre.layout(g);

    const pos: Record<string, { x: number; y: number }> = {};
    let maxX = 820;
    let maxY = 380;
    for (const n of visibleNodes) {
      const p = g.node(n.id);
      if (p) {
        pos[n.id] = { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 };
        maxX = Math.max(maxX, p.x + NODE_W / 2 + 40);
        maxY = Math.max(maxY, p.y + NODE_H / 2 + 40);
      }
    }
    return { pos, visibleEdges, width: maxX, height: maxY };
  }, [visibleNodes, edges]);

  const nodeMap = useMemo(() => new Map(visibleNodes.map((n) => [n.id, n])), [visibleNodes]);

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        eyebrow="Service Graph"
        title="Topology & Infrastructure"
        description="Layered dependency DAG from config/topology_dependencies.yaml with live Prometheus & container metrics."
        actions={
          <>
            <span
              title="Health score = 100 - penalties (DOWN -100, error rate >5% -40, p95 >2x baseline -30, CPU >90% -10), clamped 0-100"
              className="inline-flex cursor-help items-center gap-1.5 rounded-full border border-[var(--silver)] bg-[var(--crystal)] px-3 py-1.5 text-xs text-[var(--muted)]"
            >
              <Info className="h-3.5 w-3.5" /> Health score formula
            </span>
            <AtelierButton size="sm" onClick={() => setShowObs((v) => !v)}>
              {showObs ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showObs ? 'Hide observability' : 'Show observability'}
            </AtelierButton>
            <AtelierButton size="sm" onClick={() => void loadGraph()}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </AtelierButton>
          </>
        }
      />

      {blastFlows.length > 0 && (
        <Panel className="border-[var(--err)]/35 bg-[var(--err-wash)]" padding="sm">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--err)]">
            <span className="font-semibold">Active Blast Radius:</span>
            {blastFlows.map((f, i) => (
              <Badge key={i} tone="err">{f.reason}</Badge>
            ))}
          </div>
        </Panel>
      )}

      <Panel padding="sm">
        <div className="atelier-well relative overflow-auto p-2" style={{ minHeight: 420 }}>
          <div className="relative" style={{ width: layout.width, height: layout.height }}>
            <svg width={layout.width} height={layout.height} className="pointer-events-none absolute inset-0">
              {layout.visibleEdges.map((e, i) => {
                const a = layout.pos[e.from];
                const b = layout.pos[e.to];
                if (!a || !b) return null;
                const x1 = a.x + NODE_W;
                const y1 = a.y + NODE_H / 2;
                const x2 = b.x;
                const y2 = b.y + NODE_H / 2;
                const mx = (x1 + x2) / 2;
                const tgt = nodeMap.get(e.to);
                const degraded = (tgt?.effective_d || 0) > 0;
                return (
                  <path
                    key={`${e.from}-${e.to}-${i}`}
                    d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={degraded ? 'var(--err)' : 'var(--silver)'}
                    strokeWidth={degraded ? 2.5 : 1.75}
                    strokeDasharray={e.kind === 'soft' ? '5 4' : e.kind === 'async' ? '2 4' : undefined}
                  />
                );
              })}
            </svg>

            {visibleNodes.map((node) => {
              const p = layout.pos[node.id];
              if (!p) return null;
              const isDown = node.health !== 'healthy';
              const isAffected = node.effective_d > 0;
              const isObs = OBS_STACK.has(node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  onMouseEnter={(ev) => {
                    if (!pinnedId) {
                      setAnchorEl(ev.currentTarget);
                      setActiveNode(node);
                    }
                  }}
                  onMouseLeave={() => {
                    if (!pinnedId) setActiveNode(null);
                  }}
                  onClick={(ev) => {
                    setAnchorEl(ev.currentTarget);
                    setPinnedId(pinnedId === node.id ? null : node.id);
                    setActiveNode(pinnedId === node.id ? null : node);
                  }}
                  style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
                  className={`atelier-panel atelier-card-lift absolute flex cursor-pointer flex-col justify-between p-3 text-left ${
                    isDown
                      ? 'ring-2 ring-[var(--err)]'
                      : isAffected
                        ? 'ring-2 ring-[var(--warn)]'
                        : ''
                  } ${isObs ? 'opacity-65' : ''}`}
                >
                  <div className="relative z-[1] flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <StatusLED tone={isDown ? 'err' : isAffected ? 'warn' : 'ok'} pulse={isDown} />
                      <span className="truncate text-xs font-semibold text-[var(--graphite)]">{node.id}</span>
                    </div>
                    <span className="atelier-mono text-[11px] text-[var(--muted)]">{node.health_score}</span>
                  </div>

                  <div className="relative z-[1] space-y-1">
                    <div className="flex justify-between text-[10px] text-[var(--muted)]">
                      <span>CPU {node.cpu_pct}%</span>
                      <span>Mem {node.mem_pct}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--frost)]">
                      <div
                        className="h-full rounded-full bg-[var(--cobalt)]"
                        style={{ width: `${Math.min(100, node.cpu_pct)}%` }}
                      />
                    </div>
                    {isDown && (
                      <div className="text-[10px] font-medium text-[var(--err)]">fault: {node.health}</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </Panel>

      {activeNode &&
        anchorEl &&
        createPortal(
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            className="atelier-panel z-[9999] w-72 p-4 text-xs shadow-[var(--shadow-3)]"
          >
            <div className="relative z-[1] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--graphite)]">{activeNode.id}</span>
                <Badge tone={activeNode.health === 'healthy' ? 'ok' : 'err'}>{activeNode.health}</Badge>
              </div>
              <Well padding="sm" className="grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-[var(--muted)]">Health score</span>
                  <div className="atelier-mono font-semibold">{activeNode.health_score}/100</div>
                </div>
                <div>
                  <span className="text-[var(--muted)]">Degradation</span>
                  <div className="atelier-mono font-semibold">{Math.round(activeNode.effective_d * 100)}%</div>
                </div>
                <div>
                  <span className="text-[var(--muted)]">CPU / Mem</span>
                  <div className="atelier-mono font-semibold">{activeNode.cpu_pct}% / {activeNode.mem_pct}%</div>
                </div>
                {HTTP_SERVICES.has(activeNode.id) && (
                  <>
                    <div>
                      <span className="text-[var(--muted)]">p95 Latency</span>
                      <div className="atelier-mono font-semibold">
                        {activeNode.p95_ms > 0 ? `${activeNode.p95_ms} ms` : '0 ms'}
                      </div>
                    </div>
                    <div>
                      <span className="text-[var(--muted)]">Error Rate</span>
                      <div className="atelier-mono font-semibold">{(activeNode.error_rate * 100).toFixed(2)}%</div>
                    </div>
                  </>
                )}
                {DATA_STORES.has(activeNode.id) && (
                  <div>
                    <span className="text-[var(--muted)]">Role</span>
                    <div className="font-medium">Data store</div>
                  </div>
                )}
              </Well>
              <div className="text-[10px] text-[var(--faint)]">
                {pinnedId === activeNode.id ? 'Pinned — click node or press Esc to close' : 'Click node to pin'}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
