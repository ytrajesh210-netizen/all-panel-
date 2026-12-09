import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Eraser, Send, Sparkles, X } from 'lucide-react';
import { ChatMessage } from '../types';

const QUICK_PROMPTS = [
  "Summarize today's focus plan",
  'Give me a 2048 strategy tip',
  'Explain quantum computing simply',
  'Draft a concise meeting follow-up',
];

export const AiChatView: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isLoading]);

  const sendMessage = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || isLoading) return;

    const priorHistory = messages.map((m) => ({ role: m.role, text: m.text }));
    const userMsg: ChatMessage = {
      id: `${Date.now()}_u`,
      role: 'user',
      text: prompt,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: priorHistory,
          message: prompt,
        }),
      });

      const payload = (await response.json()) as { text?: string; error?: string };

      if (!response.ok || !payload.text) {
        throw new Error(payload.error || `Request failed (${response.status})`);
      }

      const aiMsg: ChatMessage = {
        id: `${Date.now()}_m`,
        role: 'model',
        text: payload.text,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Gemini right now.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 shrink-0">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            AI Chat
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Gemini 2.5 Flash
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setMessages([]);
            setError(null);
          }}
          disabled={messages.length === 0 && !error}
          className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default"
        >
          <Eraser className="w-4 h-4" />
          Clear Chat
        </button>
      </div>

      <div className="px-4 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={isLoading}
            onClick={() => void sendMessage(prompt)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#171E2C] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {error && (
        <div className="mx-4 my-1.5 px-3.5 py-2.5 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 flex items-center gap-2.5 shrink-0">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="text-xs flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.length === 0 && !isLoading ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6">
            <div className="w-14 h-14 rounded-2xl bg-[#DCE6FF] dark:bg-[#153E99] text-[#1A56DB] dark:text-[#DCE6FF] flex items-center justify-center mb-3">
              <Sparkles className="w-6 h-6" />
            </div>
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ask Gemini anything
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Tap a quick prompt above or write a message below to start chatting.
            </p>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const timeStr = new Date(msg.timestamp).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              });

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-[#1A56DB] text-white rounded-2xl rounded-br-sm'
                        : 'bg-[#EDF1F7] dark:bg-[#212B3D] text-slate-900 dark:text-slate-100 rounded-2xl rounded-bl-sm'
                    }`}
                  >
                    <div>{msg.text}</div>
                    <div
                      className={`text-[10px] mt-1 tabular-nums ${
                        isUser
                          ? 'text-blue-100/80'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {timeStr}
                    </div>
                  </div>
                </div>
              );
            })}

            {isLoading && (
              <div className="flex justify-start">
                <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-[#EDF1F7] dark:bg-[#212B3D] text-slate-600 dark:text-slate-300 text-xs flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-[#1A56DB] dark:border-[#93B4FF] border-t-transparent animate-spin" />
                  Thinking...
                </div>
              </div>
            )}
          </>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#171E2C] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message Gemini 2.5 Flash..."
          className="flex-1 min-h-[44px] px-4 rounded-full bg-slate-100 dark:bg-[#0F141E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1A56DB]"
        />
        <button
          type="submit"
          disabled={!input.trim() || isLoading}
          className="min-w-[44px] min-h-[44px] rounded-full bg-[#1A56DB] hover:bg-[#1648B8] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-default"
          aria-label="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
