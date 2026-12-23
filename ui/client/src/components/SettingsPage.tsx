import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '../stores/appStore';
import { AtelierButton, Badge, PageHeader, Panel, SegmentedControl, ToggleSwitch, Well } from './atelier';

interface SettingsPageProps {
  onOpenImpact?: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onOpenImpact }) => {
  const store = useAppStore();
  const [nameDraft, setNameDraft] = useState(store.operatorName);
  const [copilotStatus, setCopilotStatus] = useState<any>(null);
  const [policyData, setPolicyData] = useState<any>(null);
  const [minConf, setMinConf] = useState('85');
  const [recTimeout, setRecTimeout] = useState('90');
  const [aboutData, setAboutData] = useState<any>(null);
  const [importPreview, setImportPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/copilot/status').then((r) => (r.ok ? r.json() : null)).then(setCopilotStatus).catch(() => null);
    fetch('/api/settings/policy')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.policy) {
          setPolicyData(d.policy);
          setMinConf(String(d.policy.auto_execute?.min_confidence ?? 85));
          setRecTimeout(String(d.policy.recovery?.timeout_seconds ?? 90));
        }
      })
      .catch(() => null);
    fetch('/api/about').then((r) => (r.ok ? r.json() : null)).then(setAboutData).catch(() => null);
  }, []);

  const savePolicy = async () => {
    const res = await fetch('/api/settings/policy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        min_confidence: Number(minConf),
        timeout_seconds: Number(recTimeout),
        operator: store.operatorName,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(d.error || 'Policy update rejected');
      return;
    }
    setPolicyData(d.policy);
    toast.success('Policy thresholds saved and recorded in audit log');
  };

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description="Local operator profile, AI provider quotas, policy thresholds, appearance, and system diagnostics."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 1. Profile */}
        <Panel lift className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--graphite)]">Operator Profile</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Used for audit approvals (&ldquo;approved by&rdquo;) and your Copilot greeting.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block flex-1 space-y-1 text-xs">
              <span className="font-medium text-[var(--graphite-2)]">Display name</span>
              <input
                type="text"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="atelier-well h-10 w-full px-3 text-sm outline-none"
              />
            </label>
            <AtelierButton
              variant="primary"
              onClick={() => {
                store.setOperatorName(nameDraft);
                toast.success(`Operator set to ${nameDraft}`);
              }}
            >
              Save name
            </AtelierButton>
          </div>
        </Panel>

        {/* 2. Appearance */}
        <Panel lift className="space-y-4">
          <h2 className="text-base font-semibold text-[var(--graphite)]">Appearance</h2>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">Surface theme</div>
              <div className="text-xs text-[var(--muted)]">Porcelain (light) or Graphite (dark)</div>
            </div>
            <SegmentedControl<'porcelain' | 'graphite'>
              value={store.theme}
              onChange={store.setTheme}
              options={[
                { value: 'porcelain', label: 'Porcelain' },
                { value: 'graphite', label: 'Graphite' },
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">Density &amp; motion</div>
              <div className="text-xs text-[var(--muted)]">Reduce spring animations</div>
            </div>
            <div className="flex items-center gap-3">
              <SegmentedControl<'comfortable' | 'compact'>
                value={store.density}
                onChange={store.setDensity}
                options={[
                  { value: 'comfortable', label: 'Comfy' },
                  { value: 'compact', label: 'Compact' },
                ]}
              />
              <ToggleSwitch checked={store.reduceMotion} onChange={store.setReduceMotion} label="Reduce motion" />
            </div>
          </div>
        </Panel>

        {/* 3. AI & Copilot */}
        <Panel lift className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--graphite)]">AI &amp; Copilot</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">Provider order, key status, and daily quota usage.</p>
            </div>
            <SegmentedControl<'concise' | 'detailed'>
              value={store.copilotLength}
              onChange={store.setCopilotLength}
              options={[
                { value: 'concise', label: 'Concise' },
                { value: 'detailed', label: 'Detailed' },
              ]}
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {Object.entries(copilotStatus?.providers || {}).map(([name, info]: [string, any]) => (
              <Well key={name} padding="sm" className="space-y-1 text-xs">
                <div className="flex items-center justify-between font-medium">
                  <span className="truncate">{name}</span>
                  <Badge tone={info.state === 'enabled' ? 'ok' : 'warn'}>{info.state}</Badge>
                </div>
                <div className="atelier-mono truncate text-[11px] text-[var(--muted)]">{info.model}</div>
                <div className="atelier-mono text-[11px] text-[var(--muted)]">
                  {info.requests_today ?? 0} / {info.daily_budget || '∞'}
                </div>
                {info.state !== 'enabled' && info.reason && (
                  <div className="text-[11px] text-[var(--warn)]">{info.reason}</div>
                )}
              </Well>
            ))}
          </div>
        </Panel>

        {/* 4. Policy & Safety */}
        <Panel lift className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--graphite)]">Policy &amp; Safety Gate</h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Thresholds from <span className="atelier-mono">config/policy.yaml</span> (audited on save).
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--graphite-2)]">Auto-execute confidence (50–99)</span>
              <input
                type="number"
                value={minConf}
                onChange={(e) => setMinConf(e.target.value)}
                className="atelier-well atelier-mono h-10 w-full px-3 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--graphite-2)]">Recovery timeout (15–600 s)</span>
              <input
                type="number"
                value={recTimeout}
                onChange={(e) => setRecTimeout(e.target.value)}
                className="atelier-well atelier-mono h-10 w-full px-3 text-sm"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(policyData?.allowed_actions || []).map((a: string) => (
                <Badge key={a} tone="cobalt">{a}</Badge>
              ))}
            </div>
            <AtelierButton variant="primary" size="sm" onClick={savePolicy}>
              Save policy
            </AtelierButton>
          </div>
        </Panel>

        {/* 5. Demo & Business */}
        <Panel lift className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[var(--graphite)]">Demo &amp; Business Profile</h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">Presentation mode &amp; financial preset link.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--muted)]">Present</span>
              <ToggleSwitch checked={store.presentationMode} onChange={store.setPresentationMode} label="Presentation mode" />
            </div>
          </div>
          <Well padding="sm" className="space-y-1 text-xs text-[var(--graphite-2)]">
            <div className="font-semibold">Pre-Recording Checklist</div>
            <div>1. Reset demo skills (<span className="atelier-mono">scripts\reset-demo-skills.ps1</span>)</div>
            <div>2. Clear faults &amp; verify all 7 containers healthy</div>
            <div>3. Enable Presentation mode &amp; mute OS notifications</div>
          </Well>
          <AtelierButton size="sm" onClick={onOpenImpact}>
            Open Impact &amp; Business Profile
          </AtelierButton>
        </Panel>

        {/* 6. Data & About */}
        <Panel lift className="space-y-4">
          <h2 className="text-base font-semibold text-[var(--graphite)]">Data, Export &amp; System</h2>
          <div className="flex flex-wrap gap-2">
            <AtelierButton
              size="sm"
              onClick={() => {
                const blob = new Blob([store.exportConfigJson()], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'autosre-settings.json';
                a.click();
              }}
            >
              Export Config JSON
            </AtelierButton>
            <AtelierButton size="sm" onClick={() => fileRef.current?.click()}>Import Config</AtelierButton>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) f.text().then(setImportPreview);
              }}
            />
            <AtelierButton variant="primary" size="sm" onClick={() => window.open('/api/reports/export.pdf', '_blank')}>
              Export Monthly PDF
            </AtelierButton>
          </div>
          {importPreview && (
            <Well padding="sm" className="space-y-2 text-xs">
              <pre className="atelier-mono max-h-28 overflow-auto text-[11px]">{importPreview}</pre>
              <AtelierButton
                variant="primary"
                size="sm"
                onClick={() => {
                  const res = store.importConfigJson(importPreview);
                  if (res.ok) {
                    toast.success('Config imported');
                    setImportPreview(null);
                  } else {
                    toast.error(res.error || 'Import failed');
                  }
                }}
              >
                Confirm &amp; Apply
              </AtelierButton>
            </Well>
          )}
          <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
            <Well padding="sm">
              <div className="text-[10px] text-[var(--muted)]">tcp_aum</div>
              <div className="atelier-mono font-semibold">{aboutData?.commits?.tcp_aum || '—'}</div>
            </Well>
            <Well padding="sm">
              <div className="text-[10px] text-[var(--muted)]">laptop1</div>
              <div className="atelier-mono font-semibold">{aboutData?.commits?.laptop1 || '—'}</div>
            </Well>
            <Well padding="sm">
              <div className="text-[10px] text-[var(--muted)]">Debate-and-Sandbox</div>
              <div className="atelier-mono font-semibold">{aboutData?.commits?.debate_and_sandbox || '—'}</div>
            </Well>
          </div>
        </Panel>
      </div>
    </div>
  );
};
