import React, { useEffect, useRef, useState } from 'react';
import { Clock, Loader2, Search, Sparkles, X } from 'lucide-react';
import { formatFriendlyAiError, isQuotaMessage } from '../lib/aiErrors';

interface InterestsBarProps {
  onGenerateTopicReel: (topic: string) => Promise<void>;
  generatingTopic: string | null;
  generationStep?: string | null;
  generationError?: string | null;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  searchPlaceholder?: string;
  generatePlaceholder?: string;
  defaultGenerateTopic?: string;
  prefillTopic?: { text: string; nonce: number } | null;
  onConsumePrefillTopic?: () => void;
  rightSlot?: React.ReactNode;
}

export const InterestsBar: React.FC<InterestsBarProps> = ({
  onGenerateTopicReel,
  generatingTopic,
  generationStep = null,
  generationError = null,
  searchQuery = '',
  onSearchChange,
  searchPlaceholder = 'Search existing reels by topic, title, field, or author...',
  generatePlaceholder = 'Topic (e.g. Quantum Sensors)',
  defaultGenerateTopic = 'LLM Agents',
  prefillTopic = null,
  onConsumePrefillTopic,
  rightSlot,
}) => {
  const [customGenQuery, setCustomGenQuery] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const genInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!prefillTopic) return;
    setCustomGenQuery(prefillTopic.text);
    setLocalError(null);
    genInputRef.current?.focus();
    onConsumePrefillTopic?.();
  }, [prefillTopic, onConsumePrefillTopic]);

  const isGenerating = Boolean(generatingTopic || generationStep);
  const visibleError = localError || generationError;
  const selectedTopic = customGenQuery.trim() || defaultGenerateTopic;

  const handleGenerateClick = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isGenerating) return;
    setLocalError(null);
    try {
      await onGenerateTopicReel(selectedTopic);
    } catch (err) {
      setLocalError(formatFriendlyAiError(err, 'Unable to generate custom topic reel.'));
    }
  };

  return (
    <section
      aria-label="Search and generate research reels"
      className="w-full border-b border-[#181C3A]/12 bg-white/90 backdrop-blur-xs px-3 sm:px-6 py-2.5"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        {/* Side-by-side Search Reels Bar + Generate Reel Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
          {onSearchChange && (
            <div className="relative flex-1 min-w-0 sm:max-w-md lg:max-w-lg">
              <Search
                className="w-3.5 h-3.5 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="feed-search-reels-input" className="sr-only">
                Search existing reels
              </label>
              <input
                id="feed-search-reels-input"
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full pl-8.5 pr-8 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 focus:border-[#4F46E5] focus:bg-white text-xs text-[#181C3A] placeholder:text-[#181C3A]/50 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#181C3A]/50 hover:text-[#181C3A] hover:bg-[#181C3A]/8"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <form
            onSubmit={(e) => void handleGenerateClick(e)}
            className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto min-w-0"
          >
            <label htmlFor="generate-reel-topic-input" className="sr-only">
              Topic or keyword to generate a research reel
            </label>
            <input
              ref={genInputRef}
              id="generate-reel-topic-input"
              type="text"
              value={customGenQuery}
              onChange={(e) => {
                setCustomGenQuery(e.target.value);
                setLocalError(null);
              }}
              disabled={isGenerating}
              placeholder={generatePlaceholder}
              className="flex-1 min-w-0 sm:w-48 lg:w-52 px-3 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 focus:border-[#4F46E5] focus:bg-white text-xs text-[#181C3A] placeholder:text-[#181C3A]/50 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-60 text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs transition-colors"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{generationStep || `Generating "${generatingTopic}"...`}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Generate Reel</span>
                </>
              )}
            </button>
          </form>
        </div>

        {rightSlot && <div className="shrink-0 flex items-center">{rightSlot}</div>}
      </div>

      {visibleError && (
        <div
          role="alert"
          className={`max-w-[1440px] mx-auto mt-2 rounded-xl px-3 py-2 text-[11px] font-medium flex items-start justify-between gap-2 ${
            isQuotaMessage(visibleError)
              ? 'bg-[#FFF7ED] border border-[#F97316]/35 text-[#9A3412]'
              : 'bg-[#FFF1F2] border border-[#F43F5E]/35 text-[#BE123C]'
          }`}
        >
          <div className="flex items-start gap-2">
            <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{visibleError}</span>
          </div>
          {localError && (
            <button
              type="button"
              onClick={() => setLocalError(null)}
              aria-label="Dismiss error"
              className="p-0.5 rounded hover:opacity-75"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </section>
  );
};
