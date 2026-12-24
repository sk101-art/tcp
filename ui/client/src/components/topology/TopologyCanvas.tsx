import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import ELK from 'elkjs/lib/elk.bundled.js';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  useReactFlow,
  ReactFlowProvider,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useFloating, offset, flip, shift, autoUpdate } from '@floating-ui/react';
import { RefreshCw, Layers } from 'lucide-react';
import { PageHeader, Panel, Badge, StatusLED } from '../atelier';

const elk = new ELK();

interface TopoNodeData extends Record<string, unknown> {
  id: string;
  name: string;
  lane: number;
  status: string;
  health_score: number;
  cpu_pct?: number | null;
  mem_pct?: number | null;
  p95_ms?: number | null;
  error_rate?: number | null;
  fault?: string | null;
  kind?: string;
  onHover?: (el: HTMLElement | null, data: TopoNodeData | null) => void;
  onSelect?: (el: HTMLElement, data: TopoNodeData) => void;
}

const LANE_LABELS = ['Entry', 'Services', 'Data', 'Infrastructure'];

function laneIndex(name: string): number {
  const n = name.toLowerCase();
  if (n === 'api-gateway') return 0;
  if (['auth-service', 'order-service', 'payment-service'].includes(n)) return 1;
  if (['postgres-db', 'redis', 'rabbitmq'].includes(n)) return 2;
  return 3;
}

const ServiceNode: React.FC<NodeProps<Node<TopoNodeData>>> = ({ data }) => {
  const isHealthy = String(data.status || '').toLowerCase() === 'healthy';
  const hasFault = Boolean(data.fault && data.fault !== 'unknown');
  const tone = hasFault ? 'err' : isHealthy ? 'ok' : 'warn';

  return (
    <div
      onMouseEnter={(e) => data.onHover?.(e.currentTarget, data)}
      onMouseLeave={() => data.onHover?.(null, null)}
      onClick={(e) => data.onSelect?.(e.currentTarget, data)}
      className={`w-[240px] h-[96px] rounded-xl bg-[#FFFFFF] border px-3.5 py-2.5 flex flex-col justify-between cursor-pointer transition-shadow ${
        hasFault
          ? 'border-[#A63D2A] ring-2 ring-[#A63D2A]/20'
          : 'border-[#D5DCE5] hover:shadow-md'
      }`}
      style={{ boxShadow: 'var(--shadow-2)' }}
    >
      <Handle type="target" position={Position.Left} className="!w-2 !h-2 !bg-[#8A93A1] !border-white" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <StatusLED tone={tone} />
          <span className="text-[15px] font-semibold text-[#18212F] truncate">{data.name}</span>
        </div>
        <span className="font-mono text-[12px] font-medium text-[#3E4A5C] shrink-0">
          {Math.round(Number(data.health_score ?? 100))}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 text-[12px] text-[#3E4A5C]">
        <div className="flex items-center gap-2">
          <span>CPU {data.cpu_pct != null ? `${Math.round(data.cpu_pct)}%` : '—'}</span>
          <span>Mem {data.mem_pct != null ? `${Math.round(data.mem_pct)}%` : '—'}</span>
        </div>
        {hasFault && (
          <Badge tone="err" className="text-[10px]">
            {data.fault}
          </Badge>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="!w-2 !h-2 !bg-[#8A93A1] !border-white" />
    </div>
  );
};

const nodeTypes = { service: ServiceNode };

const TopologyInner: React.FC = () => {
  const [nodes, setNodes] = useState<Node<TopoNodeData>[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [showInfra, setShowInfra] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<{ el: HTMLElement; data: TopoNodeData; pinned: boolean } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { fitView } = useReactFlow();

  const { refs, floatingStyles } = useFloating({
    open: Boolean(hoverInfo),
    placement: 'right-start',
    middleware: [offset(12), flip(), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
  });

  useEffect(() => {
    if (hoverInfo?.el) refs.setReference(hoverInfo.el);
  }, [hoverInfo, refs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHoverInfo(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/topology/graph');
      const data = await res.json();
      const rawNodes: any[] = Array.isArray(data.nodes) ? data.nodes : [];
      const rawEdges: any[] = Array.isArray(data.edges) ? data.edges : [];

      const visibleNodes = rawNodes.filter((n) => {
        const id = String(n.id || n.name || '');
        if (id.startsWith('shadow-')) return false;
        const lane = laneIndex(id);
        return showInfra ? true : lane < 3;
      });
      const visibleIds = new Set(visibleNodes.map((n) => String(n.id || n.name)));
      const visibleEdges = rawEdges.filter((e) => {
        const src = String(e.source || e.from || '');
        const tgt = String(e.target || e.to || '');
        return visibleIds.has(src) && visibleIds.has(tgt);
      });

      const elkGraph = {
        id: 'root',
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': 'RIGHT',
          'elk.layered.spacing.nodeNodeBetweenLayers': '120',
          'elk.spacing.nodeNode': '48',
          'elk.partitioning.activate': 'true',
          'elk.edgeRouting': 'ORTHOGONAL',
        },
        children: visibleNodes.map((n) => {
          const id = String(n.id || n.name);
          return {
            id,
            width: 240,
            height: 96,
            layoutOptions: { 'elk.partitioning.partition': String(laneIndex(id)) },
          };
        }),
        edges: visibleEdges.map((e, i) => {
          const src = String(e.source || e.from || '');
          const tgt = String(e.target || e.to || '');
          return {
            id: e.id || `e-${src}-${tgt}-${i}`,
            sources: [src],
            targets: [tgt],
          };
        }),
      };

      const layout = await elk.layout(elkGraph);
      const posMap = new Map<string, { x: number; y: number }>();
      for (const c of layout.children || []) {
        posMap.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
      }

      const rfNodes: Node<TopoNodeData>[] = visibleNodes.map((n) => {
        const id = String(n.id || n.name);
        const faultVal = n.fault && n.fault !== 'unknown' ? String(n.fault) : null;
        return {
          id,
          type: 'service',
          position: posMap.get(id) || { x: 0, y: 0 },
          data: {
            id,
            name: n.name || id,
            lane: laneIndex(id),
            status: n.status || 'healthy',
            health_score: Number(n.health_score ?? 100),
            cpu_pct: n.cpu_pct ?? null,
            mem_pct: n.mem_pct ?? null,
            p95_ms: n.p95_ms ?? null,
            error_rate: n.error_rate ?? null,
            fault: faultVal,
            onHover: (el: HTMLElement | null, d: TopoNodeData | null) => {
              setHoverInfo((prev) => {
                if (prev?.pinned) return prev;
                if (!el || !d) return null;
                return { el, data: d, pinned: false };
              });
            },
            onSelect: (el: HTMLElement, d: TopoNodeData) => setHoverInfo({ el, data: d, pinned: true }),
          },
        };
      });

      const rfEdges: Edge[] = visibleEdges.map((e, i) => {
        const src = String(e.source || e.from || '');
        const tgt = String(e.target || e.to || '');
        const degraded = Boolean(e.degraded);
        const kind = String(e.kind || e.type || 'sync');
        return {
          id: e.id || `e-${src}-${tgt}-${i}`,
          source: src,
          target: tgt,
          type: 'smoothstep',
          animated: degraded,
          markerEnd: { type: MarkerType.ArrowClosed, color: degraded ? '#B4442F' : '#8A93A1' },
          style: {
            stroke: degraded ? '#B4442F' : '#8A93A1',
            strokeWidth: degraded ? 2 : 1.5,
            strokeDasharray: kind === 'soft' || kind === 'cache' ? '6 4' : kind === 'async' ? '2 4' : undefined,
          },
        };
      });

      setNodes(rfNodes);
      setEdges(rfEdges);
      requestAnimationFrame(() => fitView({ padding: 0.15 }));
    } catch {
      // keep existing
    } finally {
      setLoading(false);
    }
  }, [showInfra, fitView]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(() => {
      requestAnimationFrame(() => fitView({ padding: 0.15 }));
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [fitView]);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="SERVICE GRAPH"
        title="Topology & Infrastructure"
        description="Layered dependency DAG from config/topology_dependencies.yaml with live container metrics."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowInfra((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D5DCE5] bg-[#FFFFFF] text-[#18212F] text-xs font-medium hover:bg-[#F2F5FA]"
            >
              <Layers className="w-3.5 h-3.5" />
              {showInfra ? 'Hide infrastructure' : 'Show infrastructure'}
            </button>
            <button
              type="button"
              onClick={() => void loadGraph()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D5DCE5] bg-[#FFFFFF] text-[#18212F] text-xs font-medium hover:bg-[#F2F5FA]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      <Panel className="p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 border-b border-[#D5DCE5] bg-[#EEF1F5] text-[12px] font-semibold uppercase tracking-[0.08em] text-[#5B6472]">
          {LANE_LABELS.slice(0, showInfra ? 4 : 3).map((lbl) => (
            <span key={lbl}>{lbl}</span>
          ))}
        </div>
        <div ref={containerRef} className="w-full h-[560px] overflow-hidden bg-[#F5F6F8] relative">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            proOptions={{ hideAttribution: true }}
            nodesDraggable={false}
            nodesConnectable={false}
            fitView
            fitViewOptions={{ padding: 0.15 }}
          >
            <Background color="#D5DCE5" gap={20} />
            <Controls showInteractive={false} />
          </ReactFlow>

          <div className="absolute bottom-3 left-3 z-10 flex items-center gap-4 rounded-lg border border-[#D5DCE5] bg-[#FFFFFF]/95 px-3 py-1.5 text-[12px] text-[#3E4A5C] shadow-sm">
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 bg-[#8A93A1] inline-block" /> Sync</span>
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 border-b-2 border-dashed border-[#8A93A1] inline-block" /> Cache</span>
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 border-b-2 border-dotted border-[#8A93A1] inline-block" /> Async</span>
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 bg-[#B4442F] inline-block" /> Degraded</span>
          </div>
        </div>
      </Panel>

      <Panel className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#5B6472]">
            <span className="w-5 h-0.5 bg-[#8A93A1] inline-block" />
            Synchronous Call Path
          </div>
          <p className="text-sm text-[#3E4A5C]">
            Hard runtime dependencies (<span className="font-mono text-xs text-[#18212F]">coupling 1.0</span>). Degradation propagates directly upstream to callers and checkout flows.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#5B6472]">
            <span className="w-5 h-0.5 border-b-2 border-dashed border-[#8A93A1] inline-block" />
            Cache &amp; Soft State
          </div>
          <p className="text-sm text-[#3E4A5C]">
            Redis session and order caches (<span className="font-mono text-xs text-[#18212F]">coupling 0.3</span>). Outages increase database load and tail latency without hard downtime.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#5B6472]">
            <span className="w-5 h-0.5 border-b-2 border-dotted border-[#8A93A1] inline-block" />
            Asynchronous Messaging
          </div>
          <p className="text-sm text-[#3E4A5C]">
            RabbitMQ event queues (<span className="font-mono text-xs text-[#18212F]">coupling 0.4</span>). Backlogs delay order confirmation and downstream settlement.
          </p>
        </div>
      </Panel>

      {hoverInfo &&
        createPortal(
          <div
            ref={refs.setFloating}
            style={{ ...floatingStyles, zIndex: 50 }}
            className="w-64 rounded-xl border border-[#D5DCE5] bg-[#FFFFFF] p-3.5 text-sm text-[#18212F] shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-[#D5DCE5] pb-2 mb-2">
              <span className="font-semibold">{hoverInfo.data.name}</span>
              <span className="font-mono text-xs text-[#3E4A5C]">Health {Math.round(hoverInfo.data.health_score)}</span>
            </div>
            <div className="space-y-1 text-xs text-[#3E4A5C]">
              <div className="flex justify-between"><span>Status</span><span className="font-medium text-[#18212F]">{hoverInfo.data.status}</span></div>
              <div className="flex justify-between"><span>CPU</span><span>{hoverInfo.data.cpu_pct != null ? `${Math.round(hoverInfo.data.cpu_pct)}%` : 'No data'}</span></div>
              <div className="flex justify-between"><span>Memory</span><span>{hoverInfo.data.mem_pct != null ? `${Math.round(hoverInfo.data.mem_pct)}%` : 'No data'}</span></div>
              <div className="flex justify-between"><span>p95 latency</span><span>{hoverInfo.data.p95_ms != null ? `${Math.round(hoverInfo.data.p95_ms)}ms` : 'No data'}</span></div>
            </div>
            {hoverInfo.pinned && (
              <button
                type="button"
                onClick={() => setHoverInfo(null)}
                className="mt-2 w-full rounded border border-[#D5DCE5] py-1 text-xs text-[#5B6472] hover:bg-[#F2F5FA]"
              >
                Close (Esc)
              </button>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
};

export const TopologyCanvas: React.FC = () => (
  <ReactFlowProvider>
    <TopologyInner />
  </ReactFlowProvider>
);
