/* Desktop command surface: status-only top rail; primary view navigation lives in the Gemini-inspired sidebar. */
import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { DateRangePicker } from './DateRangePicker';
import { Laptop1StatusIndicator } from './Laptop1StatusIndicator';

interface TopHeaderProps {
  activeIncidentsCount: number;
}

export const TopHeader: React.FC<TopHeaderProps> = ({ activeIncidentsCount }) => (
  <header aria-label="Global observability controls" className="telemetry-rail mx-3 mt-3 mb-2 min-h-16 rounded-[22px] px-3 sm:mx-4 sm:mt-4 sm:mb-3 sm:px-5 flex items-center justify-between gap-3 backdrop-blur-xl z-20 shrink-0 overflow-hidden text-[#FFFFFF]">
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex min-w-0 items-center gap-2 rounded-full border border-[#00E5FF]/50 bg-[#090909] px-3.5 py-1.5 text-xs font-mono text-[#FFFFFF] shadow-[0_0_15px_rgba(0,229,255,0.2)]">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#1E1E1E] shadow-[0_0_10px_#00E5FF]" />
        <span className="truncate">us-east-1 Production Cluster</span>
      </div>
      <Laptop1StatusIndicator />
      <div className="hidden items-center gap-2 rounded-full border border-[#00E5FF]/50 bg-[#090909] px-3.5 py-1.5 text-xs font-mono text-[#FFFFFF] shadow-[0_0_15px_rgba(0,229,255,0.3)] md:flex">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FFFFFF]" />
        <span>{activeIncidentsCount} Active Incident{activeIncidentsCount > 1 ? 's' : ''} (Purple Pulse)</span>
      </div>
    </div>
    <div className="shrink-0">
      <DateRangePicker />
    </div>
  </header>
);
