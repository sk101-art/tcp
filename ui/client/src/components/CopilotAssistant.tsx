import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  Lightbulb,
  MessageCircle,
  Send,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { SimulatedBadge } from './SimulatedBadge';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  analysis?: {
    rootCause: string;
    confidence: number;
    recommendations: string[];
    priority: 'high' | 'medium' | 'low';
  };
}

const mockAnalyses = [
  {
    trigger: 'high latency',
    rootCause: 'Connection pool exhaustion in auth-service-v2',
    confidence: 0.94,
    recommendations: [
      'Scale auth-service from 2 to 5 replicas',
      'Increase connection pool size from 100 to 250',
      'Enable circuit breaker on Redis calls',
    ],
    priority: 'high' as const,
  },
  {
    trigger: 'memory spike',
    rootCause: 'Cache eviction causing repeated DB queries',
    confidence: 0.87,
    recommendations: [
      'Increase Redis memory allocation',
      'Add query result caching layer',
      'Implement TTL management for cache entries',
    ],
    priority: 'medium' as const,
  },
  {
    trigger: 'database slow',
    rootCause: 'Missing index on user_id column',
    confidence: 0.91,
    recommendations: [
      'Create index on users.id column',
      'Optimize slow query in GET /user/:id endpoint',
      'Review recent schema changes',
    ],
    priority: 'high' as const,
  },
];

export function CopilotAssistant() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'msg-0',
      role: 'assistant',
      content:
        'Hi! I\'m your SRE Copilot. I can help analyze incidents, diagnose issues, and recommend solutions. Share any concerns about your system, or ask me to analyze recent incidents.',
      timestamp: new Date().toLocaleTimeString(),
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async () => {
    if (!inputValue.trim()) return;

    const userMessage: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: inputValue,
      timestamp: new Date().toLocaleTimeString(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);

    // Simulate AI analysis
    setTimeout(() => {
      const matchedAnalysis =
        mockAnalyses.find((a) =>
          inputValue.toLowerCase().includes(a.trigger)
        ) || mockAnalyses[0];

      const assistantMessage: Message = {
        id: `msg-${Date.now() + 1}`,
        role: 'assistant',
        content: `I've analyzed your incident. The primary issue appears to be: **${matchedAnalysis.rootCause}**

I'm ${Math.round(matchedAnalysis.confidence * 100)}% confident in this diagnosis based on the telemetry data. I recommend taking the following actions:`,
        timestamp: new Date().toLocaleTimeString(),
        analysis: {
          rootCause: matchedAnalysis.rootCause,
          confidence: matchedAnalysis.confidence,
          recommendations: matchedAnalysis.recommendations,
          priority: matchedAnalysis.priority,
        },
      };

      setMessages((prev) => [...prev, assistantMessage]);
      setIsLoading(false);
    }, 1500);
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'high':
        return 'text-red-400 bg-red-400/10 border-red-400/20';
      case 'medium':
        return 'text-orange-400 bg-orange-400/10 border-orange-400/20';
      case 'low':
        return 'text-yellow-400 bg-yellow-400/10 border-yellow-400/20';
      default:
        return 'text-zinc-400 bg-zinc-800';
    }
  };

  return (
    <div className="space-y-6 h-full flex flex-col">
      {/* Header */}
      <div className="border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-2">
          <Brain className="w-6 h-6 text-cyan-500" />
          <div>
            <h1 className="text-3xl font-bold text-zinc-100 tracking-tight flex items-center gap-3">
              SRE Copilot
              <SimulatedBadge simulated={messages.some((m) => Boolean((m.analysis as any)?.simulated))} />
            </h1>
            <p className="text-sm text-zinc-500 mt-1">
              AI-powered incident analysis and diagnostics
            </p>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            icon: Zap,
            title: 'Analyze Latest Incident',
            desc: 'Get automatic analysis of the most recent incident',
          },
          {
            icon: TrendingUp,
            title: 'Performance Trends',
            desc: 'Review system behavior patterns and anomalies',
          },
          {
            icon: Lightbulb,
            title: 'Best Practices',
            desc: 'Get recommendations based on your infrastructure',
          },
        ].map((action, idx) => (
          <button
            key={idx}
            className="p-4 bg-zinc-900 border border-zinc-800 rounded-lg hover:border-cyan-500/50 hover:bg-zinc-800/50 transition-colors text-left group"
          >
            <action.icon className="w-5 h-5 text-cyan-500 mb-2 group-hover:translate-x-1 transition-transform" />
            <p className="text-sm font-medium text-zinc-100">{action.title}</p>
            <p className="text-xs text-zinc-500 mt-1">{action.desc}</p>
          </button>
        ))}
      </div>

      {/* Messages Container */}
      <div className="flex-1 min-h-[400px] bg-zinc-900 border border-zinc-800 rounded-lg overflow-y-auto p-4 space-y-4">
        {messages.map((message) => (
          <div
            key={message.id}
            className={`flex ${
              message.role === 'user' ? 'justify-end' : 'justify-start'
            }`}
          >
            <div
              className={`max-w-md lg:max-w-2xl ${
                message.role === 'user'
                  ? 'bg-cyan-600 text-white rounded-lg rounded-br-none'
                  : 'bg-zinc-800 text-zinc-100 rounded-lg rounded-bl-none'
              } p-4`}
            >
              <p className="text-sm mb-2">{message.content}</p>

              {/* Analysis Card */}
              {message.analysis && (
                <div className="mt-4 space-y-3 pt-4 border-t border-zinc-700">
                  {/* Root Cause */}
                  <div>
                    <p className="text-xs font-semibold text-zinc-400 uppercase mb-1">
                      Root Cause
                    </p>
                    <p className="text-sm text-cyan-300 font-medium">
                      {message.analysis.rootCause}
                    </p>
                  </div>

                  {/* Confidence */}
                  <div>
                    <p className="text-xs font-semibold text-zinc-400 uppercase mb-1">
                      Confidence Score
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 bg-zinc-700 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-emerald-500 h-full"
                          style={{
                            width: `${message.analysis.confidence * 100}%`,
                          }}
                        />
                      </div>
                      <span className="text-sm font-bold text-emerald-400">
                        {Math.round(message.analysis.confidence * 100)}%
                      </span>
                    </div>
                  </div>

                  {/* Priority */}
                  <div>
                    <p className="text-xs font-semibold text-zinc-400 uppercase mb-1">
                      Priority
                    </p>
                    <span
                      className={`inline-block text-xs px-2 py-1 rounded font-semibold border ${getPriorityColor(
                        message.analysis.priority
                      )}`}
                    >
                      {message.analysis.priority.toUpperCase()}
                    </span>
                  </div>

                  {/* Recommendations */}
                  <div>
                    <p className="text-xs font-semibold text-zinc-400 uppercase mb-2">
                      Recommended Actions
                    </p>
                    <div className="space-y-2">
                      {message.analysis.recommendations.map((rec, idx) => (
                        <div key={idx} className="flex gap-2 items-start">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                          <p className="text-sm text-zinc-200">{rec}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Execute Button */}
                  <button className="w-full mt-3 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium py-2 rounded flex items-center justify-center gap-2 transition-colors">
                    <Sparkles className="w-4 h-4" />
                    Execute Recommended Fixes
                  </button>
                </div>
              )}

              <p className="text-xs text-zinc-500 mt-2 opacity-70">
                {message.timestamp}
              </p>
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-zinc-800 text-zinc-100 rounded-lg rounded-bl-none p-4">
              <div className="flex gap-2 items-center">
                <div className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="w-2 h-2 bg-cyan-500 rounded-full animate-bounce"
                      style={{ animationDelay: `${i * 0.1}s` }}
                    />
                  ))}
                </div>
                <span className="text-sm text-zinc-400">Analyzing incident...</span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="space-y-3">
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Describe your incident or ask for analysis..."
            className="flex-1 px-4 py-3 bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-cyan-500"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyPress={(e) => {
              if (e.key === 'Enter' && !isLoading) {
                handleSendMessage();
              }
            }}
            disabled={isLoading}
          />
          <button
            onClick={handleSendMessage}
            disabled={isLoading || !inputValue.trim()}
            className="px-4 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-zinc-700 text-white rounded-lg transition-colors flex items-center gap-2 font-medium"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
          {[
            'High error rate on payment service',
            'Database connection pool exhausted',
            'Unusual memory spike detected',
          ].map((suggestion, idx) => (
            <button
              key={idx}
              onClick={() => setInputValue(suggestion)}
              className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-300 rounded border border-zinc-700 transition-colors flex items-center gap-2"
            >
              <ArrowRight className="w-3 h-3" />
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
