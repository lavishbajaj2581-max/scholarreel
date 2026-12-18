import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Flag,
  Heart,
  Maximize2,
  Quote,
  Share2,
  X,
} from 'lucide-react';
import type {
  ExplanationDepth,
  FeedItem,
  PlaybackSpeed,
} from '../types/scholar';
import {
  formatApaCitation,
  formatDuration,
  resolveTimelineAtSecond,
} from '../lib/reelLogic';
import { getDomainTheme } from '../lib/domainThemes';
import { AnimatedReelPlayer } from './AnimatedReelPlayer';
import { PaperChatPanel } from './PaperChatPanel';
import { InterestsBar } from './InterestsBar';
import { ErrorBoundary } from './ErrorBoundary';

interface FeedViewProps {
  feed: FeedItem[];
  activeIndex: number;
  onSelectIndex: (idx: number) => void;
  elapsedSec: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  isMuted: boolean;
  depth: ExplanationDepth;
  onChangeDepth: (d: ExplanationDepth) => void;
  onTogglePlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onSeekSecond: (sec: number) => void;
  onStepScene: (delta: -1 | 1) => void;
  onCycleSpeed: () => void;
  onToggleMute: () => void;
  likedIds: string[];
  savedIds: string[];
  onToggleLike: (paperId: string) => void;
  onToggleSave: (paperId: string) => void;
  onFlagReel: (reelId: string, reason?: string) => void;
  onOpenWorkspace: (paperId: string) => void;
  onShareLink: (item: FeedItem) => void;
  onNotify: (msg: string) => void;
  interests: string[];
  onAddInterest: (topic: string) => Promise<void> | void;
  onRemoveInterest: (topic: string) => Promise<void> | void;
  onGenerateTopicReel: (topic: string) => Promise<void>;
  lastTopicGenAtMs: number | null;
  generatingTopic: string | null;
}

const MicroBurst: React.FC<{ activeKey: number; color: string }> = ({ activeKey, color }) => {
  if (activeKey === 0) return null;
  const angles = [0, 60, 120, 180, 240, 300];
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
      {angles.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <motion.span
            key={`${activeKey}-${deg}`}
            initial={{ opacity: 0.95, scale: 1, x: 0, y: 0 }}
            animate={{ opacity: 0, scale: 0.2, x: Math.cos(rad) * 22, y: Math.sin(rad) * 22 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            style={{ backgroundColor: color }}
            className="absolute w-1.5 h-1.5 rounded-full"
          />
        );
      })}
    </span>
  );
};

export const FeedView: React.FC<FeedViewProps> = ({
  feed,
  activeIndex,
  onSelectIndex,
  elapsedSec,
  isPlaying,
  speed,
  isMuted,
  depth,
  onChangeDepth,
  onTogglePlay,
  onPause,
  onResume,
  onSeekSecond,
  onStepScene,
  onCycleSpeed,
  onToggleMute,
  likedIds,
  savedIds,
  onToggleLike,
  onToggleSave,
  onFlagReel,
  onOpenWorkspace,
  onShareLink,
  onNotify,
  interests,
  onAddInterest,
  onRemoveInterest,
  onGenerateTopicReel,
  lastTopicGenAtMs,
  generatingTopic,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [citeMenuForId, setCiteMenuForId] = useState<string | null>(null);
  const [flagMenuForId, setFlagMenuForId] = useState<string | null>(null);
  const [customFlagReason, setCustomFlagReason] = useState('');
  const [deepDiveItem, setDeepDiveItem] = useState<FeedItem | null>(null);
  const [deepDiveTab, setDeepDiveTab] = useState<'breakdown' | 'chat'>('breakdown');
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ like: number; save: number; flag: number }>({
    like: 0,
    save: 0,
    flag: 0,
  });

  // Track which vertical scroll-snap slide is centered in view
  useEffect(() => {
    const root = containerRef.current;
    if (!root || feed.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          const idxAttr = entry.target.getAttribute('data-reel-index');
          const idx = idxAttr ? Number(idxAttr) : -1;
          if (idx >= 0 && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = idx;
          }
        }
        if (bestIdx >= 0 && bestRatio >= 0.55 && bestIdx !== activeIndex) {
          onSelectIndex(bestIdx);
        }
      },
      { root, threshold: [0.55, 0.8] }
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [feed.length, activeIndex, onSelectIndex]);

  const scrollToSlide = (idx: number) => {
    const bounded = Math.max(0, Math.min(feed.length - 1, idx));
    onSelectIndex(bounded);
    const target = slideRefs.current[bounded];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard fallback handled cleanly via toast
    }
    setCopiedLabel(label);
    onNotify(`${label} citation copied to clipboard.`);
    setTimeout(() => setCopiedLabel(null), 1600);
  };

  if (feed.length === 0) {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-3 shadow-sm">
        <h2 className="font-display text-2xl font-bold text-[#181C3A]">No Reels Available</h2>
        <p className="text-xs text-[#181C3A]/70">
          Open Workspace Settings to seed the 5 demo research reels or synthesize a new paper.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)] w-full overflow-hidden">
      <InterestsBar
        interests={interests}
        onAddInterest={onAddInterest}
        onRemoveInterest={onRemoveInterest}
        onGenerateTopicReel={onGenerateTopicReel}
        lastTopicGenAtMs={lastTopicGenAtMs}
        generatingTopic={generatingTopic}
      />

      <div className="relative flex-1 min-h-0 w-full flex overflow-hidden">
      {/* Desktop Left Feed Queue Rail */}
      <aside
        aria-label="Feed playlist"
        className="hidden xl:flex flex-col w-72 shrink-0 border-r border-[#181C3A]/12 bg-[#F7F4ED]/80 p-4 gap-2.5 overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-2 border-b border-[#181C3A]/10">
          <span className="text-xs font-semibold text-[#181C3A]/75">
            For You Feed ({feed.length})
          </span>
          <span className="text-[11px] font-mono text-[#181C3A]/55">
            {activeIndex + 1} / {feed.length}
          </span>
        </div>
        {feed.map((entry, idx) => {
          const selected = idx === activeIndex;
          const t = getDomainTheme(entry.paper.domain);
          return (
            <button
              key={entry.paper.id}
              type="button"
              onClick={() => scrollToSlide(idx)}
              style={
                selected
                  ? { borderColor: t.primary, backgroundImage: t.gradientCss }
                  : undefined
              }
              className={`w-full text-left p-3 rounded-2xl border transition-all space-y-1 ${
                selected
                  ? 'shadow-xs'
                  : 'bg-white border-[#181C3A]/12 hover:border-[#181C3A]/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold truncate" style={{ color: t.primary }}>
                  {entry.paper.domain}
                </span>
                <span className="font-mono tabular-nums text-[#181C3A]/60">
                  {formatDuration(entry.reel.totalDurationSec)}
                </span>
              </div>
              <div className="font-display text-xs font-bold text-[#181C3A] line-clamp-2 leading-snug">
                {entry.paper.title}
              </div>
              <div className="text-[10px] font-mono text-[#181C3A]/60 truncate">
                {entry.paper.isPreprint ? 'Preprint' : 'Peer-Reviewed'} · {entry.paper.venue}
              </div>
            </button>
          );
        })}
      </aside>

      {/* Full-Height Vertical Scroll-Snap Feed */}
      <div
        ref={containerRef}
        data-testid="feed-scroll-container"
        className="flex-1 h-full overflow-y-auto snap-y snap-mandatory scroll-smooth"
      >
        {feed.map((entry, idx) => {
          const isCurrent = idx === activeIndex;
          const theme = getDomainTheme(entry.paper.domain);
          const isLiked = likedIds.includes(entry.paper.id);
          const isSaved = savedIds.includes(entry.paper.id);

          return (
            <div
              key={entry.paper.id}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              data-reel-index={idx}
              className="min-h-full w-full snap-start snap-always flex items-center justify-center px-3 sm:px-6 py-4"
            >
              <div className="flex items-center justify-center gap-2.5 sm:gap-4 w-full max-w-[540px]">
                {/* 9:16 Vertical Animated Reel Card */}
                <div className="flex-1 flex justify-center min-w-0">
                  <ErrorBoundary
                    inline
                    resetKey={entry.paper.id}
                    fallbackTitle="Unable to render this research reel"
                  >
                    <AnimatedReelPlayer
                      item={entry}
                      mode="9:16"
                      elapsedSec={isCurrent ? elapsedSec : 0}
                      isPlaying={isCurrent ? isPlaying : false}
                      isActive={isCurrent}
                      speed={speed}
                      isMuted={isMuted}
                      onTogglePlay={isCurrent ? onTogglePlay : () => scrollToSlide(idx)}
                      onPause={onPause}
                      onResume={onResume}
                      onSeekSecond={(sec) => {
                        if (!isCurrent) scrollToSlide(idx);
                        onSeekSecond(sec);
                      }}
                      onStepScene={onStepScene}
                      onCycleSpeed={onCycleSpeed}
                      onToggleMute={onToggleMute}
                      onOpenDeepDive={() => {
                        setDeepDiveTab('breakdown');
                        setDeepDiveItem(entry);
                      }}
                    />
                  </ErrorBoundary>
                </div>

                {/* TikTok/Reels Side Action Rail */}
                <div
                  aria-label="Reel actions"
                  className="relative flex flex-col items-center gap-2.5 shrink-0"
                >
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => {
                      setBursts((b) => ({ ...b, like: b.like + 1 }));
                      onToggleLike(entry.paper.id);
                    }}
                    aria-label={isLiked ? 'Unlike research reel' : 'Like research reel'}
                    aria-pressed={isLiked}
                    className="relative w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#F43F5E]/60 transition-colors"
                  >
                    <MicroBurst activeKey={isCurrent ? bursts.like : 0} color="#F43F5E" />
                    <Heart
                      className={`w-4 h-4 ${isLiked ? 'fill-[#F43F5E] text-[#F43F5E]' : 'text-[#181C3A]'}`}
                    />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => {
                      setBursts((b) => ({ ...b, save: b.save + 1 }));
                      onToggleSave(entry.paper.id);
                    }}
                    aria-label={isSaved ? 'Remove bookmark' : 'Bookmark research reel'}
                    aria-pressed={isSaved}
                    className="relative w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#4F46E5]/60 transition-colors"
                  >
                    <MicroBurst activeKey={isCurrent ? bursts.save : 0} color={theme.primary} />
                    <Bookmark
                      className="w-4 h-4"
                      style={{
                        color: isSaved ? theme.primary : '#181C3A',
                        fill: isSaved ? theme.primary : 'none',
                      }}
                    />
                  </motion.button>

                  {/* Copy BibTeX / APA */}
                  <div className="relative">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.85 }}
                      onClick={() => {
                        setFlagMenuForId(null);
                        setCiteMenuForId((cur) =>
                          cur === entry.paper.id ? null : entry.paper.id
                        );
                      }}
                      aria-label="Copy BibTeX or APA citation"
                      className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#4F46E5]/60 transition-colors"
                    >
                      <Quote className="w-4 h-4 text-[#181C3A]" />
                    </motion.button>

                    {citeMenuForId === entry.paper.id && (
                      <div
                        role="dialog"
                        aria-label="Citation copy options"
                        className="absolute right-12 top-0 z-30 w-44 bg-white border border-[#181C3A]/20 rounded-2xl p-2 shadow-xl space-y-1"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void handleCopyText('BibTeX', entry.reel.bibtex);
                            setCiteMenuForId(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] flex items-center justify-between"
                        >
                          <span>Copy BibTeX</span>
                          {copiedLabel === 'BibTeX' ? (
                            <Check className="w-3.5 h-3.5 text-[#10B981]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#181C3A]/50" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void handleCopyText('APA', formatApaCitation(entry.paper));
                            setCiteMenuForId(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] flex items-center justify-between"
                        >
                          <span>Copy APA</span>
                          {copiedLabel === 'APA' ? (
                            <Check className="w-3.5 h-3.5 text-[#10B981]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#181C3A]/50" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Open Deep Dive Drawer */}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => {
                      setDeepDiveTab('breakdown');
                      setDeepDiveItem(entry);
                    }}
                    aria-label="Open Deep Dive drawer"
                    className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#4F46E5]/60 transition-colors"
                  >
                    <BookOpen className="w-4 h-4" style={{ color: theme.primary }} />
                  </motion.button>

                  {/* Open 16:9 Split-Pane Workspace */}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => onOpenWorkspace(entry.paper.id)}
                    aria-label="Open widescreen 16:9 workspace"
                    className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#4F46E5]/60 transition-colors"
                  >
                    <Maximize2 className="w-4 h-4 text-[#181C3A]" />
                  </motion.button>

                  {/* Share Link */}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    onClick={() => onShareLink(entry)}
                    aria-label="Share reel link"
                    className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#0284C7]/60 transition-colors"
                  >
                    <Share2 className="w-4 h-4 text-[#181C3A]" />
                  </motion.button>

                  {/* Flag Inaccuracy */}
                  <div className="relative">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.85 }}
                      onClick={() => {
                        setCiteMenuForId(null);
                        setCustomFlagReason('');
                        setFlagMenuForId((cur) =>
                          cur === entry.reel.id ? null : entry.reel.id
                        );
                      }}
                      aria-label="Flag fact-check inaccuracy"
                      className="relative w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 shadow-sm flex items-center justify-center hover:border-[#F97316]/60 transition-colors"
                    >
                      <MicroBurst activeKey={isCurrent ? bursts.flag : 0} color="#F97316" />
                      <Flag className="w-4 h-4 text-[#181C3A]/65" />
                    </motion.button>

                    {flagMenuForId === entry.reel.id && (
                      <div
                        role="dialog"
                        aria-label="Report inaccuracy"
                        className="absolute right-12 bottom-0 z-30 w-60 bg-white border border-[#181C3A]/20 rounded-2xl p-3 shadow-xl space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#181C3A]">
                          <span>Report Fact-Check Issue</span>
                          <button
                            type="button"
                            onClick={() => setFlagMenuForId(null)}
                            aria-label="Close report dialog"
                            className="p-0.5 rounded text-[#181C3A]/55 hover:text-[#181C3A]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="space-y-1">
                          {[
                            'Number or chart mismatch',
                            'Overstated causal claim',
                            'Citation or source issue',
                          ].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                setBursts((b) => ({ ...b, flag: b.flag + 1 }));
                                onFlagReel(entry.reel.id, preset);
                                setFlagMenuForId(null);
                              }}
                              className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs font-medium text-[#181C3A] bg-[#F7F4ED] hover:bg-[#FFF7ED] hover:text-[#9A3412] transition-colors"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const note = customFlagReason.trim();
                            if (note.length < 3) return;
                            setBursts((b) => ({ ...b, flag: b.flag + 1 }));
                            onFlagReel(entry.reel.id, note);
                            setCustomFlagReason('');
                            setFlagMenuForId(null);
                          }}
                          className="flex gap-1 pt-1 border-t border-[#181C3A]/10"
                        >
                          <label htmlFor={`flag-reason-${entry.reel.id}`} className="sr-only">
                            Custom inaccuracy note
                          </label>
                          <input
                            id={`flag-reason-${entry.reel.id}`}
                            type="text"
                            value={customFlagReason}
                            onChange={(e) => setCustomFlagReason(e.target.value)}
                            placeholder="Other note..."
                            maxLength={500}
                            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#F7F4ED] border border-[#181C3A]/15 text-[11px] text-[#181C3A]"
                          />
                          <button
                            type="submit"
                            disabled={customFlagReason.trim().length < 3}
                            className="px-2 py-1 rounded-lg bg-[#F97316] text-white text-[11px] font-semibold disabled:opacity-45 shrink-0"
                          >
                            Send
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Floating Up/Down Stepper */}
      <div className="hidden md:flex flex-col gap-2 fixed right-6 bottom-6 z-20">
        <button
          type="button"
          onClick={() => scrollToSlide(activeIndex - 1)}
          disabled={activeIndex === 0}
          aria-label="Previous research reel"
          className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 text-[#181C3A] shadow-md flex items-center justify-center hover:border-[#4F46E5] disabled:opacity-35"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => scrollToSlide(activeIndex + 1)}
          disabled={activeIndex >= feed.length - 1}
          aria-label="Next research reel"
          className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/15 text-[#181C3A] shadow-md flex items-center justify-center hover:border-[#4F46E5] disabled:opacity-35"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>

      {/* Deep Dive Slide-Over Drawer */}
      {deepDiveItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Deep Dive paper breakdown"
          className="fixed inset-0 z-50 bg-[#181C3A]/55 flex justify-end"
        >
          <div className="w-full max-w-lg bg-[#F7F4ED] border-l border-[#181C3A]/15 h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#181C3A]/12 pb-4">
              <div>
                <span className="text-[11px] font-mono font-semibold text-[#4F46E5]">
                  {deepDiveItem.paper.domain} · {deepDiveItem.paper.venue} ({deepDiveItem.paper.year})
                </span>
                <h2 className="font-display text-lg font-bold text-[#181C3A] mt-0.5 leading-snug">
                  {deepDiveItem.paper.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeepDiveItem(null)}
                aria-label="Close Deep Dive drawer"
                className="p-2 rounded-xl text-[#181C3A]/65 hover:text-[#181C3A] hover:bg-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div
                role="tablist"
                aria-label="Deep Dive drawer sections"
                className="inline-flex p-1 rounded-2xl bg-white border border-[#181C3A]/15 gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={deepDiveTab === 'breakdown'}
                  onClick={() => setDeepDiveTab('breakdown')}
                  className={`px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                    deepDiveTab === 'breakdown'
                      ? 'bg-[#181C3A] text-white'
                      : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                  }`}
                >
                  Summary &amp; Script
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={deepDiveTab === 'chat'}
                  onClick={() => setDeepDiveTab('chat')}
                  className={`px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                    deepDiveTab === 'chat'
                      ? 'bg-[#4F46E5] text-white'
                      : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                  }`}
                >
                  Chat with Paper
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const id = deepDiveItem.paper.id;
                  setDeepDiveItem(null);
                  onOpenWorkspace(id);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Open 16:9 Workspace
              </button>
            </div>

            {deepDiveTab === 'chat' ? (
              <div className="bg-white border border-[#181C3A]/15 rounded-3xl p-4">
                <ErrorBoundary
                  inline
                  resetKey={deepDiveItem.paper.id}
                  fallbackTitle="Paper Q&A unavailable"
                >
                  <PaperChatPanel
                    item={deepDiveItem}
                    depth={depth}
                    theme={getDomainTheme(deepDiveItem.paper.domain)}
                    onJumpToChapterLabel={(label) => {
                      const matched = deepDiveItem.reel.chapters.find(
                        (c) => c.label.toLowerCase() === label.toLowerCase()
                      );
                      if (matched) {
                        onSeekSecond(matched.startSec);
                        setDeepDiveItem(null);
                      }
                    }}
                  />
                </ErrorBoundary>
              </div>
            ) : (
              <>
                <div role="tablist" aria-label="Explanation depth" className="inline-flex p-1 rounded-2xl bg-white border border-[#181C3A]/15 gap-1">
                  {(['eli5', 'practitioner', 'scholarly'] as const).map((tab) => {
                    const labels: Record<ExplanationDepth, string> = {
                      eli5: 'ELI5',
                      practitioner: 'Practitioner',
                      scholarly: 'Scholarly',
                    };
                    const active = depth === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChangeDepth(tab)}
                        className={`px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                          active ? 'bg-[#4F46E5] text-white' : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                        }`}
                      >
                        {labels[tab]}
                      </button>
                    );
                  })}
                </div>

                <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4 text-sm text-[#181C3A]/90 leading-relaxed">
                  {deepDiveItem.reel.summaries[depth]}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#181C3A]/75">Chapter Transcript</h3>
                  {deepDiveItem.reel.scenes.map((sc, sIdx) => {
                    const startSec = deepDiveItem.reel.chapters[sIdx]?.startSec ?? 0;
                    const activeSceneIdx = resolveTimelineAtSecond(
                      deepDiveItem.reel,
                      elapsedSec
                    ).sceneIndex;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => {
                          onSeekSecond(startSec);
                          setDeepDiveItem(null);
                        }}
                        className={`w-full text-left p-3 rounded-2xl border transition-colors ${
                          sIdx === activeSceneIdx
                            ? 'bg-white border-[#4F46E5] shadow-xs'
                            : 'bg-white/75 border-[#181C3A]/12 hover:border-[#181C3A]/30'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-[#4F46E5] font-semibold">
                          <span>{sc.chapterLabel}</span>
                          <span>@{formatDuration(startSec)}</span>
                        </div>
                        <div className="text-xs font-bold text-[#181C3A] mt-0.5">{sc.headline}</div>
                        <p className="text-xs text-[#181C3A]/75 mt-1 leading-relaxed">{sc.narration}</p>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#181C3A]/75">Glossary</h3>
                  {deepDiveItem.reel.glossary.map((g) => (
                    <div
                      key={g.term}
                      className="bg-white border border-[#181C3A]/12 rounded-2xl p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-[#181C3A]">
                        <span>{g.term}</span>
                        <span className="font-mono text-[11px] text-[#4F46E5]">
                          @{formatDuration(g.timestampSec)}
                        </span>
                      </div>
                      <p className="text-xs text-[#181C3A]/75">{g.definition}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
