import React, { useState } from 'react';
import { Calendar as CalendarIcon, Clock, Check, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

interface DateRangePickerProps {
  onRangeChange?: (range: string) => void;
}

export function DateRangePicker({ onRangeChange }: DateRangePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState('Last 24 Hours');
  const [startDate, setStartDate] = useState('2026-08-13T00:00');
  const [endDate, setEndDate] = useState('2026-08-14T12:00');

  const presets = [
    'Last 1 Hour',
    'Last 24 Hours',
    'Last 7 Days',
    'Last 30 Days',
    'Custom Range'
  ];

  const handleSelectPreset = (preset: string) => {
    setSelectedPreset(preset);
    if (preset !== 'Custom Range') {
      setIsOpen(false);
      toast.success(`Telemetry time range updated to: ${preset}`);
      if (onRangeChange) onRangeChange(preset);
    }
  };

  const handleApplyCustom = () => {
    setIsOpen(false);
    const rangeStr = `${startDate} to ${endDate}`;
    setSelectedPreset('Custom Range');
    toast.success(`Applied custom telemetry window: ${rangeStr}`);
    if (onRangeChange) onRangeChange(rangeStr);
  };

  return (
    <div className="relative inline-block text-left">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-[#090909]/85 border border-[#00E5FF]/40 text-[#FFFFFF] text-xs font-mono font-bold shadow-[0_0_15px_rgba(0,229,255,0.15)] hover:bg-[#1E1E1E]/20 transition-all active:scale-[0.97]"
      >
        <CalendarIcon className="w-4 h-4 text-[#FFFFFF]" />
        <span>{selectedPreset}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#FFFFFF]" />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-72 origin-top-right rounded-2xl glass-panel p-4 shadow-[0_0_40px_rgba(255,255,255,0.3)] border border-[#00E5FF]/50 bg-[#090909]/95 z-50 text-[#FFFFFF]">
          <div className="space-y-3">
            <div className="text-xs font-mono font-bold text-[#FFFFFF] border-b border-[#00E5FF]/30 pb-2">
              Select Telemetry Time Window
            </div>

            <div className="space-y-1">
              {presets.map(preset => (
                <button
                  key={preset}
                  onClick={() => handleSelectPreset(preset)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-mono flex items-center justify-between transition-all ${
                    selectedPreset === preset
                      ? 'bg-[#1E1E1E] text-[#090909] font-bold shadow-[0_0_15px_rgba(0,229,255,0.4)]'
                      : 'text-[#FFFFFF] hover:bg-[#1E1E1E]/15 hover:text-[#FFFFFF]'
                  }`}
                >
                  <span>{preset}</span>
                  {selectedPreset === preset && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
            </div>

            {selectedPreset === 'Custom Range' && (
              <div className="pt-2 border-t border-[#00E5FF]/30 space-y-2">
                <div>
                  <label className="text-[10px] font-mono text-[#FFFFFF]">Start Time</label>
                  <input
                    type="datetime-local"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full mt-1 px-3 py-1.5 rounded-lg bg-[#090909] border border-[#00E5FF]/40 text-xs font-mono text-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono text-[#FFFFFF]">End Time</label>
                  <input
                    type="datetime-local"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full mt-1 px-3 py-1.5 rounded-lg bg-[#090909] border border-[#00E5FF]/40 text-xs font-mono text-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-[#FFFFFF]"
                  />
                </div>
                <button
                  onClick={handleApplyCustom}
                  className="w-full mt-2 py-2 rounded-xl bg-[#1E1E1E] text-[#090909] font-bold text-xs font-mono shadow-[0_0_15px_rgba(0,229,255,0.5)] hover:bg-[#1E1E1E] transition-all"
                >
                  Apply Custom Range
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
