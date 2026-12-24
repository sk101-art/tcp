import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, ShieldAlert, XCircle, Zap } from 'lucide-react';
import { toast } from 'sonner';

interface SkillItem {
  skill_id: string;
  status: 'candidate' | 'approved' | 'rejected' | 'demoted' | 'retired';
  title: string;
  problem_text: string;
  source_run_id?: string;
  uses: number;
  successes: number;
  failures: number;
  mean_mttr_s?: number | null;
  impact_score?: number | null;
  procedure?: Array<{ action: string; target: string }>;
}

export function SkillsPage() {
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [approachStats, setApproachStats] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSkills = async () => {
    try {
      setLoading(true);
      const r = await fetch('/api/skills');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      setSkills(d.skills || []);
      setApproachStats(d.approach_stats || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skills service unavailable');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSkills();
  }, []);

  const actOnSkill = async (skillId: string, action: 'approve' | 'reject' | 'retire') => {
    try {
      const r = await fetch(`/api/skills/${encodeURIComponent(skillId)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      toast.success(`Skill ${skillId} ${action}d`);
      await loadSkills();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${action} skill`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[var(--line-1)] pb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Zap className="w-6 h-6 text-[var(--cobalt)]" />
          <div>
            <h1 className="text-2xl font-bold text-[var(--ink-1)]">Skill Memory &amp; RL</h1>
            <p className="text-xs text-[var(--ink-2)]">
              Learned fixes require explicit approval and still pass policy + approval + recovery verification
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadSkills}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg bg-[var(--surface-1)] hover:bg-zinc-700 border border-[var(--line-1)] text-xs text-[var(--ink-1)] flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-[var(--err)] text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {skills.length === 0 ? (
        <div className="p-6 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] text-sm text-[var(--ink-2)]">
          No learned skills yet. Complete a verified live recovery run (e.g., S1) to extract a candidate skill.
        </div>
      ) : (
        <div className="space-y-3">
          {skills.map((sk) => (
            <div key={sk.skill_id} className="p-4 rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--ink-1)]">{sk.title}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono border border-[var(--cobalt)] bg-[var(--cobalt-bg)] text-[var(--cobalt)] uppercase">
                      {sk.status}
                    </span>
                    {sk.status === 'demoted' && (
                      <span className="text-xs text-[var(--warn)] flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Needs re-approval
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--ink-2)] mt-0.5">{sk.problem_text}</p>
                </div>

                <div className="flex items-center gap-2">
                  {(sk.status === 'candidate' || sk.status === 'demoted') && (
                    <>
                      <button
                        type="button"
                        onClick={() => actOnSkill(sk.skill_id, 'approve')}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[var(--ink-1)] text-xs flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => actOnSkill(sk.skill_id, 'reject')}
                        className="px-3 py-1 rounded-lg bg-[var(--surface-1)] hover:bg-red-900/60 border border-[var(--line-1)] text-[var(--ink-1)] text-xs flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </>
                  )}
                  {sk.status === 'approved' && (
                    <button
                      type="button"
                      onClick={() => actOnSkill(sk.skill_id, 'retire')}
                      className="px-3 py-1 rounded-lg bg-[var(--surface-1)] hover:bg-zinc-700 border border-[var(--line-1)] text-[var(--ink-2)] text-xs"
                    >
                      Retire
                    </button>
                  )}
                </div>
              </div>

              <div className="text-xs font-mono text-[var(--ink-2)] flex flex-wrap gap-4">
                <span>
                  {sk.successes} success{sk.successes === 1 ? '' : 'es'} in {sk.uses} use{sk.uses === 1 ? '' : 's'}
                </span>
                <span>Avg MTTR: {sk.mean_mttr_s != null ? `${sk.mean_mttr_s}s` : 'no data'}</span>
                <span>Impact: {sk.impact_score ?? 'no data'}</span>
                <span>Source: {sk.source_run_id || 'unknown'}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {approachStats.length > 0 && (
        <div className="rounded-xl bg-[var(--surface-1)] border border-[var(--line-1)] p-4 space-y-2">
          <h2 className="text-sm font-semibold text-[var(--ink-1)]">Approach Stats by Problem Class</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
            {approachStats.map((a, idx) => (
              <div key={idx} className="p-2.5 rounded bg-[var(--surface-2)] border border-[var(--line-1)] flex justify-between">
                <span className="text-[var(--cobalt)]">{a.approach_tag} · {a.problem_class}</span>
                <span className="text-[var(--ink-2)]">{a.successes}/{a.attempts} · {a.mean_mttr_s ? `${a.mean_mttr_s}s` : '—'}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
