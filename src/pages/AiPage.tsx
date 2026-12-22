import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChatCircleDots,
  CheckCircle,
  ClockCounterClockwise,
  PaperPlaneTilt,
  Plus,
  Sparkle,
  Trash,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api.ts';
import type { PageId, UserProfile } from '../types/pkall.ts';
import { PkAiLogo, PkBrandLogo } from '../components/PkAiLogo.tsx';
import {
  clearUserHistory,
  deleteConversation,
  listConversations,
  saveConversation,
  type KeinConversationRecord,
  type KeinStoredMessage,
} from '../utils/keinAiStorage.ts';

interface AiPageProps {
  user: UserProfile;
  onNavigate: (page: PageId) => void;
  onOpenPremium: () => void;
}

type AiTab = 'chat' | 'history';

const QUICK_PROMPTS = [
  'Analyze this task step by step and give me a clear action plan',
  'Recommend trending Agasobanuyekeinnow and sci-fi movies to watch tonight',
  'Write a viral 15-second vertical Reel script with sound cue',
  'Help me outline a music track chorus and hook in Afrobeats style',
];

function makeWelcomeMessage(username: string): KeinStoredMessage {
  return {
    id: 'ai-welcome',
    role: 'assistant',
    text: `Hello ${username}! I am Kein AI on PK All. Ask me anything in text or voice — movies, Agasobanuyekeinnow, music ideas, coding, math, writing, or step-by-step plans.`,
    createdAt: Date.now(),
  };
}

function makeConversationId(): string {
  return `conv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AiPage({ user, onNavigate }: AiPageProps) {
  const [activeTab, setActiveTab] = useState<AiTab>('chat');
  const [conversations, setConversations] = useState<KeinConversationRecord[]>([]);
  const [conversationId, setConversationId] = useState<string>(makeConversationId);
  const [messages, setMessages] = useState<KeinStoredMessage[]>([
    makeWelcomeMessage(user.username),
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? '' : prev));
    }, 3200);
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const list = await listConversations(user.id);
      setConversations(list);
    } catch {
      // Ignore storage read issues
    }
  }, [user.id]);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const startNewChat = () => {
    setConversationId(makeConversationId());
    setMessages([makeWelcomeMessage(user.username)]);
    setInput('');
    setError('');
    setActiveTab('chat');
  };

  const openConversation = (conv: KeinConversationRecord) => {
    setConversationId(conv.id);
    setMessages(
      conv.messages.length > 0 ? conv.messages : [makeWelcomeMessage(user.username)]
    );
    setError('');
    setActiveTab('chat');
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConversation(id);
      if (id === conversationId) {
        startNewChat();
      }
      await refreshHistory();
      showToast('Conversation deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete chat.');
    }
  };

  const handleClearAllHistory = async () => {
    try {
      await clearUserHistory(user.id);
      setConfirmClearHistory(false);
      startNewChat();
      await refreshHistory();
      showToast('Chat history cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear history.');
    }
  };

  const sendPrompt = async (rawPrompt: string) => {
    const cleanPrompt = rawPrompt.trim();
    if (!cleanPrompt || loading) return;

    setError('');
    const userMsg: KeinStoredMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: cleanPrompt,
      createdAt: Date.now(),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const historyPayload = nextMessages
        .filter((m) => m.id !== 'ai-welcome')
        .slice(-8)
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await apiFetch<{ reply: string }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          prompt: cleanPrompt,
          history: historyPayload,
        }),
      });

      const assistantMsg: KeinStoredMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        createdAt: Date.now(),
      };
      const finalMessages = [...nextMessages, assistantMsg];
      setMessages(finalMessages);

      const firstUserText =
        finalMessages.find((m) => m.role === 'user')?.text || cleanPrompt;
      const title = firstUserText.slice(0, 56);
      const storedMessages = finalMessages.filter((m) => m.id !== 'ai-welcome');
      const record: KeinConversationRecord = {
        id: conversationId,
        userId: user.id,
        title,
        messages: storedMessages,
        sizeBytes: new Blob([JSON.stringify(storedMessages)]).size,
        updatedAt: Date.now(),
      };
      await saveConversation(record).catch(() => undefined);
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kein AI is temporarily unavailable.');
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setError('Voice input is not supported in this browser.');
      return;
    }

    try {
      const recog = new SpeechCtor();
      recog.lang = 'en-US';
      recog.interimResults = false;
      recog.maxAlternatives = 1;
      setListening(true);
      recog.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recog.onerror = () => setListening(false);
      recog.onend = () => setListening(false);
      recog.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#050806] pb-24">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/95 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-4 py-2.5 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                aria-label="Back to Home"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
              >
                <ArrowLeft size={16} weight="bold" />
              </button>
              <PkBrandLogo
                className="h-8 w-8 rounded-lg border border-[#00FF66]/80 shadow-md shadow-[#00FF66]/20"
                svgClassName="h-6 w-6"
              />
              <div className="flex items-center gap-1.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 text-[#00FF66]">
                  <PkAiLogo size={16} />
                </span>
                <h1 className="font-display text-sm font-extrabold text-white sm:text-base">
                  Kein <span className="pk-keyword-gradient">AI</span>
                </h1>
              </div>
            </div>

            <button
              type="button"
              onClick={startNewChat}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
            >
              <Plus size={14} weight="bold" />
              <span>New Chat</span>
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {(
              [
                { id: 'chat', label: 'Chat', icon: ChatCircleDots },
                { id: 'history', label: `History (${conversations.length})`, icon: ClockCounterClockwise },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                      : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/40 hover:text-white'
                  }`}
                >
                  <Icon size={15} weight={active ? 'fill' : 'duotone'} />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 pt-4 sm:px-6">
        {notice ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-2 text-xs text-[#00FF66]">
            <CheckCircle size={15} weight="fill" className="shrink-0" />
            <span>{notice}</span>
          </div>
        ) : null}

        {error ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Dismiss error"
              className="rounded-lg p-1 hover:bg-red-500/20"
            >
              <X size={13} />
            </button>
          </div>
        ) : null}

        {activeTab === 'chat' ? (
          <div className="flex flex-1 flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendPrompt(q)}
                    className="flex items-center gap-1.5 rounded-xl border border-[#00FF66]/25 bg-[#0B110D] px-3 py-2 text-left text-[11px] text-neutral-200 transition-colors hover:border-[#00FF66]"
                  >
                    <Sparkle size={13} weight="duotone" className="shrink-0 text-[#00FF66]" />
                    <span>{q}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed sm:max-w-[80%] sm:text-[13px] ${
                        msg.role === 'user'
                          ? 'bg-[#00FF66] font-medium text-[#050806]'
                          : 'border border-white/10 bg-[#0B110D] text-neutral-100'
                      }`}
                    >
                      {msg.text}
                    </div>
                    {msg.role === 'assistant' ? (
                      <span className="mt-1 px-1 text-[10px] text-neutral-500">Kein AI</span>
                    ) : null}
                  </div>
                ))}

                {loading ? (
                  <div className="flex justify-start">
                    <div className="flex items-center gap-2.5 rounded-2xl border border-[#00FF66]/30 bg-[#0B110D] px-4 py-3 text-xs text-[#00FF66]">
                      <span className="font-semibold text-neutral-200">Kein AI is thinking</span>
                      <span className="flex items-center gap-1.5" aria-label="Thinking">
                        <span
                          className="animate-ai-dot h-2 w-2 rounded-full bg-[#00FF66]"
                          style={{ animationDelay: '0ms' }}
                        />
                        <span
                          className="animate-ai-dot h-2 w-2 rounded-full bg-[#00FF66]"
                          style={{ animationDelay: '180ms' }}
                        />
                        <span
                          className="animate-ai-dot h-2 w-2 rounded-full bg-[#00FF66]"
                          style={{ animationDelay: '360ms' }}
                        />
                      </span>
                    </div>
                  </div>
                ) : null}
                <div ref={messagesEndRef} />
              </div>
            </div>

            <div className="sticky bottom-20 rounded-2xl border border-[#00FF66]/30 bg-[#0B110D]/95 p-2.5 backdrop-blur-md">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendPrompt(input);
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  aria-label={listening ? 'Stop voice input' : 'Speak with Voice Mic'}
                  title={listening ? 'Listening — tap to speak' : 'Voice Mic'}
                  className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all duration-200 ${
                    listening
                      ? 'border-[#00FF66] bg-[#00FF66] text-[#050806] shadow-[0_0_18px_rgba(0,255,102,0.75)] scale-105'
                      : 'border-[#00FF66]/50 bg-gradient-to-br from-[#0F2B19] to-[#050806] text-[#00FF66] shadow-[0_0_10px_rgba(0,255,102,0.18)] hover:border-[#00FF66] hover:shadow-[0_0_14px_rgba(0,255,102,0.38)]'
                  }`}
                >
                  {listening ? (
                    <span className="pointer-events-none absolute -inset-1 rounded-full border border-[#00FF66]/60 animate-ping" />
                  ) : null}
                  {listening ? (
                    <span className="flex items-center justify-center gap-[2.5px]" aria-hidden="true">
                      <span className="h-2.5 w-[2.5px] rounded-full bg-[#050806] animate-pulse" />
                      <span className="h-4 w-[2.5px] rounded-full bg-[#050806]" />
                      <span className="h-3 w-[2.5px] rounded-full bg-[#050806] animate-pulse" />
                    </span>
                  ) : (
                    <svg
                      viewBox="0 0 24 24"
                      className="h-5 w-5"
                      fill="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="9"
                        y="3"
                        width="6"
                        height="10.5"
                        rx="3"
                        fill="currentColor"
                      />
                      <path
                        d="M5.75 10.75a6.25 6.25 0 0 0 12.5 0"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                      />
                      <path
                        d="M12 17v3.25M8.75 20.25h6.5"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                </button>
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={listening ? 'Listening to your voice...' : 'Ask Kein AI anything...'}
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#050806] px-3 py-2.5 text-xs text-white outline-none focus:border-[#00FF66]"
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  aria-label="Send message to Kein AI"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00FF66] text-[#050806] transition-transform hover:bg-[#00E676] active:scale-95 disabled:opacity-50"
                >
                  <PaperPlaneTilt size={18} weight="fill" />
                </button>
              </form>
            </div>
          </div>
        ) : (
          <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0B110D] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold text-white sm:text-base">
                  Conversation History
                </h2>
                <p className="text-[11px] text-neutral-400">
                  Saved text chats on this device.
                </p>
              </div>
              {conversations.length > 0 ? (
                confirmClearHistory ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleClearAllHistory()}
                      className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Confirm Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-neutral-300"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20"
                  >
                    <Trash size={13} />
                    <span>Clear All</span>
                  </button>
                )
              ) : null}
            </div>

            {conversations.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#050806] p-8 text-center text-xs text-neutral-400">
                No conversations saved yet. Start chatting in the Chat tab.
              </div>
            ) : (
              <div className="space-y-2">
                {conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#050806] px-3 py-2.5 hover:border-[#00FF66]/40"
                  >
                    <button
                      type="button"
                      onClick={() => openConversation(conv)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate text-xs font-bold text-white">{conv.title}</p>
                      <p className="mt-0.5 text-[10px] text-neutral-400">
                        {conv.messages.length} messages · {formatDateTime(conv.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(conv.id)}
                      aria-label={`Delete ${conv.title}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-neutral-400 hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
