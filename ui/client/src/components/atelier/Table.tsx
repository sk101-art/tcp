import React from 'react';

export interface TableProps {
  headers: React.ReactNode[];
  children: React.ReactNode;
  className?: string;
}

export const AtelierTable: React.FC<TableProps> = ({ headers, children, className = '' }) => (
  <div className={`overflow-x-auto rounded-xl border border-[var(--line-1)] bg-[var(--surface-1)] ${className}`}>
    <table className="w-full text-left border-collapse text-sm">
      <thead>
        <tr className="bg-[var(--surface-2)] border-b border-[var(--line-1)]">
          {headers.map((h, i) => (
            <th
              key={i}
              className="px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[var(--ink-3)] font-medium"
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--line-1)]">{children}</tbody>
    </table>
  </div>
);
