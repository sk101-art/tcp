import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('streamdown', () => ({
  Streamdown: ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children),
}));

import { AuditLog } from './components/AuditLog';
import { LearningModels } from './components/LearningModels';
import { PolicyManagement } from './components/PolicyManagement';
import { ReportsAnalytics } from './components/ReportsAnalytics';
import { CopilotAssistant } from './components/CopilotAssistant';
import { LiveIncidentTheater } from './components/LiveIncidentTheater';
import { MissionControlDashboard } from './components/MissionControlDashboard';
import { IncidentCenter } from './components/IncidentCenter';
import { BusinessImpactTab } from './components/BusinessImpactTab';
import { Sidebar } from './components/Sidebar';
import Home from './pages/Home';

describe('WP5 gateway-down render safety', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('renders every page/component without throwing when gateway is down', () => {
    const elements: Array<[string, React.ReactElement]> = [
      ['AuditLog', React.createElement(AuditLog)],
      ['LearningModels', React.createElement(LearningModels)],
      ['PolicyManagement', React.createElement(PolicyManagement)],
      ['ReportsAnalytics', React.createElement(ReportsAnalytics)],
      ['CopilotAssistant', React.createElement(CopilotAssistant)],
      ['LiveIncidentTheater', React.createElement(LiveIncidentTheater)],
      ['MissionControlDashboard', React.createElement(MissionControlDashboard)],
      ['IncidentCenter', React.createElement(IncidentCenter)],
      ['BusinessImpactTab', React.createElement(BusinessImpactTab)],
      [
        'Sidebar',
        React.createElement(Sidebar, {
          onNewChat: () => {},
          activeChatId: '',
          onSelectChat: () => {},
          viewMode: 'incidents',
          onToggleView: () => {},
          userEmail: '',
          isLoggedIn: false,
          onOpenAccount: () => {},
        }),
      ],
      ['Home', React.createElement(Home)],
    ];

    for (const [name, el] of elements) {
      const html = renderToStaticMarkup(el);
      expect(html, `${name} rendered empty`).toBeTruthy();
    }
  });
});
