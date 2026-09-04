import React, { useState } from 'react';
import {
  BarChart3,
  Brain,
  CheckCircle2,
  TrendingUp,
  Zap,
  AlertCircle,
} from 'lucide-react';

interface Model {
  id: string;
  name: string;
  type: 'classification' | 'detection' | 'prediction';
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  trainingDataSize: number;
  lastTrained: string;
  status: 'active' | 'retraining' | 'deprecated';
  predictions: number;
  retrainingSchedule: string;
}

const mockModels: Model[] = [
  {
    id: 'model-1',
    name: 'Incident Classification',
    type: 'classification',
    accuracy: 0.94,
    precision: 0.92,
    recall: 0.96,
    f1Score: 0.94,
    trainingDataSize: 12500,
    lastTrained: '2026-09-03T10:30:00Z',
    status: 'active',
    predictions: 1247,
    retrainingSchedule: 'Daily @ 2:00 AM UTC',
  },
  {
    id: 'model-2',
    name: 'Anomaly Detection',
    type: 'detection',
    accuracy: 0.89,
    precision: 0.91,
    recall: 0.87,
    f1Score: 0.89,
    trainingDataSize: 8900,
    lastTrained: '2026-09-04T14:15:00Z',
    status: 'active',
    predictions: 3421,
    retrainingSchedule: 'Every 12 hours',
  },
  {
    id: 'model-3',
    name: 'MTTR Prediction',
    type: 'prediction',
    accuracy: 0.87,
    precision: 0.85,
    recall: 0.89,
    f1Score: 0.87,
    trainingDataSize: 6750,
    lastTrained: '2026-09-02T08:00:00Z',
    status: 'active',
    predictions: 892,
    retrainingSchedule: 'Weekly',
  },
  {
    id: 'model-4',
    name: 'Service Correlation',
    type: 'detection',
    accuracy: 0.92,
    precision: 0.94,
    recall: 0.90,
    f1Score: 0.92,
    trainingDataSize: 15000,
    lastTrained: '2026-09-01T06:45:00Z',
    status: 'retraining',
    predictions: 567,
    retrainingSchedule: 'Every 48 hours',
  },
];

export function LearningModels() {
  const [selectedModel, setSelectedModel] = useState<Model | null>(mockModels[0]);
  const [viewMode, setViewMode] = useState<'models' | 'performance'>('models');

  const getModelIcon = (type: string) => {
    switch (type) {
      case 'classification':
        return <Brain className="w-5 h-5" />;
      case 'detection':
        return <AlertCircle className="w-5 h-5" />;
      case 'prediction':
        return <TrendingUp className="w-5 h-5" />;
      default:
        return <Zap className="w-5 h-5" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20';
      case 'retraining':
        return 'text-blue-400 bg-blue-400/10 border-blue-400/20';
      case 'deprecated':
        return 'text-zinc-500 bg-zinc-500/10 border-zinc-500/20';
      default:
        return 'text-zinc-400 bg-zinc-800';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-2">
          <Brain className="w-6 h-6 text-cyan-500" />
          <div>
            <h1 className="text-3xl font-bold text-zinc-100 tracking-tight">
              Learning & ML Models
            </h1>
            <p className="text-sm text-zinc-500 mt-1">
              Model performance and continuous learning metrics
            </p>
          </div>
        </div>
      </div>

      {/* View Toggle */}
      <div className="flex gap-2">
        <button
          onClick={() => setViewMode('models')}
          className={`px-4 py-2 rounded-lg font-medium transition-colors ${
            viewMode === 'models'
              ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
              : 'bg-zinc-800 border border-zinc-700 text-zinc-300 hover:border-zinc-600'
          }`}
        >
          Models Overview
        </button>
        <button
          onClick={() => setViewMode('performance')}
          className={`px-4 py-2 rounded-lg font-medium transition-colors ${
            viewMode === 'performance'
              ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-400'
              : 'bg-zinc-800 border border-zinc-700 text-zinc-300 hover:border-zinc-600'
          }`}
        >
          Performance Analytics
        </button>
      </div>

      {/* Models View */}
      {viewMode === 'models' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Model List */}
          <div className="lg:col-span-1 space-y-2">
            {mockModels.map((model) => (
              <button
                key={model.id}
                onClick={() => setSelectedModel(model)}
                className={`w-full text-left p-4 rounded-lg border transition-colors ${
                  selectedModel?.id === model.id
                    ? 'bg-zinc-800 border-cyan-500/50'
                    : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="text-cyan-500 mt-0.5">
                    {getModelIcon(model.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-zinc-100">{model.name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="flex-1 bg-zinc-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-emerald-500 h-full"
                          style={{ width: `${model.accuracy * 100}%` }}
                        />
                      </div>
                      <span className="text-xs text-zinc-400 font-mono">
                        {Math.round(model.accuracy * 100)}%
                      </span>
                    </div>
                  </div>
                </div>
                <span
                  className={`inline-block text-xs px-2 py-1 rounded mt-2 border ${getStatusColor(
                    model.status
                  )}`}
                >
                  {model.status.charAt(0).toUpperCase() + model.status.slice(1)}
                </span>
              </button>
            ))}
          </div>

          {/* Model Details */}
          <div className="lg:col-span-2">
            {selectedModel ? (
              <div className="space-y-4">
                {/* Header */}
                <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-start gap-3">
                      <div className="text-cyan-500 mt-1">
                        {getModelIcon(selectedModel.type)}
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold text-zinc-100">
                          {selectedModel.name}
                        </h2>
                        <p className="text-sm text-zinc-500 mt-1">
                          {selectedModel.type.toUpperCase()} Model
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-xs px-3 py-1 rounded-full border font-mono ${getStatusColor(
                        selectedModel.status
                      )}`}
                    >
                      {selectedModel.status.toUpperCase()}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-zinc-500">Total Predictions</p>
                      <p className="text-2xl font-bold text-cyan-400">
                        {selectedModel.predictions.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-zinc-500">Training Data Size</p>
                      <p className="text-2xl font-bold text-zinc-100">
                        {selectedModel.trainingDataSize.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Performance Metrics */}
                <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                  <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                    Performance Metrics
                  </h3>
                  <div className="space-y-4">
                    {[
                      {
                        label: 'Accuracy',
                        value: selectedModel.accuracy,
                      },
                      {
                        label: 'Precision',
                        value: selectedModel.precision,
                      },
                      { label: 'Recall', value: selectedModel.recall },
                      { label: 'F1 Score', value: selectedModel.f1Score },
                    ].map((metric) => (
                      <div key={metric.label}>
                        <div className="flex items-center justify-between mb-1">
                          <p className="text-sm font-medium text-zinc-300">
                            {metric.label}
                          </p>
                          <p className="text-sm font-bold text-cyan-400">
                            {Math.round(metric.value * 100)}%
                          </p>
                        </div>
                        <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-cyan-500 h-full"
                            style={{ width: `${metric.value * 100}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Training Info */}
                <div className="bg-zinc-900 border border-zinc-800 p-5 rounded-lg">
                  <h3 className="text-lg font-semibold text-zinc-100 mb-4">
                    Training Schedule
                  </h3>
                  <div className="space-y-3">
                    <div>
                      <p className="text-sm text-zinc-400">Last Trained</p>
                      <p className="text-sm font-mono text-zinc-300 mt-1">
                        {new Date(selectedModel.lastTrained).toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-zinc-400">Retraining Schedule</p>
                      <p className="text-sm font-mono text-zinc-300 mt-1">
                        {selectedModel.retrainingSchedule}
                      </p>
                    </div>
                    <button className="w-full mt-4 px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-medium transition-colors">
                      Retrain Now
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Performance Analytics View */}
      {viewMode === 'performance' && (
        <div className="space-y-4">
          <div className="bg-zinc-900 border border-zinc-800 p-6 rounded-lg">
            <h3 className="text-lg font-semibold text-zinc-100 mb-4">
              Model Performance Over Time
            </h3>
            <div className="space-y-4">
              {mockModels.map((model) => (
                <div
                  key={model.id}
                  className="p-4 bg-zinc-800/50 rounded-lg border border-zinc-700"
                >
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="font-medium text-zinc-100">{model.name}</p>
                      <p className="text-xs text-zinc-500 mt-1">
                        {Math.round(model.accuracy * 100)}% accuracy •{' '}
                        {model.predictions.toLocaleString()} predictions
                      </p>
                    </div>
                    <span className={`text-xs px-2 py-1 rounded border font-mono ${getStatusColor(model.status)}`}>
                      {model.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { label: 'Accuracy', value: model.accuracy },
                      { label: 'Precision', value: model.precision },
                      { label: 'Recall', value: model.recall },
                      { label: 'F1', value: model.f1Score },
                    ].map((m) => (
                      <div key={m.label}>
                        <p className="text-xs text-zinc-500 mb-1">{m.label}</p>
                        <div className="w-full bg-zinc-700 rounded h-1.5 overflow-hidden">
                          <div
                            className="bg-emerald-500 h-full"
                            style={{ width: `${m.value * 100}%` }}
                          />
                        </div>
                        <p className="text-xs font-mono text-zinc-400 mt-1">
                          {Math.round(m.value * 100)}%
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Overall Statistics */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
              <p className="text-sm text-zinc-400 mb-2">Avg Model Accuracy</p>
              <p className="text-3xl font-bold text-emerald-400">
                {Math.round(
                  (mockModels.reduce((sum, m) => sum + m.accuracy, 0) /
                    mockModels.length) *
                    100
                )}
                %
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
              <p className="text-sm text-zinc-400 mb-2">Total Predictions</p>
              <p className="text-3xl font-bold text-cyan-400">
                {mockModels
                  .reduce((sum, m) => sum + m.predictions, 0)
                  .toLocaleString()}
              </p>
            </div>
            <div className="bg-zinc-900 border border-zinc-800 p-4 rounded-lg">
              <p className="text-sm text-zinc-400 mb-2">Models Active</p>
              <p className="text-3xl font-bold text-zinc-100">
                {mockModels.filter((m) => m.status === 'active').length}/
                {mockModels.length}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
