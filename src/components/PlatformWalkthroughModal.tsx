import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Compass,
  FileText,
  Filter,
  FlaskConical,
  GraduationCap,
  Heart,
  Layers,
  MessageCircle,
  MessageSquare,
  Play,
  Quote,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';

interface PlatformWalkthroughModalProps {
  open: boolean;
  onClose: () => void;
  onWatchLatest: () => void;
  onBrowseAll: () => void;
}

const STEPS = [
  { id: 1, shortLabel: 'Welcome', title: 'Welcome to ScholarReel' },
  { id: 2, shortLabel: 'Feed Filters', title: 'Mastering the Feed & Every Filter' },
  { id: 3, shortLabel: 'Study Tools', title: 'Watching Reels & Deep-Dive Study Tools' },
  { id: 4, shortLabel: 'Explore', title: 'Explore Tab & On-Demand Generation' },
  { id: 5, shortLabel: 'Library & Radar', title: 'Library & Curiosity Radar' },
  { id: 6, shortLabel: 'Get Started', title: 'Ready to Start Exploring' },
] as const;

export const PlatformWalkthroughModal: React.FC<PlatformWalkthroughModalProps> = ({
  open,
  onClose,
  onWatchLatest,
  onBrowseAll,
}) => {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        setStepIndex((i) => Math.min(STEPS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const currentStep = STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;
  const progressPct = ((stepIndex + 1) / STEPS.length) * 100;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="walkthrough-modal-title"
          data-testid="walkthrough-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[65] flex items-center justify-center bg-[#181C3A]/60 backdrop-blur-sm p-3 sm:p-5"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-3xl bg-[#F7F4ED] border border-[#181C3A]/15 shadow-2xl overflow-hidden text-[#181C3A]"
          >
            {/* Header: Progress + Step Pills + Close */}
            <div className="bg-white border-b border-[#181C3A]/12 px-4 sm:px-6 pt-4 pb-3 shrink-0 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-[#EEF2FF] text-[#4F46E5] shrink-0">
                    <Compass className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div
                      data-testid="walkthrough-step-indicator"
                      className="text-[11px] font-mono font-bold text-[#4F46E5] uppercase tracking-wide"
                    >
                      Step {stepIndex + 1} of {STEPS.length}
                    </div>
                    <h2
                      id="walkthrough-modal-title"
                      className="font-display text-base sm:text-lg font-bold text-[#181C3A] truncate"
                    >
                      {currentStep.title}
                    </h2>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-[#181C3A]/6 transition-colors"
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close walkthrough"
                    className="p-1.5 rounded-xl text-[#181C3A]/65 hover:text-[#181C3A] hover:bg-[#181C3A]/8 transition-colors"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Thin progress bar */}
              <div className="h-1.5 w-full rounded-full bg-[#181C3A]/10 overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-[#4F46E5]"
                  initial={false}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                />
              </div>

              {/* Clickable step jump pills */}
              <div
                role="tablist"
                aria-label="Walkthrough steps"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
              >
                {STEPS.map((s, idx) => {
                  const active = idx === stepIndex;
                  const done = idx < stepIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStepIndex(idx)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                        active
                          ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-xs'
                          : done
                            ? 'bg-[#EEF2FF] text-[#3730A3] border-[#4F46E5]/25 hover:border-[#4F46E5]'
                            : 'bg-[#F7F4ED] text-[#181C3A]/70 border-[#181C3A]/12 hover:border-[#4F46E5]/50 hover:text-[#181C3A]'
                      }`}
                    >
                      <span className="font-mono text-[10px] opacity-80">{s.id}</span>
                      <span>{s.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Body Content */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentStep.id}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -14 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                  className="space-y-4"
                >
                  {stepIndex === 0 && <StepWelcome />}
                  {stepIndex === 1 && <StepFeedFilters />}
                  {stepIndex === 2 && <StepStudyTools />}
                  {stepIndex === 3 && <StepExplore />}
                  {stepIndex === 4 && <StepLibraryRadar />}
                  {stepIndex === 5 && (
                    <StepFinish
                      onWatchLatest={() => {
                        onClose();
                        onWatchLatest();
                      }}
                      onBrowseAll={() => {
                        onClose();
                        onBrowseAll();
                      }}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Footer Controls */}
            <div className="bg-white border-t border-[#181C3A]/12 px-4 sm:px-6 py-3 shrink-0 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                disabled={isFirst}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#4F46E5] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>

              <span className="hidden sm:inline text-[11px] font-medium text-[#181C3A]/55">
                Use arrow keys or tap any step above
              </span>

              {!isLast ? (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold shadow-xs transition-colors"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#181C3A] hover:bg-[#2A305E] text-white text-xs font-semibold shadow-xs transition-colors"
                >
                  <span>Done</span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/* Step 1 — Welcome & Who It's For */
const StepWelcome: React.FC = () => {
  const personas = [
    {
      label: 'Students',
      icon: GraduationCap,
      color: 'bg-[#EEF2FF] text-[#4F46E5] border-[#4F46E5]/20',
      copy: 'Grasp complex papers fast with ELI5 summaries and tap-to-read glossaries.',
    },
    {
      label: 'Researchers',
      icon: FlaskConical,
      color: 'bg-[#ECFDF5] text-[#059669] border-[#059669]/20',
      copy: 'Scan methods, check Fact-Check Scores, grab BibTeX or APA citations, and open the source DOI/PDF.',
    },
    {
      label: 'Industry & Practitioners',
      icon: Wrench,
      color: 'bg-[#FFFBEB] text-[#D97706] border-[#D97706]/25',
      copy: 'Focus on Practitioner takeaways, real-world evidence, and practical limits.',
    },
    {
      label: 'Curious Minds',
      icon: Sparkles,
      color: 'bg-[#FEF2F2] text-[#DC2626] border-[#DC2626]/20',
      copy: 'Scroll daily breakthroughs in minutes—visual storytelling without academic jargon.',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white border border-[#181C3A]/12 p-4 sm:p-5 space-y-2 shadow-xs">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#059669]/25 text-[11px] font-semibold text-[#059669]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse" />
          Peer-reviewed open-access research
        </span>
        <p className="text-sm sm:text-base text-[#181C3A]/85 leading-relaxed">
          ScholarReel turns dense papers across <strong>26 research fields</strong> into{' '}
          <strong>3–5 minute animated vertical reels</strong>—backed by real DOIs, synced audio narration, and instant study notes.
        </p>
      </div>

      <div className="space-y-2">
        <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#181C3A]/55">
          Who It&apos;s For
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {personas.map(({ label, icon: Icon, color, copy }) => (
            <div
              key={label}
              className="rounded-2xl bg-white border border-[#181C3A]/12 p-4 flex items-start gap-3 shadow-xs"
            >
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${color}`}>
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-sm font-bold text-[#181C3A]">{label}</h3>
                <p className="text-xs text-[#181C3A]/72 leading-relaxed">{copy}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* Step 2 — Mastering the Feed & Every Filter Available */
const StepFeedFilters: React.FC = () => (
  <div className="space-y-4">
    <p className="text-xs sm:text-sm text-[#181C3A]/75 leading-relaxed">
      Every control at the top of the <strong>Feed</strong> lets you slice the live catalog quickly without endless scrolling.
    </p>

    {/* Mini Feed Control Bar Preview */}
    <div className="rounded-2xl bg-white border border-[#181C3A]/15 p-3.5 sm:p-4 shadow-xs space-y-2.5">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[11px] text-[#181C3A]/55">
          <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">Search existing reels by topic, title, field, or author...</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-2.5 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[11px] text-[#181C3A]/50">
            Quantum Sensors
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#4F46E5] text-white text-[11px] font-semibold">
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            Generate Reel
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-[#181C3A]/10">
        <span className="px-2.5 py-0.5 rounded-full bg-[#4F46E5] text-white text-[11px] font-semibold">
          Latest
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-[#181C3A]/55 px-1">
          <Filter className="w-3 h-3 text-[#4F46E5]" aria-hidden="true" />
          Filter
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#181C3A] text-white text-[11px] font-semibold">
          All (total)
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#4F46E5] border border-[#4F46E5]/25 text-[11px] font-semibold">
          Physical Sciences (n)
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#059669] border border-[#059669]/25 text-[11px] font-semibold">
          Life Sciences (n)
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/25 text-[11px] font-semibold">
          Health Sciences (n)
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#FFFBEB] text-[#D97706] border border-[#D97706]/25 text-[11px] font-semibold">
          Social Sciences (n)
        </span>
        <span className="px-2 py-0.5 rounded-full bg-[#F7F4ED] text-[#4F46E5] border border-[#181C3A]/12 text-[10px] font-semibold">
          +N more fields
        </span>
      </div>
    </div>

    {/* Filter Breakdown Grid */}
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="rounded-2xl bg-white border border-[#181C3A]/12 p-3.5 space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181C3A]">
          <span className="w-2 h-2 rounded-full bg-[#4F46E5]" />
          <span>Latest tab</span>
        </div>
        <p className="text-xs text-[#181C3A]/72 leading-relaxed">
          Shows <em>only</em> fresh reels uploaded today, updated automatically every few hours—with a quick <strong>Browse All Reels</strong> button anytime.
        </p>
      </div>

      <div className="rounded-2xl bg-white border border-[#181C3A]/12 p-3.5 space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181C3A]">
          <span className="w-2 h-2 rounded-full bg-[#181C3A]" />
          <span>All tab</span>
        </div>
        <p className="text-xs text-[#181C3A]/72 leading-relaxed">
          Shows the true database total. Loads <strong>25 reels at a time</strong> with <strong>Load More Reels</strong> at the bottom to keep scrolling.
        </p>
      </div>

      <div className="rounded-2xl bg-white border border-[#181C3A]/12 p-3.5 space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181C3A]">
          <Layers className="w-3.5 h-3.5 text-[#059669]" aria-hidden="true" />
          <span>4 Domains &amp; 26 Field Filters</span>
        </div>
        <p className="text-xs text-[#181C3A]/72 leading-relaxed">
          Each pill shows its live reel count. Tap a domain or expand <strong>+N more fields</strong> (and <strong>Collapse fields</strong>) to load 25 reels from that discipline plus <strong>Load More Reels</strong>.
        </p>
      </div>

      <div className="rounded-2xl bg-white border border-[#181C3A]/12 p-3.5 space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#181C3A]">
          <Search className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
          <span>Search &amp; Generate Reel Bar</span>
        </div>
        <p className="text-xs text-[#181C3A]/72 leading-relaxed">
          Search across titles, topics, fields, or authors to jump straight to a reel—or enter any topic and hit <strong>Generate Reel</strong>.
        </p>
      </div>
    </div>
  </div>
);

/* Step 3 — Watching Reels & Deep-Dive Study Tools */
const StepStudyTools: React.FC = () => (
  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
    {/* Mini Vertical Reel Mockup */}
    <div className="md:col-span-5 rounded-2xl bg-[#181C3A] text-white p-4 flex flex-col justify-between gap-3 shadow-sm">
      <div className="space-y-2">
        <div className="grid grid-cols-5 gap-1">
          {['Hook', 'Gap', 'Method', 'Evidence', 'Impact'].map((ch, idx) => (
            <div key={ch} className="space-y-1">
              <div
                className={`h-1 rounded-full ${idx <= 1 ? 'bg-[#818CF8]' : 'bg-white/25'}`}
              />
              <span className="block text-[9px] text-white/65 truncate">{ch}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between pt-1">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5]/15 border border-[#34D399]/35 text-[10px] font-semibold text-[#6EE7B7]">
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            Verified 96%
          </span>
          <span className="text-[10px] font-mono text-white/70">1x · 1.25x · 1.5x</span>
        </div>
      </div>

      <div className="my-2 rounded-xl bg-white/8 border border-white/12 p-3.5 text-center space-y-2">
        <div className="w-9 h-9 rounded-full bg-[#4F46E5] mx-auto flex items-center justify-center shadow-md">
          <Play className="w-4 h-4 fill-white ml-0.5" aria-hidden="true" />
        </div>
        <div className="text-xs font-semibold text-white">Fullscreen Animated Storyboard</div>
        <div className="text-[10px] text-white/65">
          Hook → Research Gap → Core Method → Key Evidence → Impact &amp; Limits
        </div>
      </div>

      <div className="flex items-center justify-around pt-1 border-t border-white/12 text-[10px] text-white/80">
        <span className="inline-flex items-center gap-1">
          <Heart className="w-3 h-3 text-[#FDA4AF]" aria-hidden="true" />
          Like
        </span>
        <span className="inline-flex items-center gap-1">
          <Bookmark className="w-3 h-3 text-[#A5B4FC]" aria-hidden="true" />
          Save
        </span>
        <span className="inline-flex items-center gap-1">
          <MessageCircle className="w-3 h-3 text-white/80" aria-hidden="true" />
          Comment
        </span>
      </div>
    </div>

    {/* Study Tools List */}
    <div className="md:col-span-7 flex flex-col justify-between gap-3">
      <div className="rounded-2xl bg-white border border-[#181C3A]/12 p-4 space-y-3 shadow-xs">
        <p className="text-xs sm:text-sm text-[#181C3A]/78 leading-relaxed">
          Tap any reel card to open fullscreen vertical playback with synced narration and clean back navigation.
        </p>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF2FF] text-[#4F46E5] border border-[#4F46E5]/25 text-[11px] font-semibold">
            ELI5
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#4F46E5] text-white text-[11px] font-semibold">
            Practitioner
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#F7F4ED] text-[#181C3A] border border-[#181C3A]/15 text-[11px] font-semibold">
            Scholarly
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
          <div className="flex items-start gap-2">
            <BookOpen className="w-4 h-4 text-[#4F46E5] shrink-0 mt-0.5" aria-hidden="true" />
            <span className="text-[#181C3A]/75">
              <strong>Glossary</strong> definitions for technical terms inside every paper.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <MessageSquare className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
            <span className="text-[#181C3A]/75">
              <strong>Chat</strong> with the paper to clarify methods or findings.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Quote className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" aria-hidden="true" />
            <span className="text-[#181C3A]/75">
              One-tap <strong>Copy BibTeX</strong> and <strong>Copy APA</strong> citations.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <FileText className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" aria-hidden="true" />
            <span className="text-[#181C3A]/75">
              Source <strong>DOI / Open PDF</strong> links plus <strong>Report Fact-Check Issue</strong>.
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-[#EEF2FF] border border-[#4F46E5]/20 px-4 py-3 text-xs text-[#3730A3] leading-relaxed">
        <strong>Guest-friendly:</strong> Anyone can browse, watch, cite, and study freely. Sign in with Google anytime to <strong>Like</strong>, <strong>Save</strong>, <strong>Comment</strong>, and sync across devices.
      </div>
    </div>
  </div>
);

/* Step 4 — Explore Tab & On-Demand Reel Generation */
const StepExplore: React.FC = () => (
  <div className="space-y-4">
    <p className="text-xs sm:text-sm text-[#181C3A]/78 leading-relaxed">
      The <strong>Explore</strong> tab builds a personalized <strong>25-reel stream</strong> (with <strong>Load More Reels</strong>) matched exclusively to the fields and topics you choose.
    </p>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
      {/* Interests Picker Preview */}
      <div className="rounded-2xl bg-white border border-[#181C3A]/15 p-4 space-y-3 shadow-xs">
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#181C3A] text-white text-[11px] font-semibold">
          <Sparkles className="w-3.5 h-3.5 text-[#A5B4FC]" aria-hidden="true" />
          <span>Filter by My Interests</span>
        </div>
        <div className="text-xs font-bold text-[#181C3A]">
          Select Your Research Interests
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {['Computer Science', 'Medicine', 'Physics & Astronomy', 'Neuroscience'].map((t) => (
            <span
              key={t}
              className="px-2.5 py-1 rounded-full bg-[#EEF2FF] border border-[#4F46E5]/25 text-[11px] font-medium text-[#3730A3]"
            >
              {t}
            </span>
          ))}
        </div>
        <p className="text-xs text-[#181C3A]/70 leading-relaxed">
          Updating your interests refreshes Explore automatically with the newest 25 matching reels. Use <strong>Search your curated reels</strong> to narrow further.
        </p>
      </div>

      {/* On-Demand Generation Preview */}
      <div className="rounded-2xl bg-[#EEF2FF] border border-[#4F46E5]/25 p-4 space-y-3 shadow-xs">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3730A3]">
          <Sparkles className="w-4 h-4 text-[#4F46E5]" aria-hidden="true" />
          <span>Generate Reels On Demand</span>
        </div>
        <div className="rounded-xl bg-white border border-[#4F46E5]/20 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] text-[#181C3A]/55">
            <Search className="w-3 h-3" aria-hidden="true" />
            <span>&ldquo;Perovskite Tandems&rdquo;</span>
          </div>
          <div className="text-[11px] font-semibold text-[#181C3A]/80">
            No field or topic matched
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4F46E5] text-white text-[11px] font-semibold">
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            Generate Reel
          </span>
        </div>
        <p className="text-xs text-[#3730A3]/85 leading-relaxed">
          Signed-in users can turn any missing topic into a brand-new animated research reel saved permanently for the whole community.
        </p>
      </div>
    </div>
  </div>
);

/* Step 5 — Library & Curiosity Radar */
const StepLibraryRadar: React.FC = () => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
    {/* Library Card */}
    <div className="rounded-2xl bg-white border border-[#181C3A]/15 p-4 sm:p-5 space-y-3 shadow-xs">
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center shrink-0">
          <Bookmark className="w-4.5 h-4.5" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-base font-bold text-[#181C3A]">My Research Library</h3>
          <span className="text-[10px] font-mono text-[#4F46E5] font-semibold">
            Synced to Your Account
          </span>
        </div>
      </div>

      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/12 w-full">
        <span className="flex-1 text-center px-2 py-1.5 rounded-lg bg-[#181C3A] text-white text-[11px] font-semibold">
          Saved Reels
        </span>
        <span className="flex-1 text-center px-2 py-1.5 rounded-lg text-[#181C3A]/75 text-[11px] font-semibold">
          My Generated Reels
        </span>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
        <span className="px-2 py-0.5 rounded-md bg-[#F7F4ED] border border-[#181C3A]/12 text-[#181C3A]/75">
          Newest First
        </span>
        <span className="px-2 py-0.5 rounded-md bg-[#F7F4ED] border border-[#181C3A]/12 text-[#181C3A]/75">
          Top Trending
        </span>
        <span className="px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#4F46E5] font-semibold">
          25 per page + Load More Reels
        </span>
      </div>

      <p className="text-xs text-[#181C3A]/72 leading-relaxed">
        Every reel you bookmark or generate lives here in two clean tabs with true count badges, instant search, and sorting—always one tap away.
      </p>
    </div>

    {/* Curiosity Radar Card */}
    <div className="rounded-2xl bg-white border border-[#181C3A]/15 p-4 sm:p-5 space-y-3 shadow-xs">
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
          <Compass className="w-4.5 h-4.5" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-base font-bold text-[#181C3A]">Curiosity Radar</h3>
          <span className="text-[10px] font-mono text-[#059669] font-semibold">
            Track Your Learning Footprint
          </span>
        </div>
      </div>

      {/* Crisp static SVG Radar preview */}
      <div className="rounded-xl bg-[#F7F4ED] border border-[#181C3A]/10 py-2 flex items-center justify-center">
        <svg viewBox="0 0 180 120" className="w-44 h-28" aria-hidden="true">
          <polygon
            points="90,14 140,46 122,102 58,102 40,46"
            fill="none"
            stroke="rgba(24,28,58,0.16)"
            strokeWidth="1"
          />
          <polygon
            points="90,34 120,52 109,86 71,86 60,52"
            fill="none"
            stroke="rgba(24,28,58,0.12)"
            strokeWidth="1"
          />
          <polygon
            points="90,22 134,50 110,94 68,84 52,50"
            fill="rgba(79,70,229,0.28)"
            stroke="#4F46E5"
            strokeWidth="2"
          />
          <circle cx="90" cy="22" r="2.8" fill="#4F46E5" />
          <circle cx="134" cy="50" r="2.8" fill="#4F46E5" />
          <circle cx="110" cy="94" r="2.8" fill="#4F46E5" />
          <circle cx="68" cy="84" r="2.8" fill="#4F46E5" />
          <circle cx="52" cy="50" r="2.8" fill="#4F46E5" />
        </svg>
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
        <div className="rounded-lg bg-[#F7F4ED] py-1.5 font-semibold text-[#181C3A]">Viewed</div>
        <div className="rounded-lg bg-[#F7F4ED] py-1.5 font-semibold text-[#181C3A]">Saved</div>
        <div className="rounded-lg bg-[#EEF2FF] py-1.5 font-semibold text-[#4F46E5]">Generated</div>
      </div>

      <p className="text-xs text-[#181C3A]/72 leading-relaxed">
        Maps which of the <strong>26 research fields</strong> you explore most—plus your <strong>Top Fields Explored</strong>—so you can spot learning habits and blind spots.
      </p>
    </div>
  </div>
);

/* Step 6 — Start Exploring */
const StepFinish: React.FC<{
  onWatchLatest: () => void;
  onBrowseAll: () => void;
}> = ({ onWatchLatest, onBrowseAll }) => (
  <div className="py-2 sm:py-4 text-center space-y-5">
    <div className="w-14 h-14 rounded-2xl bg-[#4F46E5] text-white mx-auto flex items-center justify-center shadow-lg shadow-[#4F46E5]/25">
      <Play className="w-7 h-7 fill-white ml-0.5" aria-hidden="true" />
    </div>

    <div className="space-y-2 max-w-lg mx-auto">
      <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#181C3A]">
        You&apos;re All Set to Explore
      </h3>
      <p className="text-xs sm:text-sm text-[#181C3A]/75 leading-relaxed">
        Jump straight into today&apos;s fresh research drops or browse the full catalog across all 26 academic fields.
      </p>
    </div>

    <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
      <button
        type="button"
        onClick={onWatchLatest}
        data-testid="walkthrough-watch-latest-btn"
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-bold shadow-md transition-colors"
      >
        <Play className="w-4 h-4 fill-white" aria-hidden="true" />
        <span>Watch Today&apos;s Latest Reels</span>
      </button>
      <button
        type="button"
        onClick={onBrowseAll}
        data-testid="walkthrough-browse-all-btn"
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-white border border-[#181C3A]/18 hover:border-[#4F46E5] text-[#181C3A] text-sm font-bold transition-colors"
      >
        <Compass className="w-4 h-4 text-[#4F46E5]" aria-hidden="true" />
        <span>Browse All 26 Fields</span>
      </button>
    </div>

    <p className="text-xs text-[#181C3A]/60 max-w-md mx-auto leading-relaxed pt-1">
      Browse freely anytime — sign in with Google whenever you want to save reels, customize Explore, or generate new ones.
    </p>
  </div>
);
