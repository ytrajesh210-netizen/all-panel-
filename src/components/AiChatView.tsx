import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Headset,
  MessageSquare,
  Search,
  Send,
  X,
} from 'lucide-react';
import { ChatMessage, MexiLiveAppContext } from '../types';
import { tryBuildInstantAppReply } from '../utils/mexiSupportKnowledge';

const CHAT_STORAGE_KEY = 'mexi_support_chat_v1';

const QUICK_PROMPTS = [
  'Which apps are in Apps Hub?',
  'What is my access & passcode status?',
  'How does DK Official Feed work?',
  'Chess rules & my wins',
];

function loadSavedMessages(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface AiChatViewProps {
  appContext?: MexiLiveAppContext;
}

export const AiChatView: React.FC<AiChatViewProps> = ({ appContext }) => {
  const [activeThread, setActiveThread] = useState<'hub' | 'support'>('support');
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedMessages());
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-50)));
    } catch {
      // Ignore storage quota issues
    }
  }, [messages]);

  useEffect(() => {
    if (activeThread === 'support') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeThread, messages.length, isLoading]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingMessages = useMemo(() => {
    if (!normalizedQuery) return [];
    return messages
      .filter((msg) => msg.text.toLowerCase().includes(normalizedQuery))
      .slice(-10)
      .reverse();
  }, [messages, normalizedQuery]);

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

    // Sub-1-second live-synced answer for in-app questions
    const instantReply = tryBuildInstantAppReply(prompt, appContext);
    if (instantReply) {
      setIsLoading(true);
      window.setTimeout(() => {
        const aiMsg: ChatMessage = {
          id: `${Date.now()}_m`,
          role: 'model',
          text: instantReply,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, aiMsg]);
        setIsLoading(false);
      }, 180);
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history: priorHistory,
          message: prompt,
          appContext,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('General AI chat requires the live Mexi server backend.');
      }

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
      const msg = err instanceof Error ? err.message : 'Unable to reach AI Assistant right now.';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  if (activeThread === 'support') {
    return (
      <div className="flex flex-col h-full bg-[#F6F7FB] dark:bg-[#0A0C10]">
        <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2.5 border-b border-slate-200/80 dark:border-[#1E2638] bg-white/90 dark:bg-[#111622]/90 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setActiveThread('hub')}
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Back to Chat Hub"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="w-9 h-9 rounded-full border-2 border-[#0EA5E9] bg-[#0EA5E9]/10 text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
              <Headset className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  Mexi Official Support
                </span>
                <BadgeCheck className="w-4 h-4 text-[#0EA5E9] shrink-0" />
              </div>
            </div>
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
            Clear
          </button>
        </div>

        <div className="px-4 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={isLoading}
              onClick={() => void sendMessage(prompt)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#242C3D] bg-white dark:bg-[#14171F] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1B2230] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
              <div className="w-14 h-14 rounded-full border-2 border-[#0EA5E9] bg-[#0EA5E9]/10 text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center mb-3">
                <Headset className="w-6 h-6" />
              </div>
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                How can we help today?
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                Ask any question about Mexi or tap a quick topic above to start chatting.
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
                          ? 'bg-[#0EA5E9] text-white rounded-2xl rounded-br-sm'
                          : 'bg-white dark:bg-[#161D2D] border border-slate-200/80 dark:border-[#242C3D] text-slate-900 dark:text-slate-100 rounded-2xl rounded-bl-sm'
                      }`}
                    >
                      <div>{msg.text}</div>
                      <div
                        className={`text-[10px] mt-1 tabular-nums ${
                          isUser ? 'text-sky-100/85' : 'text-slate-500 dark:text-slate-400'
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
                  <div className="px-4 py-3 rounded-2xl rounded-bl-sm bg-white dark:bg-[#161D2D] border border-slate-200/80 dark:border-[#242C3D] text-slate-600 dark:text-slate-300 text-xs flex items-center gap-2">
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#0EA5E9] border-t-transparent animate-spin" />
                    Typing response...
                  </div>
                </div>
              )}
            </>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-slate-200/80 dark:border-[#1E2638] bg-white dark:bg-[#111622] flex items-center gap-2 shrink-0"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Write a message to support..."
            className="flex-1 min-h-[44px] px-4 rounded-full bg-slate-100 dark:bg-[#0A0C10] border border-slate-200 dark:border-[#242C3D] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#0EA5E9] hover:bg-[#0284C7] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:cursor-default"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[#F6F7FB] dark:bg-[#0A0C10]">
      <div className="px-4 pt-4 pb-3 shrink-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white text-center">
          Chat Hub
        </h2>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6 space-y-4">
        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages or find users by username..."
            className="w-full min-h-[46px] pl-10 pr-9 rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#242C3D] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Featured Official Support Card */}
        <button
          type="button"
          onClick={() => setActiveThread('support')}
          className="w-full rounded-2xl p-4 flex items-center gap-3.5 text-left transition-colors cursor-pointer bg-gradient-to-r from-[#EEF6FF] to-[#F5F9FF] dark:from-[#121C36] dark:via-[#142240] dark:to-[#111B33] border border-[#BFDBFE] dark:border-[#223B6B] hover:border-[#38BDF8] dark:hover:border-[#0EA5E9]/70"
        >
          <div className="w-12 h-12 rounded-full border-2 border-[#0EA5E9] bg-[#0EA5E9]/10 text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
            <Headset className="w-6 h-6" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                Mexi Official Support
              </span>
              <BadgeCheck className="w-4 h-4 text-[#0EA5E9] shrink-0" />
            </div>
            <div className="text-xs font-medium text-[#0284C7] dark:text-[#22D3EE] mt-0.5 truncate">
              24/7 Dedicated Support &amp; Assistance
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Online · Instant responses for help &amp; questions
            </div>
          </div>

          <ChevronRight className="w-5 h-5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
        </button>

        {/* Community & Direct Messages Section */}
        <div className="pt-2 space-y-4">
          <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-500 dark:text-slate-400">
            COMMUNITY &amp; DIRECT MESSAGES
          </div>

          {normalizedQuery ? (
            matchingMessages.length === 0 ? (
              <div className="py-12 flex flex-col items-center justify-center text-center">
                <div className="w-14 h-14 rounded-full bg-slate-200/80 dark:bg-[#19202E] flex items-center justify-center text-slate-500 dark:text-slate-400">
                  <Search className="w-6 h-6" />
                </div>
                <div className="mt-3.5 text-sm font-bold text-slate-900 dark:text-white">
                  No matching messages
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
                  No conversations match &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {matchingMessages.map((msg) => (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => setActiveThread('support')}
                    className="w-full rounded-2xl bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#242C3D] px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:border-[#0EA5E9]/60 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Mexi Official Support
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {msg.text}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <div className="w-14 h-14 rounded-full bg-slate-200/80 dark:bg-[#19202E] flex items-center justify-center text-slate-500 dark:text-slate-400">
                <MessageSquare className="w-6 h-6" />
              </div>
              <div className="mt-3.5 text-sm font-bold text-slate-900 dark:text-white">
                No direct chats yet
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-[260px]">
                Direct messages with users will appear here.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
