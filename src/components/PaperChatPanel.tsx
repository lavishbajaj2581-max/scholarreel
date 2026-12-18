import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Clock,
  Loader2,
  MessageSquareText,
  Send,
  Sparkles,
} from 'lucide-react';
import type { ExplanationDepth, FeedItem } from '../types/scholar';
import type { DomainTheme } from '../lib/domainThemes';
import { formatFriendlyAiError, isQuotaMessage } from '../lib/aiErrors';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citedChapters?: string[];
  grounded?: boolean;
}

interface PaperChatPanelProps {
  item: FeedItem;
  depth: ExplanationDepth;
  theme: DomainTheme;
  onJumpToChapterLabel?: (chapterLabel: string) => void;
}

const STARTER_PROMPTS = [
  'What problem does this paper solve?',
  'What are the key quantitative results?',
  'What are the main limitations?',
];

export const PaperChatPanel: React.FC<PaperChatPanelProps> = ({
  item,
  depth,
  theme,
  onJumpToChapterLabel,
}) => {
  const { paper, reel } = item;
  const [messagesByPaper, setMessagesByPaper] = useState<Record<string, ChatMessage[]>>({});
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const messages = messagesByPaper[paper.id] ?? [];

  useEffect(() => {
    setErrorMsg(null);
  }, [paper.id]);

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    setMessagesByPaper((prev) => ({
      ...prev,
      [paper.id]: [...(prev[paper.id] ?? []), userMsg],
    }));
    setQuestion('');
    setErrorMsg(null);
    setLoading(true);

    try {
      const response = await fetch('/api/chat-paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          depth,
          paperContext: {
            title: paper.title,
            authors: paper.authors,
            venue: paper.venue,
            year: paper.year,
            doi: paper.doi,
            hookLine: reel.hookLine,
            summaries: reel.summaries,
            scenes: reel.scenes.map((s) => ({
              chapterLabel: s.chapterLabel,
              headline: s.headline,
              subtext: s.subtext,
              narration: s.narration,
            })),
            glossary: reel.glossary.map((g) => ({
              term: g.term,
              definition: g.definition,
            })),
          },
        }),
      });

      const data = (await response.json()) as {
        answer?: string;
        citedChapters?: string[];
        grounded?: boolean;
        error?: string;
      };

      if (!response.ok || !data.answer) {
        throw new Error(data.error || 'Unable to answer question right now.');
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.answer,
        citedChapters: data.citedChapters ?? [],
        grounded: data.grounded,
      };

      setMessagesByPaper((prev) => ({
        ...prev,
        [paper.id]: [...(prev[paper.id] ?? []), assistantMsg],
      }));
    } catch (err) {
      setErrorMsg(formatFriendlyAiError(err, 'Paper Q&A failed.'));
    } finally {
      setLoading(false);
    }
  };

  const depthLabel =
    depth === 'eli5' ? 'ELI5' : depth === 'scholarly' ? 'Scholarly' : 'Practitioner';

  return (
    <div className="flex flex-col gap-3" data-testid="paper-chat-panel">
      <div
        className="rounded-2xl border border-[#181C3A]/12 p-3 flex items-center justify-between gap-2 text-[11px]"
        style={{ backgroundColor: theme.softSurface }}
      >
        <div className="flex items-center gap-1.5 font-semibold text-[#181C3A]">
          <BookOpenCheck className="w-3.5 h-3.5 shrink-0" style={{ color: theme.primary }} />
          <span>Strictly Grounded Q&amp;A</span>
        </div>
        <span
          className="px-2 py-0.5 rounded-md bg-white border font-mono font-semibold text-[10px]"
          style={{ borderColor: theme.badgeBorder, color: theme.primary }}
        >
          Depth: {depthLabel}
        </span>
      </div>

      {/* Starter suggestions when chat is empty */}
      {messages.length === 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-medium text-[#181C3A]/65 flex items-center gap-1">
            <Sparkles className="w-3 h-3" style={{ color: theme.primary }} />
            Ask anything covered in this paper&apos;s reel &amp; glossary:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => void submitQuestion(prompt)}
                className="text-left text-[11px] font-medium px-2.5 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-[#181C3A] transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Message Thread */}
      <div
        aria-live="polite"
        className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-2xl p-3 text-xs leading-relaxed ${
              msg.role === 'user'
                ? 'bg-[#181C3A] text-white ml-6'
                : 'bg-[#F7F4ED] border border-[#181C3A]/15 text-[#181C3A] mr-2 space-y-2'
            }`}
          >
            {msg.role === 'assistant' && msg.grounded === false && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF7ED] border border-[#F97316]/40 text-[10px] font-mono font-semibold text-[#9A3412]">
                <AlertCircle className="w-3 h-3" />
                Outside paper scope
              </div>
            )}
            <p className="whitespace-pre-wrap">{msg.text}</p>
            {msg.role === 'assistant' && msg.citedChapters && msg.citedChapters.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1 border-t border-[#181C3A]/10">
                {msg.citedChapters.map((label) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => onJumpToChapterLabel?.(label)}
                    className="px-2 py-0.5 rounded-md bg-white border border-[#181C3A]/15 text-[10px] font-mono font-semibold hover:border-[#4F46E5]"
                    style={{ color: theme.primary }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="rounded-2xl p-3 bg-[#F7F4ED] border border-[#181C3A]/12 text-xs text-[#181C3A]/70 flex items-center gap-2 mr-4">
            <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: theme.primary }} />
            Checking paper scenes &amp; glossary...
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className={`rounded-xl p-2.5 text-[11px] font-medium flex items-start gap-2 ${
            isQuotaMessage(errorMsg)
              ? 'bg-[#FFF7ED] border border-[#F97316]/40 text-[#9A3412]'
              : 'bg-[#FFF1F2] border border-[#F43F5E]/40 text-[#BE123C]'
          }`}
        >
          <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Question Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex items-center gap-2 pt-1"
      >
        <label htmlFor={`chat-input-${paper.id}`} className="sr-only">
          Ask a question about this research paper
        </label>
        <div className="relative flex-1">
          <MessageSquareText className="w-3.5 h-3.5 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id={`chat-input-${paper.id}`}
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question grounded in this paper..."
            disabled={loading}
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-[#181C3A]/18 text-xs text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5]"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Send paper question"
          style={{ backgroundColor: theme.primary }}
          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          Ask
        </button>
      </form>
    </div>
  );
};
