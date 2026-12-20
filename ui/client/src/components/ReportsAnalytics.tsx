import React, { useState } from 'react';
import {
  BarChart3,
  Download,
  Filter,
  TrendingDown,
  TrendingUp,
  Calendar,
  FileText,
  Zap,
} from 'lucide-react';
import { SimulatedBadge } from './SimulatedBadge';

interface MonthlyReport {
  month: string;
  incidents: number;
  avgMTTR: number;
  savings: number;
  roiPercent: number;
  uptime: number;
  manualLoss: number;
  autoLoss: number;
}

const mockReports: MonthlyReport[] = [
  {
    month: 'January',
    incidents: 28,
    avgMTTR: 12.4,
    savings: 124500,
    roiPercent: 450,
    uptime: 99.87,
    manualLoss: 185000,
    autoLoss: 60500,
  },
  {
    month: 'February',
    incidents: 22,
    avgMTTR: 10.8,
    savings: 156300,
    roiPercent: 520,
    uptime: 99.91,
    manualLoss: 205000,
    autoLoss: 48700,
  },
  {
    month: 'March',
    incidents: 31,
    avgMTTR: 14.2,
    savings: 145800,
    roiPercent: 480,
    uptime: 99.79,
    manualLoss: 215000,
    autoLoss: 69200,
  },
  {
    month: 'April',
    incidents: 19,
    avgMTTR: 9.6,
    savings: 178900,
    roiPercent: 580,
    uptime: 99.94,
    manualLoss: 225000,
    autoLoss: 46100,
  },
  {
    month: 'May',
    incidents: 25,
    avgMTTR: 11.3,
    savings: 162400,
    roiPercent: 510,
    uptime: 99.88,
    manualLoss: 235000,
    autoLoss: 72600,
  },
  {
    month: 'June',
    incidents: 20,
    avgMTTR: 8.9,
    savings: 189200,
    roiPercent: 615,
    uptime: 99.96,
    manualLoss: 245000,
    autoLoss: 55800,
  },
  {
    month: 'July',
    incidents: 27,
    avgMTTR: 13.1,
    savings: 151600,
    roiPercent: 490,
    uptime: 99.82,
    manualLoss: 255000,
    autoLoss: 103400,
  },
  {
    month: 'August',
    incidents: 23,
    avgMTTR: 10.2,
    savings: 167800,
    roiPercent: 540,
    uptime: 99.90,
    manualLoss: 265000,
    autoLoss: 97200,
  },
  {
    month: 'September',
    incidents: 21,
    avgMTTR: 9.7,
    savings: 175400,
    roiPercent: 565,
    uptime: 99.93,
    manualLoss: 275000,
    autoLoss: 99600,
  },
];

export function ReportsAnalytics() {
  const [timeRange, setTimeRange] = useState<'3m' | '6m' | '12m'>('6m');
  const [selectedReport, setSelectedReport] = useState<MonthlyReport | null>(mockReports[8]);

  const filteredReports = mockReports.slice(
    timeRange === '3m' ? -3 : timeRange === '6m' ? -6 : -12
  );

  const totals = {
    incidents: filteredReports.reduce((sum, r) => sum + r.incidents, 0),
    avgMTTR: (filteredReports.reduce((sum, r) => sum + r.avgMTTR, 0) / filteredReports.length).toFixed(1),
    savings: filteredReports.reduce((sum, r) => sum + r.savings, 0),
    avgROI: Math.round(filteredReports.reduce((sum, r) => sum + r.roiPercent, 0) / filteredReports.length),
    avgUptime: (filteredReports.reduce((sum, r) => sum + r.uptime, 0) / filteredReports.length).toFixed(2),
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-cyan-500" />
            <div>
              <h1 className="text-3xl font-bold text-zinc-100 tracking-tight flex items-center gap-3">
                Reports & Analytics
                <SimulatedBadge simulated={filteredReports.some((r) => Boolean((r as any).simulated))} />
              </h1>
              <p className="text-sm text-zinc-500 mt-1">
                Executive reporting and KPI tracking
              </p>
            </div>
          </div>
          <button className="flex items-center gap-2 px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium transition-colors">
            <Download className="w-4 h-4" />
            Export
          </button>
        </div>
      </div>

      {/* Time Range Filter */}
      <div className="flex gap-2">
        {(['3m', '6m', '12m'] as const).map((range) => (
          <button
            key={range}
            onClick={() => setTimeRange(range)}
            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
              timeRange === range
                ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
                : 'bg-zinc-800 border border-zinc-700 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            {range === '3m' ? 'Last 3 Months' : range === '6m' ? 'Last 6 Months' : 'Last 12 Months'}
          </button>
        ))}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <p className="text-sm text-zinc-400 mb-1">Total Incidents</p>
          <p className="text-3xl font-bold text-zinc-100">{totals.incidents}</p>
          <p className="text-xs text-zinc-500 mt-2">
            {(totals.incidents / filteredReports.length).toFixed(1)} avg/month
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <p className="text-sm text-zinc-400 mb-1">Avg MTTR</p>
          <p className="text-3xl font-bold text-cyan-400">{totals.avgMTTR}m</p>
          <p className="text-xs text-zinc-500 mt-2">Mean time to resolve</p>
        </div>

        <div className="bg-emerald-950/20 border border-emerald-900/50 p-4 rounded-lg">
          <p className="text-sm text-emerald-400 mb-1">Total Savings</p>
          <p className="text-3xl font-bold text-emerald-300">
            ${(totals.savings / 1000).toFixed(0)}k
          </p>
          <p className="text-xs text-emerald-600 mt-2">
            {(totals.savings / filteredReports.length / 1000).toFixed(0)}k avg/month
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <p className="text-sm text-zinc-400 mb-1">Avg ROI</p>
          <p className="text-3xl font-bold text-cyan-400">{totals.avgROI}%</p>
          <p className="text-xs text-zinc-500 mt-2">Auto-SRE vs manual</p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
          <p className="text-sm text-zinc-400 mb-1">Avg Uptime</p>
          <p className="text-3xl font-bold text-emerald-400">{totals.avgUptime}%</p>
          <p className="text-xs text-zinc-500 mt-2">System reliability</p>
        </div>
      </div>

      {/* Monthly Breakdown */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-zinc-800 bg-zinc-800/50">
          <h2 className="font-semibold text-zinc-100">Monthly Breakdown</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800">
                <th className="text-left p-4 text-zinc-400 font-medium">Month</th>
                <th className="text-left p-4 text-zinc-400 font-medium">Incidents</th>
                <th className="text-left p-4 text-zinc-400 font-medium">Avg MTTR</th>
                <th className="text-left p-4 text-zinc-400 font-medium">Savings</th>
                <th className="text-left p-4 text-zinc-400 font-medium">ROI</th>
                <th className="text-left p-4 text-zinc-400 font-medium">Uptime</th>
              </tr>
            </thead>
            <tbody>
              {filteredReports.map((report, idx) => (
                <tr
                  key={idx}
                  onClick={() => setSelectedReport(report)}
                  className={`border-b border-zinc-800 hover:bg-zinc-800/50 transition-colors cursor-pointer ${
                    selectedReport?.month === report.month ? 'bg-zinc-800' : ''
                  }`}
                >
                  <td className="p-4 text-zinc-100 font-medium">{report.month}</td>
                  <td className="p-4 text-zinc-300">{report.incidents}</td>
                  <td className="p-4 text-cyan-400">{report.avgMTTR.toFixed(1)}m</td>
                  <td className="p-4 text-emerald-400">
                    ${(report.savings / 1000).toFixed(0)}k
                  </td>
                  <td className="p-4">
                    <span className="px-2 py-1 rounded bg-emerald-400/10 text-emerald-400 font-mono text-xs">
                      {report.roiPercent}%
                    </span>
                  </td>
                  <td className="p-4 text-zinc-300">{report.uptime.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detailed Report */}
      {selectedReport && (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-zinc-100">
            {selectedReport.month} Detailed Report
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Incident Analysis */}
            <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
              <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                Incident Analysis
              </h3>
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-zinc-400">Total Incidents</p>
                  <p className="text-2xl font-bold text-zinc-100 mt-1">
                    {selectedReport.incidents}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-zinc-400">Average MTTR</p>
                  <p className="text-2xl font-bold text-cyan-400 mt-1">
                    {selectedReport.avgMTTR.toFixed(1)} minutes
                  </p>
                </div>
                <div>
                  <p className="text-sm text-zinc-400">System Uptime</p>
                  <div className="mt-2">
                    <div className="w-full bg-zinc-800 rounded-full h-3 overflow-hidden">
                      <div
                        className="bg-emerald-500 h-full"
                        style={{
                          width: `${selectedReport.uptime}%`,
                        }}
                      />
                    </div>
                    <p className="text-sm font-bold text-emerald-400 mt-2">
                      {selectedReport.uptime.toFixed(2)}%
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Financial Impact */}
            <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
              <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                Financial Impact
              </h3>
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-zinc-400">Manual Loss</p>
                  <p className="text-2xl font-bold text-orange-400 mt-1">
                    ${(selectedReport.manualLoss / 1000).toFixed(0)}k
                  </p>
                </div>
                <div>
                  <p className="text-sm text-zinc-400">Auto-SRE Loss</p>
                  <p className="text-2xl font-bold text-cyan-400 mt-1">
                    ${(selectedReport.autoLoss / 1000).toFixed(0)}k
                  </p>
                </div>
                <div>
                  <p className="text-sm text-zinc-400">Projected Savings</p>
                  <p className="text-2xl font-bold text-emerald-400 mt-1">
                    ${(selectedReport.savings / 1000).toFixed(0)}k
                  </p>
                </div>
                <div className="pt-2 border-t border-zinc-700">
                  <p className="text-sm text-zinc-400">ROI</p>
                  <p className="text-2xl font-bold text-emerald-300 mt-1">
                    {selectedReport.roiPercent}%
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Export Options */}
          <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
            <h3 className="text-lg font-semibold text-zinc-100 mb-4">
              Export Report
            </h3>
            <div className="flex gap-3">
              <button className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium transition-colors">
                <FileText className="w-4 h-4" />
                Export as PDF
              </button>
              <button className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg font-medium border border-zinc-700 transition-colors">
                <Download className="w-4 h-4" />
                Download CSV
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
