import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Atom,
  Check,
  Dna,
  Globe,
  LogIn,
  Microscope,
  Plus,
  Search,
  Sparkles,
  Stethoscope,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  OPENALEX_TAXONOMY,
  type OpenAlexDomainName,
} from '../data/openalexTaxonomy';
import {
  ALL_STANDARD_INTERESTS,
  type ExplanationDepth,
  type UserProfile,
} from '../types/scholar';
import {
  MAX_CUSTOM_KEYWORDS,
  splitInterests,
  validatePreferencesInput,
} from '../lib/reelLogic';
import { getDomainTheme } from '../lib/domainThemes';

interface OnboardingModalProps {
  open: boolean;
  isFirstTime: boolean;
  userProfile: UserProfile | null;
  initialInterests: string[];
  initialDepth: ExplanationDepth;
  onClose: () => void;
  onSave: (interests: string[], depth: ExplanationDepth) => Promise<void>;
  onSignIn: () => Promise<void>;
}

const DOMAIN_ICONS: Record<OpenAlexDomainName, React.ComponentType<{ className?: string }>> = {
  'Life Sciences': Dna,
  'Social Sciences': Users,
  'Physical Sciences': Atom,
  'Health Sciences': Stethoscope,
};

const BRAIN_MODE_CHOICES: Array<{
  id: ExplanationDepth;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'eli5', title: 'Spark', desc: 'Crisp analogies & core intuition', icon: Sparkles },
  { id: 'practitioner', title: 'Builder', desc: 'Mechanisms, metrics & trade-offs', icon: Wrench },
  { id: 'scholarly', title: 'Deep Dive', desc: 'Formal methods & precision', icon: Microscope },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  isFirstTime,
  userProfile,
  initialInterests,
  initialDepth,
  onClose,
  onSave,
  onSignIn,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [fieldQuery, setFieldQuery] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState('');
  const [depth, setDepth] = useState<ExplanationDepth>(initialDepth);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const { fields, keywords: parsedKw } = splitInterests(
      initialInterests,
      ALL_STANDARD_INTERESTS
    );
    setSelectedFields(fields);
    setKeywords(parsedKw);
    setDepth(initialDepth);
    setFieldQuery('');
    setKeywordInput('');
    setStep(1);
    setError(null);
  }, [open, initialInterests, initialDepth]);

  const filteredTaxonomy = useMemo(() => {
    const q = fieldQuery.trim().toLowerCase();
    if (!q) return OPENALEX_TAXONOMY;
    return OPENALEX_TAXONOMY.map((group) => {
      const domainMatches = group.domain.toLowerCase().includes(q);
      const matchingFields = domainMatches
        ? group.fields
        : group.fields.filter((f) => f.toLowerCase().includes(q));
      return {
        ...group,
        fields: matchingFields,
        domainMatches,
      };
    }).filter((g) => g.domainMatches || g.fields.length > 0);
  }, [fieldQuery]);

  if (!open) return null;

  const toggleInterest = (label: string) => {
    setError(null);
    setSelectedFields((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleAddKeyword = () => {
    const trimmed = keywordInput.trim();
    if (!trimmed) return;
    if (keywords.length >= MAX_CUSTOM_KEYWORDS) {
      setError(`Maximum ${MAX_CUSTOM_KEYWORDS} custom keywords allowed.`);
      return;
    }
    if (keywords.some((k) => k.toLowerCase() === trimmed.toLowerCase())) {
      setKeywordInput('');
      return;
    }
    setError(null);
    setKeywords((prev) => [...prev, trimmed.slice(0, 40)]);
    setKeywordInput('');
  };

  const handleNextStep = () => {
    if (selectedFields.length === 0) {
      setError('Select at least one domain or academic field to personalize your feed.');
      return;
    }
    setError(null);
    setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validatePreferencesInput({
      selectedFields,
      customKeywords: keywords,
      defaultDepth: depth,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(validation.interests, validation.defaultDepth);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 bg-[#181C3A]/55 flex items-center justify-center p-4 overflow-y-auto"
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        className="w-full max-w-3xl bg-white border border-[#181C3A]/15 rounded-3xl p-5 sm:p-7 space-y-4 my-auto shadow-[0_24px_60px_-15px_rgba(24,28,58,0.28)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold border transition-colors ${
                  step === 1
                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                    : 'bg-[#F7F4ED] text-[#181C3A]/70 border-[#181C3A]/15'
                }`}
              >
                01. 4 Domains &amp; 26 Fields
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold border transition-colors ${
                  step === 2
                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                    : 'bg-[#F7F4ED] text-[#181C3A]/70 border-[#181C3A]/15'
                }`}
              >
                02. Keywords &amp; Brain Mode
              </button>
            </div>
            <h2 id="onboarding-title" className="font-display text-2xl font-bold text-[#181C3A]">
              {isFirstTime ? 'Curate Your Science Zine' : 'Research Interests & Brain Mode'}
            </h2>
            <p className="text-xs text-[#181C3A]/70 mt-1">
              Follow broad OpenAlex domains or specific academic fields across all 26 disciplines, plus up to 5 custom keywords.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences modal"
            className="p-2 rounded-xl text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-[#F7F4ED]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!userProfile && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12">
            <p className="text-xs text-[#181C3A]/80">
              Sign in with Google to sync your saved papers, curiosity radar, and preferences across devices.
            </p>
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E] shrink-0 whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in with Google
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <AnimatePresence mode="wait">
            {step === 1 ? (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: -14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 14 }}
                transition={{ duration: 0.2 }}
                className="space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#181C3A]/75 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-[#4F46E5]" />
                    <span>
                      OpenAlex Domains &amp; Fields ({selectedFields.length} selected)
                    </span>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <label htmlFor="onboarding-field-search" className="sr-only">
                      Filter domains and fields
                    </label>
                    <input
                      id="onboarding-field-search"
                      type="search"
                      value={fieldQuery}
                      onChange={(e) => setFieldQuery(e.target.value)}
                      placeholder="Filter 4 domains & 26 fields..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5]"
                    />
                  </div>
                </div>

                <div className="max-h-[50vh] overflow-y-auto pr-1 space-y-3">
                  {filteredTaxonomy.map((group) => {
                    const theme = getDomainTheme(group.domain);
                    const DomainIcon = DOMAIN_ICONS[group.domain];
                    const domainSelected = selectedFields.includes(group.domain);
                    const selectedInGroup = group.fields.filter((f) =>
                      selectedFields.includes(f)
                    ).length;

                    return (
                      <fieldset
                        key={group.domain}
                        className="rounded-2xl border border-[#181C3A]/12 bg-[#F7F4ED]/55 p-3.5 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-[#181C3A]/10"
                              style={{
                                backgroundColor: domainSelected ? theme.primary : '#FFFFFF',
                                color: domainSelected ? '#FFFFFF' : theme.primary,
                              }}
                            >
                              <DomainIcon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <legend className="font-display text-sm font-bold text-[#181C3A] flex items-center gap-2">
                                <span>{group.domain}</span>
                                {(domainSelected || selectedInGroup > 0) && (
                                  <span
                                    className="text-[10px] font-mono px-1.5 py-0.5 rounded-md"
                                    style={{
                                      backgroundColor: theme.badgeBg,
                                      color: theme.badgeText,
                                    }}
                                  >
                                    {domainSelected
                                      ? 'Broad + ' + selectedInGroup
                                      : `${selectedInGroup} selected`}
                                  </span>
                                )}
                              </legend>
                              <p className="text-[11px] text-[#181C3A]/65 leading-snug">
                                {group.tagline}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleInterest(group.domain)}
                            aria-pressed={domainSelected}
                            style={
                              domainSelected
                                ? {
                                    backgroundColor: theme.primary,
                                    borderColor: theme.primary,
                                    color: '#FFFFFF',
                                  }
                                : { borderColor: theme.badgeBorder, color: theme.badgeText }
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                              domainSelected ? 'shadow-xs' : 'bg-white hover:bg-[#F7F4ED]'
                            }`}
                          >
                            {domainSelected ? (
                              <>
                                <Check className="w-3 h-3" />
                                Following {group.domain}
                              </>
                            ) : (
                              <>
                                <Plus className="w-3 h-3" />
                                Follow Broad Domain
                              </>
                            )}
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {group.fields.map((field) => {
                            const active = selectedFields.includes(field);
                            return (
                              <motion.button
                                key={field}
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                onClick={() => toggleInterest(field)}
                                aria-pressed={active}
                                style={
                                  active
                                    ? {
                                        backgroundColor: theme.primary,
                                        borderColor: theme.primary,
                                        color: '#FFFFFF',
                                      }
                                    : undefined
                                }
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-medium transition-colors text-left ${
                                  active
                                    ? 'shadow-xs font-semibold'
                                    : 'bg-white border-[#181C3A]/15 text-[#181C3A]/85 hover:border-[#181C3A]/40'
                                }`}
                              >
                                {active && <Check className="w-3 h-3 shrink-0" />}
                                <span>{field}</span>
                              </motion.button>
                            );
                          })}
                        </div>
                      </fieldset>
                    );
                  })}

                  {filteredTaxonomy.length === 0 && (
                    <div className="rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12 p-5 text-center text-xs text-[#181C3A]/70">
                      No domains or academic fields matched &ldquo;{fieldQuery}&rdquo;. Try clearing the filter or add it as a custom keyword in Step 2.
                    </div>
                  )}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.2 }}
                className="space-y-5"
              >
                {/* Up to 5 Custom Keywords */}
                <div className="space-y-2">
                  <label
                    htmlFor="custom-keyword-input"
                    className="block text-xs font-semibold text-[#181C3A]/75"
                  >
                    Custom Keywords ({keywords.length}/{MAX_CUSTOM_KEYWORDS})
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="custom-keyword-input"
                      type="text"
                      value={keywordInput}
                      onChange={(e) => setKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddKeyword();
                        }
                      }}
                      placeholder="e.g. solid-state, bridge-RNA, qLDPC, behavioral policy"
                      disabled={keywords.length >= MAX_CUSTOM_KEYWORDS}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-sm text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5]"
                    />
                    <button
                      type="button"
                      onClick={handleAddKeyword}
                      disabled={keywords.length >= MAX_CUSTOM_KEYWORDS || !keywordInput.trim()}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E] disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                  <AnimatePresence>
                    {keywords.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {keywords.map((kw) => (
                          <motion.span
                            key={kw}
                            initial={{ opacity: 0, scale: 0.85 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.85 }}
                            transition={{ type: 'spring', stiffness: 450, damping: 25 }}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#4F46E5]/10 border border-[#4F46E5]/30 text-xs font-semibold text-[#3730A3]"
                          >
                            <span>#{kw}</span>
                            <button
                              type="button"
                              onClick={() => setKeywords((prev) => prev.filter((item) => item !== kw))}
                              aria-label={`Remove keyword ${kw}`}
                              className="text-[#3730A3]/70 hover:text-[#181C3A]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </motion.span>
                        ))}
                      </div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Brain Mode Depth */}
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold text-[#181C3A]/75">
                    Default Brain Mode
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {BRAIN_MODE_CHOICES.map((choice) => {
                      const active = depth === choice.id;
                      const Icon = choice.icon;
                      return (
                        <motion.button
                          key={choice.id}
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onClick={() => setDepth(choice.id)}
                          aria-pressed={active}
                          className={`p-3.5 rounded-2xl border text-left transition-all ${
                            active
                              ? 'bg-[#4F46E5]/10 border-[#4F46E5] shadow-xs'
                              : 'bg-[#F7F4ED]/65 border-[#181C3A]/12 hover:border-[#181C3A]/35'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#181C3A]">
                            <Icon
                              className={`w-3.5 h-3.5 ${
                                active ? 'text-[#4F46E5]' : 'text-[#181C3A]/60'
                              }`}
                            />
                            {choice.title}
                          </div>
                          <div className="text-[11px] text-[#181C3A]/70 mt-1 leading-snug">
                            {choice.desc}
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </fieldset>
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-[#BE123C] bg-[#FFF1F2] border border-[#F43F5E]/40 rounded-xl px-3.5 py-2"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2.5 pt-3 border-t border-[#181C3A]/10">
            {step === 2 ? (
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#181C3A]/35"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A]/75 hover:text-[#181C3A]"
              >
                Cancel
              </button>
            )}

            <div className="flex items-center gap-2">
              {step === 1 ? (
                <button
                  key="next-step-btn"
                  type="button"
                  onClick={handleNextStep}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold shadow-sm"
                >
                  Next: Keywords &amp; Brain Mode
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  key="save-prefs-btn"
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold shadow-sm disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Preferences'}
                </button>
              )}
            </div>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
