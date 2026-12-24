import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Player } from './tape';

/**
 * Showcase chrome: an honest "recorded session" pill plus a guided tour that walks a
 * visitor through the incident story page by page, driving the real UI.
 */

const TOUR: { nav: string; title: string; body: string }[] = [
  {
    nav: 'Mission Control',
    title: 'One screen for the whole system',
    body: 'Seven business services, live health, burn rate and the last incident. Everything here comes from the recorded run, not mock data.',
  },
  {
    nav: 'Fault Lab',
    title: 'Break something on purpose',
    body: 'Ten real faults: frozen containers, latency, connection-pool exhaustion, memory pressure. Each one is injected into real Docker containers.',
  },
  {
    nav: 'Live Theater',
    title: 'Watch four AI agents argue',
    body: 'An Optimist, a Critic and a Fact-Checker debate the root cause; an Orchestrator rules. The fix is then rehearsed in a shadow sandbox before anything touches production.',
  },
  {
    nav: 'Incidents',
    title: 'Every decision has a paper trail',
    body: 'Detection, diagnosis, confidence, policy gate, approval, recovery and measured recovery time. Each step links to its evidence.',
  },
  {
    nav: 'Impact',
    title: 'What the outage cost, and what was saved',
    body: 'Revenue burn per minute while degraded, versus the estimated loss with a manual fix. Ranges come from Monte Carlo simulation; every number shows where it came from.',
  },
  {
    nav: 'Knowledge',
    title: 'It remembers',
    body: 'Each run is stored in three layers: summary, reasoning and raw evidence. Hybrid keyword + vector search finds past incidents in milliseconds.',
  },
  {
    nav: 'Skills',
    title: 'It learns from approved fixes',
    body: 'Fixes that worked become skills. When a similar incident appears, the known fix is offered first: in testing 39 s instead of 175 s.',
  },
  {
    nav: 'Copilot',
    title: 'Ask it anything about the system',
    body: 'A conversational SRE assistant grounded in the engine’s own data, with citations. Try one of the suggested questions.',
  },
];

function clickNav(label: string) {
  const btn = Array.from(document.querySelectorAll('nav button, aside button')).find(
    (b) => b.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
  btn?.click();
}

const pillStyle: React.CSSProperties = {
  position: 'fixed',
  right: 18,
  bottom: 18,
  zIndex: 9998,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '5px 6px 5px 12px',
  borderRadius: 999,
  background: '#FFFFFF',
  border: '1px solid #C2CDD9',
  boxShadow: '0 14px 32px -10px rgba(24,33,47,.28)',
  font: '500 12px Inter, sans-serif',
  color: '#18212F',
};
const btn = (primary = false): React.CSSProperties => ({
  border: primary ? '0' : '1px solid #C2CDD9',
  borderRadius: 999,
  padding: '5px 10px',
  background: primary ? '#4565C9' : '#fff',
  color: primary ? '#fff' : '#18212F',
  font: '600 12px Inter, sans-serif',
  cursor: 'pointer',
});

const Chrome: React.FC<{ player: Player }> = ({ player }) => {
  const [step, setStep] = useState<number | null>(() =>
    sessionStorage.getItem('autosre-tour-done') ? null : 0,
  );
  const [t, setT] = useState(0);
  const [lift, setLift] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => {
      setT(player.clock());
      // Copilot page: stay above the chat input.
      const ta = document.querySelector('main textarea, main input[type=text]') as HTMLElement | null;
      setLift(Boolean(ta && ta.getBoundingClientRect().bottom > window.innerHeight - 140));
    }, 500);
    return () => window.clearInterval(id);
  }, [player]);
  useEffect(() => {
    if (step == null) return;
    // The incident story starts at the Live Theater step: jump the recording to it.
    if (TOUR[step].nav === 'Live Theater') player.seekToIncident();
    clickNav(TOUR[step].nav);
  }, [step, player]);

  const recorded = new Date(player.tape.recorded_at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  const end = () => {
    sessionStorage.setItem('autosre-tour-done', '1');
    setStep(null);
  };

  return (
    <>
      {step == null && (
      <div style={{ ...pillStyle, bottom: lift ? 120 : 18 }} role="status">
        <span style={{ color: '#A33A26' }}>●</span>
        <span>
          <span title={`Recorded on the live stack, ${recorded}`}>Recorded live</span> · {mmss(t)} / {mmss(Math.max(player.tape.duration_ms, 60000))}
        </span>
        <button style={btn()} onClick={() => player.restart()}>
          Replay
        </button>
        {player.incidentAt > 0 && (
          <button
            style={btn()}
            onClick={() => {
              player.seekToIncident();
              clickNav('Live Theater');
            }}
          >
            Jump to incident
          </button>
        )}
        <button style={btn(true)} onClick={() => setStep(0)}>
          Tour
        </button>
      </div>
      )}

      {step != null && (
        <div
          role="dialog"
          aria-label="Guided tour"
          style={{
            position: 'fixed',
            right: 24,
            bottom: 24,
            zIndex: 9999,
            width: 380,
            padding: 22,
            borderRadius: 24,
            background: '#FFFFFF',
            border: '1px solid #C2CDD9',
            boxShadow: '0 4px 10px rgba(24,33,47,.1), 0 32px 64px -22px rgba(24,33,47,.34)',
            font: '400 15px Inter, sans-serif',
            color: '#3E4A5C',
          }}
        >
          <div style={{ font: '600 11px Inter', letterSpacing: '.12em', color: '#566070', textTransform: 'uppercase' }}>
            Tour · {step + 1} of {TOUR.length} · {TOUR[step].nav}
          </div>
          <div style={{ font: '400 28px "Instrument Serif", Georgia, serif', color: '#18212F', margin: '6px 0 8px' }}>
            {TOUR[step].title}
          </div>
          <p style={{ margin: 0, lineHeight: 1.55 }}>{TOUR[step].body}</p>
          <div style={{ display: 'flex', gap: 4, margin: '16px 0 14px' }}>
            {TOUR.map((_, i) => (
              <span
                key={i}
                style={{ flex: 1, height: 4, borderRadius: 4, background: i <= step ? '#4565C9' : '#E9EDF2' }}
              />
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button style={btn()} onClick={end}>
              Explore on my own
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              {step > 0 && (
                <button style={btn()} onClick={() => setStep(step - 1)}>
                  Back
                </button>
              )}
              <button style={btn(true)} onClick={() => (step + 1 < TOUR.length ? setStep(step + 1) : end())}>
                {step + 1 < TOUR.length ? 'Next' : 'Finish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export function mountShowcaseChrome(player: Player) {
  const host = document.createElement('div');
  host.id = 'showcase-chrome';
  document.body.appendChild(host);
  createRoot(host).render(<Chrome player={player} />);
}
