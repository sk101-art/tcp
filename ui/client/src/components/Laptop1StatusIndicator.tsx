import React, { useEffect, useState } from 'react';

type ConnectionStatus = 'Connected' | 'Delayed' | 'Stale' | 'Unavailable' | 'Connecting...';

export const Laptop1StatusIndicator: React.FC = () => {
  const [status, setStatus] = useState<ConnectionStatus>('Connecting...');

  useEffect(() => {
    let mounted = true;

    let timeoutId: NodeJS.Timeout;

    const checkHealth = async () => {
      try {
        const response = await fetch('/api/laptop1/health');
        if (!response.ok) {
          if (mounted) setStatus('Unavailable');
        } else {
          const data = await response.json();
          if (!data.available) {
            if (mounted) setStatus('Unavailable');
          } else {
            const freshness = data.frontendData?.freshness;
            if (freshness === 'fresh') {
              if (mounted) setStatus('Connected');
            } else if (freshness === 'delayed') {
              if (mounted) setStatus('Delayed');
            } else if (freshness === 'stale') {
              if (mounted) setStatus('Stale');
            } else {
              if (mounted) setStatus('Unavailable');
            }
          }
        }
      } catch (error) {
        if (mounted) setStatus('Unavailable');
      }

      if (mounted) {
        timeoutId = setTimeout(checkHealth, 5000);
      }
    };

    checkHealth();

    return () => {
      mounted = false;
      clearTimeout(timeoutId);
    };
  }, []);

  const getStatusColor = () => {
    switch (status) {
      case 'Connected': return 'bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.6)]';
      case 'Delayed': return 'bg-yellow-500 shadow-[0_0_10px_rgba(234,179,8,0.6)]';
      case 'Stale': return 'bg-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.6)]';
      case 'Unavailable': return 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.6)]';
      default: return 'bg-gray-500';
    }
  };

  return (
    <div className="flex items-center gap-2 rounded-full border border-gray-600/50 bg-[#090909] px-3.5 py-1.5 text-xs font-mono text-white">
      <span className={`h-2 w-2 shrink-0 rounded-full ${getStatusColor()}`} />
      <span className="truncate">Laptop 1: {status}</span>
    </div>
  );
};
