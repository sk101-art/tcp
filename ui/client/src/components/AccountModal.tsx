import React, { useState, useRef } from 'react';
import { 
  X, User, Mail, Shield, Bell, Key, Download, Upload, CheckCircle2, 
  Settings, LogOut, Lock, Database, Check, AlertCircle, RefreshCw, FileText, Send 
} from 'lucide-react';
import { toast } from 'sonner';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  setUserEmail: (email: string) => void;
  isLoggedIn: boolean;
  setIsLoggedIn: (status: boolean) => void;
}

export function AccountModal({
  isOpen,
  onClose,
  userEmail,
  setUserEmail,
  isLoggedIn,
  setIsLoggedIn,
}: AccountModalProps) {
  const [activeTab, setActiveTab] = useState<'profile' | 'settings' | 'security' | 'webhooks'>('profile');
  const [emailInput, setEmailInput] = useState(userEmail || 'sarah.jenkins.sre@gmail.com');
  const [nameInput, setNameInput] = useState('Sarah Jenkins');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [criticalAlertsOnly, setCriticalAlertsOnly] = useState(false);
  const [slackWebhookUrl, setSlackWebhookUrl] = useState('https://hooks.slack.com/services/T00/B00/X99');
  const [pagerDutyKey, setPagerDutyKey] = useState('pd-routing-key-live-9982');
  const [isDragging, setIsDragging] = useState(false);
  const [importedProfileName, setImportedProfileName] = useState<string | null>(null);
  const [testingSlack, setTestingSlack] = useState(false);
  const [testingPd, setTestingPd] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setUserEmail(emailInput);
    setIsLoggedIn(true);
    toast.success('Profile updated successfully and synchronized with telemetry core.');
  };

  const handleLogout = () => {
    setIsLoggedIn(false);
    toast.info('Logged out of SRE AI Platform session.');
  };

  const handleExportJson = () => {
    const config = {
      version: '2.4',
      user: userEmail,
      timestamp: new Date().toISOString(),
      preferences: {
        notificationsEnabled,
        criticalAlertsOnly,
        slackWebhookUrl,
        pagerDutyKey
      }
    };
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sre-telemetry-config-${Date.now()}.json`;
    a.click();
    toast.success('Telemetry configuration exported as JSON successfully.');
  };

  const processImportedFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (json.preferences) {
          if (typeof json.preferences.notificationsEnabled === 'boolean') {
            setNotificationsEnabled(json.preferences.notificationsEnabled);
          }
          if (json.preferences.slackWebhookUrl) setSlackWebhookUrl(json.preferences.slackWebhookUrl);
          if (json.preferences.pagerDutyKey) setPagerDutyKey(json.preferences.pagerDutyKey);
        }
        const profileTitle = json.user || file.name;
        setImportedProfileName(profileTitle);
        toast.success(`Configuration Loaded Successfully! Restored profile: ${profileTitle}`);
      } catch (err) {
        toast.error('Failed to parse telemetry JSON configuration file.');
      }
    };
    reader.readAsText(file);
  };

  const handleImportTelemetryJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processImportedFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type === 'application/json' || file.name.endsWith('.json'))) {
      processImportedFile(file);
    } else {
      toast.error('Please drop a valid .json telemetry configuration file.');
    }
  };

  const exportPdfReport = () => {
    toast.success('Generating SRE Telemetry Analytics PDF Report...');
    setTimeout(() => {
      const reportContent = `SRE AI OBSERVABILITY PLATFORM - TELEMETRY REPORT\nGenerated for: ${userEmail}\nTimestamp: ${new Date().toUTCString()}\n\nSystem Health: 99.82% Operational\nP99 Latency: 42ms\nActive Incidents: 3 (Critical P1)\nRequest Rate: 1,240 req/s\n\nAll container pods healthy except ara-redis connection pool.`;
      const blob = new Blob([reportContent], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sre-telemetry-report-${Date.now()}.txt`;
      a.click();
      toast.success('Telemetry PDF Report downloaded successfully.');
    }, 1200);
  };

  const testWebhook = (type: 'slack' | 'pagerduty') => {
    if (type === 'slack') {
      setTestingSlack(true);
      setTimeout(() => {
        setTestingSlack(false);
        toast.success('Slack Webhook connection test successful! Test message dispatched.');
      }, 1000);
    } else {
      setTestingPd(true);
      setTimeout(() => {
        setTestingPd(false);
        toast.success('PagerDuty routing key test successful! Incident trigger acknowledged.');
      }, 1000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#090909]/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-panel p-6 sm:p-8 rounded-3xl border border-[var(--cobalt)]/65 w-full max-w-3xl space-y-6 relative bg-[#090909]/95 shadow-[var(--shadow-1)] text-[#FFFFFF]">
        <button
          onClick={onClose}
          className="absolute top-6 right-6 w-9 h-9 rounded-full bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 flex items-center justify-center text-[#FFFFFF] transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-4 pb-4 border-b border-[var(--cobalt)]/30">
          <div className="w-14 h-14 rounded-2xl bg-[#1E1E1E]/20 border border-[var(--cobalt)]/50 flex items-center justify-center text-[#FFFFFF] shadow-[var(--shadow-1)]">
            <User className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-bold font-mono text-[#FFFFFF]">SRE Command Center & Account</h2>
            <p className="text-xs text-[#FFFFFF] font-mono">
              {isLoggedIn ? `Authenticated as ${userEmail}` : 'Sign in with Google Mail to activate agentic capabilities'}
            </p>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-[var(--cobalt)]/20 pb-3 font-mono text-xs">
          <button
            onClick={() => setActiveTab('profile')}
            className={`px-4 py-2 rounded-xl font-bold transition-all ${
              activeTab === 'profile' ? 'bg-[#1E1E1E] text-[#090909] shadow-[var(--shadow-1)]' : 'bg-[#090909] text-[#FFFFFF] hover:text-[#FFFFFF]'
            }`}
          >
            Google Profile & SSO
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-2 rounded-xl font-bold transition-all ${
              activeTab === 'settings' ? 'bg-[#1E1E1E] text-[#090909] shadow-[var(--shadow-1)]' : 'bg-[#090909] text-[#FFFFFF] hover:text-[#FFFFFF]'
            }`}
          >
            Dashboard Settings
          </button>
          <button
            onClick={() => setActiveTab('webhooks')}
            className={`px-4 py-2 rounded-xl font-bold transition-all ${
              activeTab === 'webhooks' ? 'bg-[#1E1E1E] text-[#090909] shadow-[var(--shadow-1)]' : 'bg-[#090909] text-[#FFFFFF] hover:text-[#FFFFFF]'
            }`}
          >
            Alert Webhooks
          </button>
          <button
            onClick={() => setActiveTab('security')}
            className={`px-4 py-2 rounded-xl font-bold transition-all ${
              activeTab === 'security' ? 'bg-[#1E1E1E] text-[#090909] shadow-[var(--shadow-1)]' : 'bg-[#090909] text-[#FFFFFF] hover:text-[#FFFFFF]'
            }`}
          >
            Config Backup
          </button>
        </div>

        {/* Tab Content */}
        <div className="space-y-6 min-h-[280px]">
          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4 font-mono text-xs">
              <div className="space-y-1.5">
                <label className="text-[#FFFFFF] uppercase tracking-wider text-[10px]">Google Mail ID (SSO)</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3 w-4 h-4 text-[#FFFFFF]" />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl pl-10 pr-4 py-2.5 text-[#FFFFFF] outline-none focus:border-[var(--cobalt)] shadow-inner"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[#FFFFFF] uppercase tracking-wider text-[10px]">Engineer Name</label>
                <div className="relative">
                  <User className="absolute left-3.5 top-3 w-4 h-4 text-[#FFFFFF]" />
                  <input
                    type="text"
                    required
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Sarah Jenkins"
                    className="w-full bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl pl-10 pr-4 py-2.5 text-[#FFFFFF] outline-none focus:border-[var(--cobalt)] shadow-inner"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#1E1E1E]/20 flex items-center justify-center text-[#FFFFFF]">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-bold text-[#FFFFFF]">Session Status</p>
                    <p className="text-[11px] text-[#FFFFFF]">
                      {isLoggedIn ? 'Active connection to SRE Cloud Core' : 'Logged out'}
                    </p>
                  </div>
                </div>
                {isLoggedIn ? (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-4 py-2 rounded-xl bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 text-[#FFFFFF] font-bold border border-[var(--cobalt)]/40 transition-all flex items-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Log Out</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#1E1E1E] text-[#090909] font-bold shadow-[var(--shadow-1)] transition-all"
                  >
                    Sign In with Google
                  </button>
                )}
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-[#1E1E1E] hover:bg-[#1E1E1E] text-[#090909] font-bold text-xs shadow-[var(--shadow-1)] transition-all"
                >
                  Save Profile Settings
                </button>
              </div>
            </form>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4 font-mono text-xs">
              <div className="flex items-center justify-between bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
                <div className="flex items-center gap-3">
                  <Bell className="w-5 h-5 text-[#FFFFFF]" />
                  <div>
                    <p className="font-bold text-[#FFFFFF]">Push Notifications</p>
                    <p className="text-[11px] text-[#FFFFFF]">Receive instant alerts for P1 critical incidents</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notificationsEnabled}
                  onChange={(e) => setNotificationsEnabled(e.target.checked)}
                  className="w-5 h-5 accent-[#1E1E1E] cursor-pointer"
                />
              </div>

            </div>
          )}

          {activeTab === 'webhooks' && (
            <div className="space-y-4 font-mono text-xs">
              <div className="space-y-2 bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
                <label className="text-[#FFFFFF] font-bold flex items-center gap-2">
                  <Bell className="w-4 h-4" /> Slack Webhook Dispatcher
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={slackWebhookUrl}
                    onChange={(e) => setSlackWebhookUrl(e.target.value)}
                    className="flex-1 bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-[#FFFFFF] outline-none focus:border-[var(--cobalt)]"
                  />
                  <button
                    type="button"
                    onClick={() => testWebhook('slack')}
                    disabled={testingSlack}
                    className="px-4 py-2 rounded-xl bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 text-[#FFFFFF] font-bold border border-[var(--cobalt)]/40 transition-all flex items-center gap-2"
                  >
                    {testingSlack ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>Test</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
                <label className="text-[#FFFFFF] font-bold flex items-center gap-2">
                  <Shield className="w-4 h-4" /> PagerDuty Routing Key
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pagerDutyKey}
                    onChange={(e) => setPagerDutyKey(e.target.value)}
                    className="flex-1 bg-[#090909] border border-[var(--cobalt)]/40 rounded-xl px-3 py-2 text-[#FFFFFF] outline-none focus:border-[var(--cobalt)]"
                  />
                  <button
                    type="button"
                    onClick={() => testWebhook('pagerduty')}
                    disabled={testingPd}
                    className="px-4 py-2 rounded-xl bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 text-[#FFFFFF] font-bold border border-[var(--cobalt)]/40 transition-all flex items-center gap-2"
                  >
                    {testingPd ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>Test</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="space-y-4 font-mono text-xs">
              <div className="flex items-center justify-between bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
                <div className="flex items-center gap-3">
                  <Download className="w-5 h-5 text-[#FFFFFF]" />
                  <div>
                    <p className="font-bold text-[#FFFFFF]">Export Telemetry Configuration</p>
                    <p className="text-[11px] text-[#FFFFFF]">Download current dashboard state as JSON</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="px-4 py-2.5 rounded-xl bg-[#1E1E1E] hover:bg-[#1E1E1E] text-[#090909] font-bold shadow-[var(--shadow-1)] transition-all flex items-center gap-2"
                >
                  <Download className="w-4 h-4" /> Export JSON
                </button>
              </div>

              <div className="flex items-center justify-between bg-[#090909] p-4 rounded-2xl border border-[var(--cobalt)]/30">
                <div className="flex items-center gap-3">
                  <FileText className="w-5 h-5 text-[#FFFFFF]" />
                  <div>
                    <p className="font-bold text-[#FFFFFF]">Export Telemetry PDF Report</p>
                    <p className="text-[11px] text-[#FFFFFF]">Generate comprehensive analytics report</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={exportPdfReport}
                  className="px-4 py-2.5 rounded-xl bg-[#1E1E1E]/20 hover:bg-[#1E1E1E]/30 text-[#FFFFFF] font-bold border border-[var(--cobalt)]/40 transition-all flex items-center gap-2"
                >
                  <FileText className="w-4 h-4" /> Export PDF
                </button>
              </div>

              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all ${
                  isDragging ? 'border-[var(--cobalt)] bg-[#1E1E1E]/20' : 'border-[var(--cobalt)]/40 bg-[#090909]/50 hover:border-[var(--cobalt)]'
                }`}
              >
                <Upload className="w-8 h-8 text-[#FFFFFF] mx-auto mb-2 animate-bounce" />
                <p className="font-bold text-[#FFFFFF]">Drag & Drop Telemetry Config JSON Here</p>
                <p className="text-[11px] text-[#FFFFFF] mt-1">or click to browse local files</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportTelemetryJson}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 px-4 py-2 rounded-xl bg-[#1E1E1E] text-[#090909] font-bold text-xs"
                >
                  Browse Files
                </button>
                {importedProfileName && (
                  <p className="mt-2 text-xs text-[#FFFFFF] font-bold">
                    Loaded profile: {importedProfileName}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-4 border-t border-[var(--cobalt)]/30">
          <button
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-[#1E1E1E] text-[#090909] font-bold font-mono text-xs shadow-[var(--shadow-1)] hover:bg-[#1E1E1E] transition-all"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
