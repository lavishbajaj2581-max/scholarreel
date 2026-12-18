import React, { useMemo, useState } from 'react';
import { Clock, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { RESEARCH_FIELDS } from '../types/scholar';
import { canGenerateTopicNow } from '../lib/reelLogic';
import { formatFriendlyAiError, isQuotaMessage } from '../lib/aiErrors';

const QUICK_TOPIC_IDEAS = ['Battery Storage', 'LLM Agents', 'Gene Therapy', 'Perovskite Solar'];

interface InterestsBarProps {
  interests: string[];
  onAddInterest: (topic: string) => Promise<void> | void;
  onRemoveInterest: (topic: string) => Promise<void> | void;
  onGenerateTopicReel: (topic: string) => Promise<void>;
  lastTopicGenAtMs: number | null;
  generatingTopic: string | null;
}

export const InterestsBar: React.FC<InterestsBarProps> = ({
  interests,
  onAddInterest,
  onRemoveInterest,
  onGenerateTopicReel,
  lastTopicGenAtMs,
  generatingTopic,
}) => {
  const [addingOpen, setAddingOpen] = useState(false);
  const [draftTopic, setDraftTopic] = useState('');
  const [activeTopic, setActiveTopic] = useState<string>(() => interests[0] ?? 'LLM Agents');
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedTopic = useMemo(() => {
    if (draftTopic.trim()) return draftTopic.trim();
    if (interests.includes(activeTopic)) return activeTopic;
    return interests[0] ?? 'LLM Agents';
  }, [activeTopic, draftTopic, interests]);

  const cooldown = canGenerateTopicNow(lastTopicGenAtMs);

  const handleSubmitInterest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftTopic.trim().slice(0, 40);
    if (!cleaned) return;
    setLocalError(null);
    await onAddInterest(cleaned);
    setActiveTopic(cleaned);
    setDraftTopic('');
    setAddingOpen(false);
  };

  const handleQuickPreset = async (preset: string) => {
    setLocalError(null);
    await onAddInterest(preset);
    setActiveTopic(preset);
    setAddingOpen(false);
  };

  const handleGenerateClick = async () => {
    setLocalError(null);
    const rate = canGenerateTopicNow(lastTopicGenAtMs);
    if (!rate.allowed) {
      setLocalError(
        `Topic generation is limited to 1 reel per hour. Ready again in ${rate.remainingMinutes} min.`
      );
      return;
    }
    try {
      await onGenerateTopicReel(selectedTopic);
    } catch (err) {
      setLocalError(formatFriendlyAiError(err, 'Unable to generate custom topic reel.'));
    }
  };

  const suggestedAddons = useMemo(() => {
    const existingLower = new Set(interests.map((i) => i.toLowerCase()));
    return QUICK_TOPIC_IDEAS.filter((t) => !existingLower.has(t.toLowerCase())).concat(
      RESEARCH_FIELDS.filter((f) => !existingLower.has(f.toLowerCase())).slice(0, 2)
    );
  }, [interests]);

  return (
    <section
      aria-label="Personalized interests bar"
      className="w-full border-b border-[#181C3A]/12 bg-white/90 backdrop-blur-xs px-3 sm:px-6 py-2.5"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0">
          <span className="text-[11px] font-mono font-semibold text-[#181C3A]/60 whitespace-nowrap shrink-0 mr-1">
            Interests
          </span>

          {interests.map((topic) => {
            const isSelected = selectedTopic === topic;
            return (
              <div
                key={topic}
                className={`inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  isSelected
                    ? 'bg-[#181C3A] text-white border-[#181C3A]'
                    : 'bg-[#F7F4ED] text-[#181C3A] border-[#181C3A]/15 hover:border-[#4F46E5]/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTopic(topic)}
                  className="whitespace-nowrap shrink-0"
                >
                  {topic}
                </button>
                {interests.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void onRemoveInterest(topic)}
                    aria-label={`Remove interest ${topic}`}
                    className={`p-0.5 rounded hover:opacity-80 ${
                      isSelected ? 'text-white/75 hover:text-white' : 'text-[#181C3A]/50 hover:text-[#181C3A]'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {!addingOpen ? (
            <button
              type="button"
              onClick={() => setAddingOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-[#4F46E5]/55 text-[#4F46E5] hover:bg-[#4F46E5]/8 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Interest
            </button>
          ) : (
            <form onSubmit={(e) => void handleSubmitInterest(e)} className="inline-flex items-center gap-1.5 shrink-0">
              <label htmlFor="feed-add-interest-input" className="sr-only">
                Add research interest topic
              </label>
              <input
                id="feed-add-interest-input"
                type="text"
                value={draftTopic}
                onChange={(e) => setDraftTopic(e.target.value)}
                placeholder="e.g. LLM Agents"
                autoFocus
                className="w-36 px-2.5 py-1 rounded-lg bg-white border border-[#4F46E5]/60 text-xs text-[#181C3A] focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingOpen(false);
                  setDraftTopic('');
                }}
                aria-label="Cancel adding interest"
                className="p-1 rounded-lg text-[#181C3A]/60 hover:text-[#181C3A]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          <button
            type="button"
            onClick={() => void handleGenerateClick()}
            disabled={Boolean(generatingTopic) || !cooldown.allowed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-55 text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs transition-colors"
          >
            {generatingTopic ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating &ldquo;{generatingTopic}&rdquo;...</span>
              </>
            ) : !cooldown.allowed ? (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Next custom reel in {cooldown.remainingMinutes}m</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate a Reel on &ldquo;{selectedTopic}&rdquo;</span>
              </>
            )}
          </button>
        </div>
      </div>

      {addingOpen && suggestedAddons.length > 0 && (
        <div className="max-w-[1440px] mx-auto mt-2 pt-2 border-t border-[#181C3A]/10 flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-mono text-[#181C3A]/55 mr-1">Quick ideas:</span>
          {suggestedAddons.slice(0, 5).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => void handleQuickPreset(preset)}
              className="px-2 py-0.5 rounded-md bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-[11px] font-medium text-[#181C3A] whitespace-nowrap"
            >
              + {preset}
            </button>
          ))}
        </div>
      )}

      {localError && (
        <div
          role="alert"
          className={`max-w-[1440px] mx-auto mt-2 rounded-xl px-3 py-2 text-[11px] font-medium flex items-start gap-2 ${
            isQuotaMessage(localError)
              ? 'bg-[#FFF7ED] border border-[#F97316]/35 text-[#9A3412]'
              : 'bg-[#FFF1F2] border border-[#F43F5E]/35 text-[#BE123C]'
          }`}
        >
          <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}
    </section>
  );
};
