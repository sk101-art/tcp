import React from 'react';
import { OPERATION_STAGES, OperationState } from '../theater/operationMap';
import { Panel, StatusLED } from './atelier';

interface OperationStatusBarProps {
  op: OperationState;
  elapsedLabel?: string;
}

export const OperationStatusBar: React.FC<OperationStatusBarProps> = ({ op, elapsedLabel }) => {
  const activeIdx = Math.max(0, OPERATION_STAGES.indexOf(op.stage));
  const waiting = op.subOp.toLowerCase().includes('approval');

  return (
    <Panel padding="sm" className={waiting ? 'border-[var(--warn)]/40 bg-[var(--warn-wash)]' : ''}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <StatusLED tone={waiting ? 'warn' : 'cobalt'} pulse />
          <div>
            <div className="atelier-serif text-2xl leading-none text-[var(--graphite)]">{op.stage}</div>
            <div className="mt-1 text-xs text-[var(--muted)]">{op.subOp}</div>
          </div>
        </div>
        {elapsedLabel && (
          <div className="atelier-mono text-xs text-[var(--muted)]">{elapsedLabel}</div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-6 gap-1.5">
        {OPERATION_STAGES.map((st, idx) => {
          const done = idx < activeIdx;
          const cur = idx === activeIdx;
          return (
            <div key={st} className="space-y-1">
              <div
                className={`h-1.5 rounded-full transition-all ${
                  cur
                    ? 'bg-[var(--cobalt)]'
                    : done
                      ? 'bg-[var(--ok)]'
                      : 'bg-[var(--frost)]'
                }`}
              />
              <div className={`text-center text-[10px] font-medium ${cur ? 'text-[var(--cobalt-ink)]' : 'text-[var(--faint)]'}`}>
                {st}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
};
