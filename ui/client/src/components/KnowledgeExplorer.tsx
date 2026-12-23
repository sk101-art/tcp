import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronRight, Layers, Search, AlertCircle } from 'lucide-react';

interface RunSummary {
  run_id: string;
  scenario_id?: string | null;
  scenario_title?: string | null;
  mode?: string | null;
  outcome_class?: string | null;
  target_service?: string | null;
  mttr_seconds?: number | null;
  started_at?: string | null;
}

interface PageNode {
  page_id: string;
  layer: number;
  concept?: string;
  title: string;
  body_layman: string;
  body_dev: string;
  children?: Array<{
    id: string;
    relation: string;
    layer: number;
    title: string;
    text?: string;
    kind?: string;
    concept?: string;
    ts?: string;
    service?: string;
  }>;
  breadcrumbs?: Array<{ id: string; title: string; layer: number }>;
}

export function KnowledgeExplorer() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selectedPage, setSelectedPage] = useState<PageNode | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [searchHits, setSearchHits] = useState<any[]>([]);
  const [register, setRegister] = useState<'simple' | 'technical'>('simple');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadRuns = async () => {
    try {
      setLoading(true);
      const r = await fetch('/api/knowledge/runs?limit=30');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      setRuns(d.runs || []);
      setError(null);
      if (!selectedPage && d.runs?.length > 0) {
        await openPage(`L1:${d.runs[0].run_id}:overview`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Knowledge Engine unavailable');
    } finally {
      setLoading(false);
    }
  };

  const openPage = async (pageId: string) => {
    try {
      setLoading(true);
      const r = await fetch(`/api/knowledge/page/${encodeURIComponent(pageId)}`);
      if (!r.ok) throw new Error(`Page not found (${r.status})`);
      const d = await r.json();
      setSelectedPage(d);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load page');
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) {
      setSearchHits([]);
      return;
    }
    try {
      const r = await fetch(`/api/knowledge/search?q=${encodeURIComponent(searchQ.trim())}&depth=2&k=8`);
      if (!r.ok) throw new Error(`Search failed (${r.status})`);
      const d = await r.json();
      setSearchHits(d.results || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search error');
    }
  };

  useEffect(() => {
    loadRuns();
  }, []);

  return (
    <div className="space-y-4">
      <div className="border-b border-[var(--line-1)] pb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BookOpen className="w-6 h-6 text-[var(--cobalt)]" />
          <div>
            <h1 className="text-2xl font-bold text-[var(--ink-1)]">Knowledge Explorer</h1>
            <p className="text-xs text-[var(--ink-2)]">
              Browse L1 overview → L2 concept details → L3 raw evidence
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRegister('simple')}
            className={`px-3 py-1 rounded-lg text-xs border ${
              register === 'simple'
                ? 'bg-[var(--cobalt-bg)] border-[var(--cobalt)] text-[var(--cobalt)]'
                : 'bg-[var(--surface-1)] border-[var(--line-1)] text-[var(--ink-2)]'
            }`}
          >
            Simple
          </button>
          <button
            type="button"
            onClick={() => setRegister('technical')}
            className={`px-3 py-1 rounded-lg text-xs border ${
              register === 'technical'
                ? 'bg-[var(--cobalt-bg)] border-[var(--cobalt)] text-[var(--cobalt)]'
                : 'bg-[var(--surface-1)] border-[var(--line-1)] text-[var(--ink-2)]'
            }`}
          >
            Technical
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-[#A63D2A] text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSearch} className="flex gap-2">
        <input
          type="text"
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="Search runs, concepts, or evidence (BM25 + vector)..."
          className="flex-1 px-3 py-2 rounded-lg bg-[var(--surface-2)] border border-[var(--line-1)] text-sm text-[var(--ink-1)]"
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-[var(--cobalt-bg)] hover:bg-[var(--cobalt-bg)] text-[var(--ink-1)] text-sm flex items-center gap-1.5"
        >
          <Search className="w-4 h-4" />
          Search
        </button>
      </form>

      {searchHits.length > 0 && (
        <div className="p-3 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] space-y-2">
          <div className="text-xs font-mono text-[var(--ink-2)]">Search Hits ({searchHits.length})</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {searchHits.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => h.layer < 3 && openPage(h.id)}
                className="text-left p-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--line-1)] hover:border-[var(--cobalt)] text-xs"
              >
                <div className="flex items-center justify-between text-[var(--cobalt)] font-mono">
                  <span>L{h.layer} · {h.title}</span>
                  <span>score {h.score}</span>
                </div>
                <p className="text-[var(--ink-2)] mt-1 line-clamp-2">{h.snippet}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] p-3 max-h-[520px] overflow-y-auto space-y-1.5">
          <div className="text-xs font-mono text-[var(--ink-2)] px-1 pb-1">Stored Runs ({runs.length})</div>
          {runs.map((r) => (
            <button
              key={r.run_id}
              type="button"
              onClick={() => openPage(`L1:${r.run_id}:overview`)}
              className="w-full text-left p-2.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-1)] border border-[var(--line-1)] text-xs"
            >
              <div className="flex items-center justify-between font-mono">
                <span className="text-[var(--ink-1)] font-semibold">{r.run_id}</span>
                <span className="text-[var(--cobalt)] uppercase">{r.outcome_class || r.mode}</span>
              </div>
              <div className="text-[var(--ink-2)] mt-0.5">
                {r.scenario_id || 'none'} · {r.target_service || 'unknown'} ·{' '}
                {r.mttr_seconds != null ? `${r.mttr_seconds}s` : 'no MTTR'}
              </div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-2 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] p-4 space-y-3">
          {selectedPage ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-[var(--ink-2)]">
                <Layers className="w-3.5 h-3.5 text-[var(--cobalt)]" />
                {selectedPage.breadcrumbs?.map((b) => (
                  <React.Fragment key={b.id}>
                    <button
                      type="button"
                      onClick={() => openPage(b.id)}
                      className="text-[var(--cobalt)] hover:underline"
                    >
                      L{b.layer}: {b.title}
                    </button>
                    <ChevronRight className="w-3 h-3" />
                  </React.Fragment>
                ))}
                <span className="text-[var(--ink-1)]">L{selectedPage.layer}: {selectedPage.title}</span>
              </div>

              <div className="p-3 rounded-lg bg-[var(--surface-2)] border border-[var(--line-1)] text-sm text-[var(--ink-1)] whitespace-pre-wrap">
                {register === 'simple' ? selectedPage.body_layman : selectedPage.body_dev}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-mono text-[var(--ink-2)]">
                  Linked Children ({selectedPage.children?.length || 0})
                </div>
                <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
                  {selectedPage.children?.map((ch) => (
                    <div
                      key={`${ch.relation}-${ch.id}`}
                      className="p-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--line-1)] text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[var(--cobalt)]">
                          L{ch.layer} · {ch.relation} · {ch.kind || ch.concept || 'node'}
                        </span>
                        {ch.layer < 3 && (
                          <button
                            type="button"
                            onClick={() => openPage(ch.id)}
                            className="px-2 py-0.5 rounded bg-[var(--cobalt-bg)] text-[var(--cobalt)] hover:bg-[var(--cobalt-bg)]"
                          >
                            Open L{ch.layer} →
                          </button>
                        )}
                      </div>
                      <p className="text-[var(--ink-2)] mt-1">{ch.text || ch.title}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="text-sm text-zinc-500">{loading ? 'Loading...' : 'Select a run to inspect L1 → L2 → L3 pages.'}</div>
          )}
        </div>
      </div>
    </div>
  );
}
