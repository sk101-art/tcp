/* Chat composer: dark high-contrast input, centered light-peach text, and warm-peach primary Send action. */
import React, { useState } from 'react';
import { Plus, Mic, Send, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';

interface ChatInputBarProps {
  onSendMessage: (text: string, attachment?: any) => void;
  disabled: boolean;
}

export const ChatInputBar: React.FC<ChatInputBarProps> = ({ onSendMessage, disabled }) => {
  const [inputText, setInputText] = useState('');
  const [attachedFile, setAttachedFile] = useState<any | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!inputText.trim() && !attachedFile) || disabled) return;
    const formattedAttachments = attachedFile ? [{ name: attachedFile, type: 'log', size: '128 KB' }] : undefined;
    onSendMessage(inputText, formattedAttachments);
    setInputText('');
    setAttachedFile(null);
  };

  const handleFileUpload = () => {
    const sampleFiles = ['k8s_cluster_metrics.json', 'ingress_error_trace.log', 'database_slow_query.sql', 'auth_service_dump.log'];
    const randomFile = sampleFiles[Math.floor(Math.random() * sampleFiles.length)];
    setAttachedFile(randomFile);
    toast.success(`Attached telemetry artifact: ${randomFile}`);
  };

  const toggleVoiceRecording = () => {
    if (!isRecording) {
      setIsRecording(true);
      toast.info('Voice input active. Speak your SRE query...');
      setTimeout(() => {
        setIsRecording(false);
        setInputText('Analyze memory usage on auth-service-v2 and check pod replica counts.');
        toast.success('Voice audio transcribed successfully.');
      }, 3000);
    } else {
      setIsRecording(false);
    }
  };

  return (
    <div className="pt-4">
      <form onSubmit={handleSubmit} className="chat-composer glass-panel rounded-3xl border border-[#00E5FF]/60 bg-[#090909]/95 p-3 shadow-[0_0_30px_rgba(255,255,255,0.15)] space-y-2">
        {attachedFile && (
          <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#1E1E1E]/15 border border-[#00E5FF]/30 text-xs font-mono text-[#FFFFFF]">
            <div className="flex items-center gap-2">
              <Paperclip className="w-3.5 h-3.5" />
              <span>{attachedFile}</span>
            </div>
            <button
              type="button"
              onClick={() => setAttachedFile(null)}
              className="hover:text-[#FFFFFF] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

          <div className="flex h-12 items-center gap-3">
          <button
            type="button"
            onClick={handleFileUpload}
            title="Attach telemetry log or snapshot"
            className="w-10 h-10 rounded-2xl bg-[#1E1E1E]/15 hover:bg-[#1E1E1E]/25 text-[#FFFFFF] border border-[#00E5FF]/30 flex items-center justify-center transition-all shadow-[0_0_10px_rgba(255,255,255,0.2)]"
          >
            <Plus className="w-5 h-5" />
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={disabled}
            placeholder={isRecording ? "Listening to your voice..." : "Ask SRE AI about cluster telemetry, logs, or auto-remediation..."}
            className="h-12 min-w-0 flex-1 rounded-xl border border-[#00E5FF]/55 !bg-[#090909] px-4 py-0 font-mono text-xs leading-[3rem] !text-[#FFFFFF] outline-none placeholder:!text-[#FFFFFF] placeholder:opacity-75 focus:border-[#FFFFFF] focus:ring-2 focus:ring-[#00E5FF]/50"
          />

          <button
            type="button"
            onClick={toggleVoiceRecording}
            title="Voice input"
            className={`w-10 h-10 rounded-2xl border flex items-center justify-center transition-all ${
              isRecording
                ? 'bg-[#1E1E1E]/30 text-[#FFFFFF] border-[#00E5FF] animate-pulse'
                : 'bg-[#1E1E1E]/15 hover:bg-[#1E1E1E]/25 text-[#FFFFFF] border-[#00E5FF]/30 shadow-[0_0_10px_rgba(255,255,255,0.2)]'
            }`}
          >
            <Mic className="w-5 h-5" />
          </button>

          <button
            type="submit"
            disabled={disabled || (!inputText.trim() && !attachedFile)}
            className="flex h-11 shrink-0 items-center gap-2 rounded-2xl border border-[#00E5FF] bg-[#FFFFFF] px-5 font-mono text-xs font-bold text-[#090909] shadow-[0_0_20px_rgba(0,229,255,0.5)] transition-colors hover:bg-[#FFFFFF] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>Send</span>
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
