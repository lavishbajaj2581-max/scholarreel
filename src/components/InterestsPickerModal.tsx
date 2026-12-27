import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, Search, Sparkles, X } from 'lucide-react';
import type { FeedItem } from '../types/scholar';
import { searchReelsAcrossFields } from '../lib/reelLogic';

interface InterestsPickerModalProps {
  open: boolean;
  initialInterests: string[];
  allFields: string[];
  allTopics: string[];
  allReels?: FeedItem[];
  onCancel: () => void;
  onSave: (nextInterests: string[]) => Promise<void> | void;
  onGenerateReelForKeyword?: (exactKeyword: string) => Promise<boolean>;
  generatingTopic?: string | null;
  generationStep?: string | null;
  generationError?: string | null;
}

export const InterestsPickerModal: React.FC<InterestsPickerModalProps> = ({
  open,
  initialInterests,
  allFields,
  allTopics,
  allReels = [],
  onCancel,
  onSave,
  onGenerateReelForKeyword,
  generatingTopic = null,
  generationStep = null,
  generationError = null,
}) => {
  const [draftInterests, setDraftInterests] = useState<string[]>(initialInterests);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraftInterests(initialInterests);
    setQuery('');
    setSaving(false);
  }, [open, initialInterests]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onCancel]);

  const selectedLowerSet = useMemo(
    () => new Set(draftInterests.map((i) => i.toLowerCase())),
    [draftInterests]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredFields = useMemo(() => {
    if (!normalizedQuery) return allFields;
    return allFields.filter((f) => f.toLowerCase().includes(normalizedQuery));
  }, [allFields, normalizedQuery]);

  const filteredTopics = useMemo(() => {
    if (!normalizedQuery) return allTopics;
    return allTopics.filter((t) => t.toLowerCase().includes(normalizedQuery));
  }, [allTopics, normalizedQuery]);

  const toggleItem = (label: string) => {
    const lower = label.toLowerCase();
    setDraftInterests((prev) =>
      prev.some((x) => x.toLowerCase() === lower)
        ? prev.filter((x) => x.toLowerCase() !== lower)
        : [...prev, label]
    );
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(draftInterests);
    } finally {
      setSaving(false);
    }
  };

  const matchingReelsCount = useMemo(() => {
    if (!normalizedQuery || allReels.length === 0) return 0;
    return searchReelsAcrossFields(allReels, query.trim()).length;
  }, [allReels, normalizedQuery, query]);

  const isBusy = saving || Boolean(generatingTopic);

  if (!open) return null;

  const exactTypedKeyword = query.trim();
  const hasMatches =
    filteredFields.length > 0 || filteredTopics.length > 0 || matchingReelsCount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="interests-picker-modal-title"
      className="fixed inset-0 z-50 bg-[#181C3A]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onCancel();
      }}
    >
      <div className="bg-white border border-[#181C3A]/15 rounded-t-3xl sm:rounded-3xl w-full max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[#181C3A]/10 bg-[#F7F4ED]/65 shrink-0 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="interests-picker-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-[#181C3A]"
                >
                  Select Your Research Interests
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#EEF2FF] border border-[#4F46E5]/25 text-[11px] font-mono font-semibold text-[#4F46E5]">
                  {draftInterests.length} selected
                </span>
              </div>
              <p className="text-xs text-[#181C3A]/65">
                Pick from all 26 OpenAlex research fields and live topics from published reels.
              </p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              aria-label="Close interests popup"
              className="p-2 rounded-xl text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-white transition-colors shrink-0 disabled:opacity-50"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Live Search Bar */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="interests-popup-search" className="sr-only">
              Search research fields and topics
            </label>
            <input
              id="interests-popup-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search fields or topics (e.g. Neuroscience, Energy, Transformers)..."
              autoFocus
              className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-white border border-[#181C3A]/18 focus:border-[#4F46E5] focus:outline-none text-xs sm:text-sm text-[#181C3A] placeholder:text-[#181C3A]/45 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear interest search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#181C3A]/50 hover:text-[#181C3A] hover:bg-[#181C3A]/8"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Selected Preview Chips */}
          {draftInterests.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap max-h-20 overflow-y-auto pt-0.5">
              {draftInterests.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleItem(item)}
                  aria-label={`Remove selected interest ${item}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#4F46E5] text-white text-[11px] font-semibold hover:bg-[#4338CA] transition-colors"
                >
                  <span>{item}</span>
                  <X className="w-3 h-3 opacity-85" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDraftInterests([])}
                className="px-2 py-1 text-[11px] font-semibold text-[#BE123C] hover:underline"
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Fields & Topics Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-5">
          {!hasMatches && exactTypedKeyword ? (
            <div className="py-10 px-4 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] mx-auto flex items-center justify-center">
                <Sparkles className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <p className="text-base font-bold text-[#181C3A]">
                  No field or topic matched
                </p>
                <p className="text-xs text-[#181C3A]/60 max-w-sm mx-auto">
                  Generate a brand-new animated research reel directly for your exact query.
                </p>
              </div>
              {onGenerateReelForKeyword && (
                <div className="pt-1 flex flex-col items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="interests-generate-exact-btn"
                    disabled={isBusy}
                    onClick={async () => {
                      const ok = await onGenerateReelForKeyword(exactTypedKeyword);
                      if (ok) onCancel();
                    }}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-60 max-w-full"
                  >
                    {generatingTopic ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                      {generatingTopic
                        ? generationStep || 'Generating reel...'
                        : `Generate Reel for '${exactTypedKeyword}'`}
                    </span>
                  </button>
                  {generationError && (
                    <div
                      role="alert"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#BE123C] bg-[#FFF1F2] border border-[#F43F5E]/30 px-3 py-1.5 rounded-xl"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{generationError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {filteredFields.length === 0 && filteredTopics.length === 0 && matchingReelsCount > 0 && (
                <div className="rounded-2xl bg-[#EEF2FF]/70 border border-[#4F46E5]/20 p-4 text-center space-y-2">
                  <p className="text-xs font-semibold text-[#181C3A]">
                    No field or topic tag matched &ldquo;{exactTypedKeyword}&rdquo;, but {matchingReelsCount} published {matchingReelsCount === 1 ? 'reel matches' : 'reels match'} it.
                  </p>
                  {onGenerateReelForKeyword && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        const ok = await onGenerateReelForKeyword(exactTypedKeyword);
                        if (ok) onCancel();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                    >
                      {generatingTopic ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {generatingTopic
                          ? generationStep || 'Generating reel...'
                          : `Generate Reel for '${exactTypedKeyword}'`}
                      </span>
                    </button>
                  )}
                </div>
              )}
              {filteredFields.length > 0 && (
                <section aria-label="26 OpenAlex research fields" className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#181C3A]/60">
                      OpenAlex Research Fields ({filteredFields.length})
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {filteredFields.map((field) => {
                      const active = selectedLowerSet.has(field.toLowerCase());
                      return (
                        <button
                          key={field}
                          type="button"
                          onClick={() => toggleItem(field)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all text-left ${
                            active
                              ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-xs'
                              : 'bg-[#F7F4ED] text-[#181C3A] border-[#181C3A]/15 hover:border-[#4F46E5]/60 hover:bg-white'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                          <span>{field}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {filteredTopics.length > 0 && (
                <section aria-label="Topics from published reels" className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wide text-[#181C3A]/60 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                      <span>Topics From Published Reels ({filteredTopics.length})</span>
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {filteredTopics.map((topic) => {
                      const active = selectedLowerSet.has(topic.toLowerCase());
                      return (
                        <button
                          key={topic}
                          type="button"
                          onClick={() => toggleItem(topic)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-medium transition-all text-left ${
                            active
                              ? 'bg-[#181C3A] text-white border-[#181C3A] shadow-xs'
                              : 'bg-white text-[#181C3A]/85 border-[#181C3A]/15 hover:border-[#4F46E5]/60'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                          <span>{topic}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Sticky Bottom Footer */}
        <div className="sticky bottom-0 px-5 sm:px-6 py-3.5 bg-white border-t border-[#181C3A]/12 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-[#181C3A]/60 hidden sm:inline">
            {draftInterests.length === 0
              ? 'No interests selected yet'
              : `${draftInterests.length} interest${draftInterests.length === 1 ? '' : 's'} ready to save`}
          </span>
          <div className="flex items-center gap-2.5 ml-auto w-full sm:w-auto">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#181C3A]/35 text-xs sm:text-sm font-semibold text-[#181C3A] transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
