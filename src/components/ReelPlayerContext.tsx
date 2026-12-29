import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Copy,
  Heart,
  Maximize2,
  MessageCircle,
  Quote,
  Share2,
} from 'lucide-react';
import type { FeedItem, ExplanationDepth, PlaybackSpeed } from '../types/scholar';
import { getDomainTheme } from '../lib/domainThemes';
import { formatApaCitation, formatDuration } from '../lib/reelLogic';
import {
  getDisplayEngagementCounts,
  resolveReelDocId,
  type ReelEngagementOverride,
  type ReelEngagementOverrideMap,
} from '../lib/engagement';
import {
  getSharedAudioElement,
  primeAndPlaySharedAudio,
  stopAllSharedAudio,
  unlockSharedAudio,
} from '../lib/ttsEngine';
import {
  cancelOtherWarmAudio,
  ensureAudioOriginPreconnect,
  getWarmAudioUrlSync,
  warmAudio,
} from '../utils/audioCache';
import { extractReelSeoContent, getReelSeoSlug } from '../lib/seo';
import { useAuth, type SignInReason } from '../contexts/AuthContext';
import { AnimatedReelPlayer } from './AnimatedReelPlayer';
import { CommentsTrayContent } from './CommentsTrayContent';
import { ErrorBoundary } from './ErrorBoundary';

const FULLSCREEN_AUDIO_OWNER_ID = 'global-fullscreen-modal';

interface ReelPlayerContextType {
  openFullscreenReel: (
    item: FeedItem,
    contextList?: FeedItem[],
    index?: number,
    initialDrawerTab?: 'breakdown' | 'chat' | 'cite' | null
  ) => void;
  closeFullscreenReel: () => void;
  activeFullscreenItem: FeedItem | null;
  engagementOverrides: ReelEngagementOverrideMap;
  setEngagementCount: (
    reelDocId: string,
    field: keyof ReelEngagementOverride,
    value: number
  ) => void;
  adjustEngagementCount: (
    reelDocId: string,
    field: keyof ReelEngagementOverride,
    delta: 1 | -1
  ) => void;
}

const ReelPlayerContext = createContext<ReelPlayerContextType | null>(null);

export const useReelPlayer = () => {
  const context = useContext(ReelPlayerContext);
  if (!context) {
    throw new Error('useReelPlayer must be used within a ReelPlayerProvider');
  }
  return context;
};

interface ReelPlayerProviderProps {
  children: React.ReactNode;
  feedItems?: FeedItem[];
  likedIds: string[];
  savedIds: string[];
  engagementOverrides?: ReelEngagementOverrideMap;
  onSetEngagementCount?: (
    reelDocId: string,
    field: keyof ReelEngagementOverride,
    value: number
  ) => void;
  onAdjustEngagementCount?: (
    reelDocId: string,
    field: keyof ReelEngagementOverride,
    delta: 1 | -1
  ) => void;
  onToggleLike: (reelDocId: string) => void;
  onToggleSave: (reelDocId: string) => void;
  onReelViewed?: (reelId: string) => void;
  onRequireSignIn?: (reason?: SignInReason) => void;
  autoOpenItem?: FeedItem | null;
  onConsumeAutoOpenItem?: () => void;
  onOpenWorkspace: (paperId: string) => void;
  onShareLink: (item: FeedItem) => void;
  onNotify: (msg: string) => void;
  depth: ExplanationDepth;
  onChangeDepth: (d: ExplanationDepth) => void;
  speed: PlaybackSpeed;
  isMuted: boolean;
  onToggleMute: () => void;
  onCycleSpeed: () => void;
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
            animate={{ opacity: 0, scale: 0.2, x: Math.cos(rad) * 20, y: Math.sin(rad) * 20 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            style={{ backgroundColor: color }}
            className="absolute w-1.5 h-1.5 rounded-full"
          />
        );
      })}
    </span>
  );
};

export const ReelPlayerProvider: React.FC<ReelPlayerProviderProps> = ({
  children,
  feedItems = [],
  likedIds,
  savedIds,
  engagementOverrides = {},
  onSetEngagementCount,
  onAdjustEngagementCount,
  onToggleLike,
  onToggleSave,
  onReelViewed,
  onRequireSignIn,
  autoOpenItem = null,
  onConsumeAutoOpenItem,
  onOpenWorkspace,
  onShareLink,
  onNotify,
  depth,
  speed,
  isMuted,
  onToggleMute,
  onCycleSpeed,
}) => {
  const [fullscreenState, setFullscreenState] = useState<{
    item: FeedItem | null;
    list: FeedItem[];
    index: number;
  }>({
    item: null,
    list: [],
    index: 0,
  });

  const { currentUser, showSignInModal, openSignInModal } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);

  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [seekRevision, setSeekRevision] = useState(0);
  const [fullscreenDrawerTab, setFullscreenDrawerTab] = useState<'breakdown' | 'chat' | 'cite' | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ like: number; save: number }>({ like: 0, save: 0 });

  const pushedModalHistoryRef = useRef<boolean>(false);
  const previousTitleRef = useRef<string | null>(null);
  const prevBodyOverflowRef = useRef<string | null>(null);
  const itemRef = useRef(fullscreenState.item);
  itemRef.current = fullscreenState.item;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const speedRef = useRef(speed);
  speedRef.current = speed;

  // Create persistent app-root singleton HTMLAudioElement once
  useEffect(() => {
    getSharedAudioElement();
  }, []);

  // Preconnect to Supabase Storage CDN origin as soon as any reel with audioUrl is available
  const firstFeedAudioUrl = feedItems.find((entry) => Boolean(entry.reel.audioUrl))?.reel.audioUrl || '';
  useEffect(() => {
    if (firstFeedAudioUrl) {
      ensureAudioOriginPreconnect(firstFeedAudioUrl);
    }
  }, [firstFeedAudioUrl]);

  const closeFullscreen = useCallback((fromPopState = false) => {
    if (!itemRef.current) return;
    setFullscreenState({ item: null, list: [], index: 0 });
    setFullscreenDrawerTab(null);
    stopAllSharedAudio();
    setIsPlaying(false);
    setElapsedSec(0);

    if (typeof document !== 'undefined') {
      document.body.style.overflow = prevBodyOverflowRef.current ?? '';
      prevBodyOverflowRef.current = null;
      if (previousTitleRef.current) {
        document.title = previousTitleRef.current;
        previousTitleRef.current = null;
      }
    }

    if (!fromPopState && pushedModalHistoryRef.current) {
      pushedModalHistoryRef.current = false;
      window.history.back();
    } else {
      pushedModalHistoryRef.current = false;
    }
  }, []);

  const noopSetEngagementCount = useCallback(
    (_reelDocId: string, _field: keyof ReelEngagementOverride, _value: number) => {},
    []
  );
  const noopAdjustEngagementCount = useCallback(
    (_reelDocId: string, _field: keyof ReelEngagementOverride, _delta: 1 | -1) => {},
    []
  );
  const setEngagementCount = onSetEngagementCount ?? noopSetEngagementCount;
  const adjustEngagementCount = onAdjustEngagementCount ?? noopAdjustEngagementCount;

  const openFullscreenReel = useCallback(
    (
      item: FeedItem,
      contextList: FeedItem[] = [item],
      index = 0,
      initialDrawerTab: 'breakdown' | 'chat' | 'cite' | null = null
    ) => {
      unlockSharedAudio();

      // Start playback synchronously inside openFullscreenReel (before modal animation / useEffect)
      if (initialDrawerTab === null && !isMutedRef.current && item.reel.audioUrl) {
        const warmBlobUrl = getWarmAudioUrlSync(item.reel.audioUrl);
        primeAndPlaySharedAudio({
          ownerId: FULLSCREEN_AUDIO_OWNER_ID,
          src: warmBlobUrl || item.reel.audioUrl,
          canonicalUrl: item.reel.audioUrl,
          playbackRate: speedRef.current,
          startAtSec: 0,
        });
      }

      if (typeof document !== 'undefined') {
        if (prevBodyOverflowRef.current === null) {
          prevBodyOverflowRef.current = document.body.style.overflow;
        }
        document.body.style.overflow = 'hidden';
        if (previousTitleRef.current === null) {
          previousTitleRef.current = document.title;
        }
        document.title = extractReelSeoContent(item).metaTitle;
      }
      setFullscreenDrawerTab(initialDrawerTab);
      setElapsedSec(0);
      setSeekRevision((r) => r + 1);
      onReelViewed?.(resolveReelDocId(item));

      if (!pushedModalHistoryRef.current && typeof window !== 'undefined') {
        const slug = getReelSeoSlug(item.paper, item.reel);
        window.history.pushState(
          { fullscreenReelOpen: true, reelId: item.paper.id },
          '',
          `/reel/${encodeURIComponent(slug)}`
        );
        pushedModalHistoryRef.current = true;
      }

      setFullscreenState({
        item,
        list: contextList.length > 0 ? contextList : [item],
        index: Math.max(0, index),
      });
      setIsPlaying(initialDrawerTab === null);
    },
    [onReelViewed]
  );

  // Predictive prefetch: while Reel N plays inside Fullscreen, wait 2.5s then warm ONLY Reel N+1
  const nextPrefetchAudioUrl =
    fullscreenState.item && isPlaying && !isMuted
      ? fullscreenState.list[fullscreenState.index + 1]?.reel.audioUrl || ''
      : '';
  useEffect(() => {
    cancelOtherWarmAudio(nextPrefetchAudioUrl || null);
    if (!nextPrefetchAudioUrl) return;
    const timer = window.setTimeout(() => {
      void warmAudio(nextPrefetchAudioUrl);
    }, 2500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [nextPrefetchAudioUrl]);

  useEffect(() => {
    if (!showSignInModal) return;
    setIsPlaying(false);
    stopAllSharedAudio();
  }, [showSignInModal]);

  useEffect(() => {
    if (!autoOpenItem) return;
    openFullscreenReel(autoOpenItem, [autoOpenItem], 0, null);
    onConsumeAutoOpenItem?.();
  }, [autoOpenItem, openFullscreenReel, onConsumeAutoOpenItem]);

  useEffect(() => {
    const handlePopState = () => {
      if (itemRef.current) {
        closeFullscreen(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [closeFullscreen]);

  useEffect(() => {
    if (!fullscreenState.item || showSignInModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fullscreenDrawerTab) {
          setFullscreenDrawerTab(null);
        } else {
          closeFullscreen(false);
        }
      } else if (e.key === ' ' && !fullscreenDrawerTab) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenState.item, fullscreenDrawerTab, closeFullscreen, showSignInModal]);

  const activeItem = fullscreenState.item
    ? feedItems.find(
        (f) => f.reel.id === fullscreenState.item?.reel.id || f.paper.id === fullscreenState.item?.paper.id
      ) ?? fullscreenState.item
    : null;
  const activeReelDocId = activeItem ? resolveReelDocId(activeItem) : '';
  const isLiked = activeItem
    ? likedIds.includes(activeReelDocId) || likedIds.includes(activeItem.paper.id)
    : false;
  const isSaved = activeItem
    ? savedIds.includes(activeReelDocId) || savedIds.includes(activeItem.paper.id)
    : false;
  const { likeCount, saveCount, commentCount } = activeItem
    ? getDisplayEngagementCounts(activeItem.reel, engagementOverrides, activeReelDocId)
    : { likeCount: 0, saveCount: 0, commentCount: 0 };
  const theme = activeItem ? getDomainTheme(activeItem.paper.domain) : getDomainTheme('Science');

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback
    }
    setCopiedLabel(label);
    onNotify(`${label} citation copied.`);
    setTimeout(() => setCopiedLabel(null), 1600);
  };

  return (
    <ReelPlayerContext.Provider
      value={{
        openFullscreenReel,
        closeFullscreenReel: () => closeFullscreen(false),
        activeFullscreenItem: activeItem,
        engagementOverrides,
        setEngagementCount,
        adjustEngagementCount,
      }}
    >
      {children}

      <AnimatePresence>
        {activeItem && (
          <motion.div
            key={`fullscreen-modal-${activeItem.paper.id}`}
            role="dialog"
            aria-modal="true"
            aria-label={`Fullscreen reel: ${activeItem.paper.title}`}
            data-testid="fullscreen-reel-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[60] h-[100dvh] w-screen bg-black flex flex-col overflow-hidden"
          >
            {/* Top Bar */}
            <div className="px-3 sm:px-6 pt-3 pb-2 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                data-testid="fullscreen-back-button"
                aria-label="Back"
                onClick={() => closeFullscreen(false)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <div className="min-w-0 flex-1 text-center px-2">
                <div className="text-xs font-display font-bold text-white truncate">
                  {activeItem.paper.title}
                </div>
                <div className="text-[10px] font-mono text-white/65 truncate">
                  {activeItem.paper.domain} · {activeItem.paper.venue}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const targetId = activeItem.paper.id;
                  closeFullscreen(false);
                  onOpenWorkspace(targetId);
                }}
                aria-label="Open 16:9 widescreen workspace"
                className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Workspace</span>
              </button>
            </div>

            {/* Stage */}
            <div className="flex-1 min-h-0 px-2 sm:px-6 pb-2 flex items-center justify-center">
              <ErrorBoundary inline resetKey={activeItem.paper.id} fallbackTitle="Unable to render fullscreen reel">
                <AnimatedReelPlayer
                  item={activeItem}
                  mode="9:16"
                  variant="fullscreen"
                  audioOwnerId={FULLSCREEN_AUDIO_OWNER_ID}
                  elapsedSec={elapsedSec}
                  isPlaying={isPlaying}
                  isActive={true}
                  seekRevision={seekRevision}
                  speed={speed}
                  isMuted={isMuted}
                  onTogglePlay={() => setIsPlaying((p) => !p)}
                  onPause={() => setIsPlaying(false)}
                  onResume={() => setIsPlaying(true)}
                  onSeekSecond={(sec) => {
                    setElapsedSec(sec);
                    setSeekRevision((r) => r + 1);
                  }}
                  onElapsedChange={setElapsedSec}
                  onPlaybackComplete={() => setIsPlaying(false)}
                  onStepScene={() => {
                    setElapsedSec(0);
                  }}
                  onCycleSpeed={onCycleSpeed}
                  onToggleMute={onToggleMute}
                  onOpenDeepDive={() => setFullscreenDrawerTab('breakdown')}
                  onSingleTap={() => setIsPlaying((p) => !p)}
                  onDoubleTap={() => {
                    if (!isSignedIn) {
                      setIsPlaying(false);
                      stopAllSharedAudio();
                      openSignInModal('like');
                      return;
                    }
                    setBursts((b) => ({ ...b, like: b.like + 1 }));
                    onToggleLike(activeReelDocId);
                  }}
                />
              </ErrorBoundary>
            </div>

            {/* Bottom Action Tray */}
            <div className="px-2 sm:px-3 pb-3 pt-1 flex items-center justify-center shrink-0">
              <div
                data-testid="fullscreen-bottom-action-bar"
                className="max-w-[460px] w-full bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl px-1.5 sm:px-2 py-1 flex items-center justify-between gap-0.5 text-white"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => {
                    if (!isSignedIn) {
                      setIsPlaying(false);
                      stopAllSharedAudio();
                      openSignInModal('like');
                      return;
                    }
                    setBursts((b) => ({ ...b, like: b.like + 1 }));
                    onToggleLike(activeReelDocId);
                  }}
                  aria-label={isLiked ? 'Unlike' : 'Like'}
                  className="relative min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  <MicroBurst activeKey={bursts.like} color="#F43F5E" />
                  <Heart className={`w-4 h-4 shrink-0 ${isLiked ? 'fill-[#F43F5E] text-[#F43F5E]' : 'text-white'}`} />
                  <span className="font-mono tabular-nums text-[11px]">{likeCount}</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => {
                    if (!isSignedIn) {
                      setIsPlaying(false);
                      stopAllSharedAudio();
                      openSignInModal('save');
                      return;
                    }
                    setBursts((b) => ({ ...b, save: b.save + 1 }));
                    onToggleSave(activeReelDocId);
                  }}
                  aria-label={isSaved ? 'Unsave' : 'Save'}
                  className="relative min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  <MicroBurst activeKey={bursts.save} color={theme.primary} />
                  <Bookmark className={`w-4 h-4 shrink-0 ${isSaved ? 'fill-[#818CF8] text-[#818CF8]' : 'text-white'}`} />
                  <span className="font-mono tabular-nums text-[11px]">{saveCount}</span>
                </motion.button>

                <button
                  type="button"
                  onClick={() => setFullscreenDrawerTab('chat')}
                  aria-label={`Comments (${commentCount})`}
                  className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span className="font-mono tabular-nums text-[11px]">{commentCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFullscreenDrawerTab('cite')}
                  className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  <Quote className="w-4 h-4 shrink-0" />
                  <span className="text-[11px]">Cite</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFullscreenDrawerTab('breakdown')}
                  className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span className="text-[11px]">Deep Dive</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onShareLink(activeItem);
                  }}
                  aria-label="Share"
                  className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>

            {/* Slide-Up Drawer */}
            <AnimatePresence>
              {fullscreenDrawerTab && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setFullscreenDrawerTab(null)}
                  className="fixed inset-0 z-[60] bg-black/60 flex items-end justify-center"
                >
                  <motion.div
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-2xl bg-[#F7F4ED] text-[#181C3A] rounded-t-3xl max-h-[78dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between border-b border-[#181C3A]/12 pb-3">
                      <div className="font-display text-base font-bold">
                        {fullscreenDrawerTab === 'breakdown'
                          ? 'Deep Dive Summary'
                          : fullscreenDrawerTab === 'cite'
                          ? 'Citations & BibTeX'
                          : 'Comments & Q&A'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setFullscreenDrawerTab(null)}
                        className="px-3 py-1 rounded-xl bg-[#181C3A]/10 text-xs font-semibold hover:bg-[#181C3A]/20"
                      >
                        Close
                      </button>
                    </div>

                    {fullscreenDrawerTab === 'breakdown' && (
                      <div className="space-y-3">
                        <div className="text-xs font-semibold" style={{ color: theme.primary }}>
                          {activeItem.paper.domain} · {activeItem.paper.venue}
                        </div>
                        <h3 className="font-display font-bold text-lg">{activeItem.paper.title}</h3>
                        <p className="text-xs leading-relaxed text-[#181C3A]/85">
                          {activeItem.reel.summaries[depth]}
                        </p>
                      </div>
                    )}

                    {fullscreenDrawerTab === 'cite' && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">BibTeX</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyText('BibTeX', activeItem.reel.bibtex)}
                              style={{ backgroundColor: theme.primary }}
                              className="px-2.5 py-1 rounded-lg text-white text-xs font-semibold flex items-center gap-1"
                            >
                              {copiedLabel === 'BibTeX' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              Copy
                            </button>
                          </div>
                          <pre className="p-3 rounded-2xl bg-white border border-[#181C3A]/15 text-[11px] font-mono overflow-x-auto">
                            {activeItem.reel.bibtex}
                          </pre>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">APA 7th</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyText('APA', formatApaCitation(activeItem.paper))}
                              className="px-2.5 py-1 rounded-lg bg-[#181C3A] text-white text-xs font-semibold flex items-center gap-1"
                            >
                              {copiedLabel === 'APA' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              Copy
                            </button>
                          </div>
                          <div className="p-3 rounded-2xl bg-white border border-[#181C3A]/15 text-xs text-[#181C3A]/85">
                            {formatApaCitation(activeItem.paper)}
                          </div>
                        </div>
                      </div>
                    )}

                    {fullscreenDrawerTab === 'chat' && (
                      <CommentsTrayContent
                        reelId={activeReelDocId}
                        initialCount={commentCount}
                        onRequireSignIn={onRequireSignIn}
                        onNotify={onNotify}
                        onCountChange={(count) => {
                          setEngagementCount(activeReelDocId, 'commentCount', count);
                        }}
                      />
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </ReelPlayerContext.Provider>
  );
};
