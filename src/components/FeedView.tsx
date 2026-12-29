import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Filter,
  Flag,
  Heart,
  Loader2,
  Maximize2,
  MessageCircle,
  Quote,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { OPENALEX_DOMAINS } from '../data/openalexTaxonomy';
import type {
  CatalogReelEntry,
  ExplanationDepth,
  FeedItem,
  PlaybackSpeed,
} from '../types/scholar';
import {
  buildDynamicFieldFilters,
  formatApaCitation,
  formatDuration,
  resolveTimelineAtSecond,
  searchReelsAcrossFields,
} from '../lib/reelLogic';
import { getDomainTheme } from '../lib/domainThemes';
import { getReelSeoSlug, isPlainLeftClick, toFieldSlug } from '../lib/seo';
import {
  primeAndPlaySharedAudio,
  stopAllSharedAudio,
  unlockSharedAudio,
} from '../lib/ttsEngine';
import {
  cancelOtherWarmAudio,
  getWarmAudioUrlSync,
  warmAudio,
} from '../utils/audioCache';
import { useAuth, type SignInReason } from '../contexts/AuthContext';
import { AnimatedReelPlayer } from './AnimatedReelPlayer';
import { CommentsTrayContent } from './CommentsTrayContent';
import { PaperChatPanel } from './PaperChatPanel';
import { InterestsBar } from './InterestsBar';
import { ReelCard } from './ReelCard';
import { ErrorBoundary } from './ErrorBoundary';
import {
  fetchCatalogIndex,
  fetchFeedItemById,
  type PublishedCountsMap,
} from '../lib/firebase';
import { useReelPlayer } from './ReelPlayerContext';

interface FeedViewProps {
  feed: FeedItem[];
  allFeedItems?: FeedItem[];
  feedFilter?: string;
  onSelectFeedFilter?: (filter: string) => void;
  feedViewMode?: 'latest' | 'all';
  onSelectLatestTab?: () => void;
  onSelectAllTab?: () => void;
  publishedCounts?: PublishedCountsMap | null;
  loadingFilter?: boolean;
  feedError?: string | null;
  onRetryFeed?: () => void;
  hasMoreReels?: boolean;
  loadingMoreReels?: boolean;
  onLoadMoreReels?: () => void;
  activeIndex: number;
  onSelectIndex: (idx: number) => void;
  elapsedSec: number;
  seekRevision?: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  isMuted: boolean;
  depth: ExplanationDepth;
  onChangeDepth: (d: ExplanationDepth) => void;
  onTogglePlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onSeekSecond: (sec: number) => void;
  onElapsedChange?: (sec: number) => void;
  onPlaybackComplete?: () => void;
  onStepScene: (delta: -1 | 1) => void;
  onCycleSpeed: () => void;
  onToggleMute: () => void;
  likedIds: string[];
  savedIds: string[];
  onToggleLike: (paperId: string) => void;
  onToggleSave: (paperId: string) => void;
  onReelViewed?: (reelId: string) => void;
  onFlagReel: (reelId: string, reason?: string) => void;
  onOpenWorkspace: (paperId: string) => void;
  onShareLink: (item: FeedItem) => void;
  onNotify: (msg: string) => void;
  interests: string[];
  onAddInterest: (topic: string) => Promise<void> | void;
  onRemoveInterest: (topic: string) => Promise<void> | void;
  onGenerateTopicReel: (topic: string, opts?: { openFullscreenOnSuccess?: boolean }) => Promise<boolean | void>;
  generatingTopic: string | null;
  generationStep?: string | null;
  generationError?: string | null;
  autoOpenPaperId?: string | null;
  onConsumeAutoOpen?: () => void;
  isSignedIn?: boolean;
  onRequireSignIn?: (reason?: SignInReason) => void;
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

function getDisplayLikeCount(entry: FeedItem): number {
  return Math.max(0, Number(entry.reel.likeCount) || 0);
}

function getDisplaySaveCount(entry: FeedItem): number {
  return Math.max(0, Number(entry.reel.saveCount) || 0);
}

function getDisplayCommentCount(entry: FeedItem, liveOverride?: number): number {
  return Math.max(Number(entry.reel.commentCount) || 0, liveOverride ?? 0);
}

export const FeedView: React.FC<FeedViewProps> = ({
  feed,
  allFeedItems,
  feedFilter = 'All',
  onSelectFeedFilter,
  feedViewMode = 'latest',
  onSelectLatestTab,
  onSelectAllTab,
  publishedCounts = null,
  loadingFilter = false,
  feedError = null,
  onRetryFeed,
  hasMoreReels = false,
  loadingMoreReels = false,
  onLoadMoreReels,
  activeIndex,
  onSelectIndex,
  elapsedSec,
  seekRevision = 0,
  isPlaying,
  speed,
  isMuted,
  depth,
  onChangeDepth,
  onTogglePlay,
  onPause,
  onResume,
  onSeekSecond,
  onElapsedChange,
  onPlaybackComplete,
  onStepScene,
  onCycleSpeed,
  onToggleMute,
  likedIds,
  savedIds,
  onToggleLike,
  onToggleSave,
  onReelViewed,
  onFlagReel,
  onOpenWorkspace,
  onShareLink,
  onNotify,
  interests,
  onAddInterest,
  onRemoveInterest,
  onGenerateTopicReel,
  generatingTopic,
  generationStep = null,
  generationError = null,
  autoOpenPaperId = null,
  onConsumeAutoOpen,
  isSignedIn: isSignedInProp,
  onRequireSignIn,
}) => {
  const { currentUser, showSignInModal, openSignInModal } = useAuth();
  const isSignedIn =
    typeof isSignedInProp === 'boolean'
      ? isSignedInProp
      : Boolean(currentUser && !currentUser.isAnonymous);

  useEffect(() => {
    if (!showSignInModal) return;
    onPause();
    stopAllSharedAudio();
  }, [showSignInModal, onPause]);

  const { openFullscreenReel } = useReelPlayer();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [catalogEntries, setCatalogEntries] = useState<CatalogReelEntry[] | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [openingCatalogId, setOpeningCatalogId] = useState<string | null>(null);
  const catalogRequestedRef = useRef(false);
  const [prefillTopic, setPrefillTopic] = useState<{ text: string; nonce: number } | null>(null);

  useEffect(() => {
    if (!searchInput.trim()) {
      setDebouncedSearch('');
      return;
    }
    if (!catalogRequestedRef.current) {
      catalogRequestedRef.current = true;
      setCatalogLoading(true);
      void fetchCatalogIndex()
        .then((items) => {
          setCatalogEntries(items ?? []);
        })
        .finally(() => {
          setCatalogLoading(false);
        });
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const consumePrefillTopic = useCallback(() => {
    setPrefillTopic(null);
  }, []);

  const searchPool = allFeedItems ?? feed;
  const trimmedSearch = debouncedSearch.trim();
  const isSearching = trimmedSearch.length > 0;
  const searchMatches = React.useMemo(
    () => (isSearching ? searchReelsAcrossFields(searchPool, trimmedSearch) : []),
    [isSearching, searchPool, trimmedSearch]
  );

  const catalogOnlyMatches = React.useMemo(() => {
    if (!isSearching || !catalogEntries || catalogEntries.length === 0) return [];
    const loadedIds = new Set<string>();
    for (const item of searchMatches) {
      if (item.reel.id) loadedIds.add(item.reel.id);
      if (item.paper.id) loadedIds.add(item.paper.id);
      if (item.reel.slug) loadedIds.add(item.reel.slug);
    }
    const q = trimmedSearch.toLowerCase();
    return catalogEntries
      .filter((entry) => {
        if (loadedIds.has(entry.id) || (entry.slug && loadedIds.has(entry.slug))) {
          return false;
        }
        return [entry.title, entry.hookLine, entry.field, entry.slug]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q));
      })
      .slice(0, 30);
  }, [isSearching, catalogEntries, searchMatches, trimmedSearch]);

  const handleOpenCatalogEntry = useCallback(
    async (entry: CatalogReelEntry) => {
      const target = entry.slug || entry.id;
      if (!target || openingCatalogId) return;
      setOpeningCatalogId(entry.id);
      try {
        const fullItem = await fetchFeedItemById(target);
        if (!fullItem) {
          onNotify('Could not load this reel right now. Please try again shortly.');
          return;
        }
        openFullscreenReel(fullItem, [fullItem], 0, null);
      } catch {
        onNotify('Unable to open this reel right now.');
      } finally {
        setOpeningCatalogId(null);
      }
    },
    [onNotify, openFullscreenReel, openingCatalogId]
  );

  const totalSearchCount = searchMatches.length + catalogOnlyMatches.length;

  const handleEmptySearchGenerate = useCallback(() => {
    const query = trimmedSearch;
    if (!query) return;
    setPrefillTopic({ text: query, nonce: Date.now() });
    if (!isSignedIn && onRequireSignIn) {
      onRequireSignIn();
      return;
    }
    if (!isSignedIn) {
      void onGenerateTopicReel(query);
    }
  }, [isSignedIn, onGenerateTopicReel, onRequireSignIn, trimmedSearch]);

  const dynamicFilters = React.useMemo(() => {
    const base = buildDynamicFieldFilters(allFeedItems ?? feed);
    if (!publishedCounts) return base;
    const domainCounts = { ...base.domainCounts };
    for (const domain of OPENALEX_DOMAINS) {
      if (typeof publishedCounts.byDomain[domain] === 'number') {
        domainCounts[domain] = publishedCounts.byDomain[domain];
      }
    }
    const chips = base.chips
      .map((chip) => {
        const trueCount = publishedCounts.byField[chip.label];
        if (typeof trueCount === 'number') {
          return { ...chip, count: trueCount };
        }
        return chip;
      })
      .sort((a, b) => {
        if ((b.count > 0 ? 1 : 0) !== (a.count > 0 ? 1 : 0)) {
          return (b.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0);
        }
        if (a.count !== b.count) return b.count - a.count;
        return 0;
      });
    return { domainCounts, chips };
  }, [allFeedItems, feed, publishedCounts]);
  const [showAllFeedChips, setShowAllFeedChips] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const savedScrollTopRef = useRef<number>(0);
  const pushedModalHistoryRef = useRef<boolean>(false);

  const [fullscreenPaperId, setFullscreenPaperId] = useState<string | null>(null);
  const fullscreenPaperIdRef = useRef<string | null>(null);
  fullscreenPaperIdRef.current = fullscreenPaperId;

  const [drawerItem, setDrawerItem] = useState<FeedItem | null>(null);
  const [drawerTab, setDrawerTab] = useState<'breakdown' | 'chat' | 'cite'>('breakdown');
  const [fullscreenDrawerTab, setFullscreenDrawerTab] = useState<'breakdown' | 'chat' | 'cite' | null>(
    null
  );

  const [citeMenuForId, setCiteMenuForId] = useState<string | null>(null);
  const [flagMenuOpen, setFlagMenuOpen] = useState(false);
  const [customFlagReason, setCustomFlagReason] = useState('');
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [liveCommentCountById, setLiveCommentCountById] = useState<Record<string, number>>({});
  const [bursts, setBursts] = useState<{ like: number; save: number }>({
    like: 0,
    save: 0,
  });

  const fullscreenItem = React.useMemo(() => {
    if (!fullscreenPaperId) return null;
    const pool = allFeedItems ?? feed;
    return (
      feed.find((e) => e.paper.id === fullscreenPaperId) ??
      pool.find((e) => e.paper.id === fullscreenPaperId) ??
      null
    );
  }, [fullscreenPaperId, feed, allFeedItems]);

  const restoreScrollPosition = useCallback(() => {
    const savedTop = savedScrollTopRef.current;
    window.requestAnimationFrame(() => {
      if (containerRef.current) {
        containerRef.current.scrollTop = savedTop;
      }
    });
  }, []);

  const closeFullscreenImmediate = useCallback(
    (fromPopState = false) => {
      if (!fullscreenPaperIdRef.current) return;
      fullscreenPaperIdRef.current = null;
      setFullscreenPaperId(null);
      setFullscreenDrawerTab(null);
      setFlagMenuOpen(false);
      stopAllSharedAudio();
      onPause();
      restoreScrollPosition();

      if (!fromPopState && pushedModalHistoryRef.current) {
        pushedModalHistoryRef.current = false;
        window.history.back();
      } else {
        pushedModalHistoryRef.current = false;
      }
    },
    [onPause, restoreScrollPosition]
  );

  const openFullscreenModal = useCallback(
    (entry: FeedItem, idx?: number) => {
      unlockSharedAudio();
      if (!isMuted && entry.reel.audioUrl) {
        const warmBlobUrl = getWarmAudioUrlSync(entry.reel.audioUrl);
        primeAndPlaySharedAudio({
          ownerId: 'feed-fullscreen-modal',
          src: warmBlobUrl || entry.reel.audioUrl,
          canonicalUrl: entry.reel.audioUrl,
          playbackRate: speed,
          startAtSec: 0,
        });
      }
      if (containerRef.current) {
        savedScrollTopRef.current = containerRef.current.scrollTop;
      }
      if (typeof idx === 'number' && idx !== activeIndex) {
        onSelectIndex(idx);
      }
      setCiteMenuForId(null);
      setDrawerItem(null);
      setFullscreenDrawerTab(null);
      setFlagMenuOpen(false);

      if (!pushedModalHistoryRef.current && typeof window !== 'undefined') {
        const slug = getReelSeoSlug(entry.paper, entry.reel);
        window.history.pushState(
          { reelModalOpen: true, paperId: entry.paper.id },
          '',
          `/reel/${encodeURIComponent(slug)}`
        );
        pushedModalHistoryRef.current = true;
      }
      fullscreenPaperIdRef.current = entry.paper.id;
      setFullscreenPaperId(entry.paper.id);
      onReelViewed?.(entry.reel.id || entry.paper.id);
      onResume();
    },
    [activeIndex, isMuted, onReelViewed, onResume, onSelectIndex, speed]
  );

  // Predictive prefetch inside FeedView fullscreen modal: wait 2.5s then warm ONLY the next reel
  const feedFullscreenIndex = fullscreenPaperId
    ? feed.findIndex((entry) => entry.paper.id === fullscreenPaperId)
    : -1;
  const feedNextPrefetchUrl =
    fullscreenPaperId && isPlaying && !isMuted && feedFullscreenIndex >= 0
      ? feed[feedFullscreenIndex + 1]?.reel.audioUrl || ''
      : '';
  useEffect(() => {
    if (!fullscreenPaperId) return;
    cancelOtherWarmAudio(feedNextPrefetchUrl || null);
    if (!feedNextPrefetchUrl) return;
    const timer = window.setTimeout(() => {
      void warmAudio(feedNextPrefetchUrl);
    }, 2500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [fullscreenPaperId, feedNextPrefetchUrl]);

  // Native Back button (popstate) closes fullscreen cleanly & stops audio
  useEffect(() => {
    const handlePopState = () => {
      if (fullscreenPaperIdRef.current) {
        closeFullscreenImmediate(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [closeFullscreenImmediate]);

  // Escape key exits fullscreen cleanly
  useEffect(() => {
    if (!fullscreenPaperId || showSignInModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fullscreenDrawerTab) {
          setFullscreenDrawerTab(null);
        } else {
          closeFullscreenImmediate(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenPaperId, fullscreenDrawerTab, closeFullscreenImmediate, showSignInModal]);

  // Auto-open newly generated reel into fullscreen play mode
  useEffect(() => {
    if (!autoOpenPaperId) return;
    const idx = feed.findIndex((entry) => entry.paper.id === autoOpenPaperId);
    if (idx >= 0) {
      openFullscreenModal(feed[idx], idx);
      onConsumeAutoOpen?.();
    }
  }, [autoOpenPaperId, feed, openFullscreenModal, onConsumeAutoOpen]);

  // Track which vertical scroll-snap slide is centered in view
  useEffect(() => {
    const root = containerRef.current;
    if (!root || feed.length === 0 || fullscreenPaperId) return;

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
  }, [feed.length, activeIndex, onSelectIndex, fullscreenPaperId]);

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

  const totalAvailableCount =
    publishedCounts && typeof publishedCounts.total === 'number'
      ? publishedCounts.total
      : (allFeedItems ?? feed).length;
  const visibleChips = showAllFeedChips
    ? dynamicFilters.chips
    : dynamicFilters.chips.slice(0, 12);

  const browseAllLabel =
    totalAvailableCount > 0 ? `Browse all ${totalAvailableCount}+ reels →` : 'Browse all reels →';

  if (totalAvailableCount === 0 && !loadingFilter && !feedError && feedViewMode === 'all' && feedFilter === 'All') {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-3 shadow-sm">
        <h2 className="font-display text-2xl font-bold text-[#181C3A]">No Reels Available</h2>
        <p className="text-xs text-[#181C3A]/70">
          Generate a new research reel or check back shortly for newly published explainers.
        </p>
        {onRetryFeed && (
          <button
            type="button"
            onClick={onRetryFeed}
            className="px-4 py-2 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold hover:bg-[#4338CA]"
          >
            Retry Loading Reels
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 w-full overflow-hidden">
      <InterestsBar
        onGenerateTopicReel={async (topic) => {
          await onGenerateTopicReel(topic);
        }}
        generatingTopic={generatingTopic}
        generationStep={generationStep}
        generationError={generationError}
        searchQuery={searchInput}
        onSearchChange={setSearchInput}
        defaultGenerateTopic={interests[0] || 'LLM Agents'}
        prefillTopic={prefillTopic}
        onConsumePrefillTopic={consumePrefillTopic}
      />

      {isSearching ? (
        <div
          aria-label="Reel search results"
          className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5"
        >
          <div className="max-w-[1440px] mx-auto space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EEF2FF] border border-[#4F46E5]/25 text-xs font-semibold text-[#3730A3]">
                  <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Showing {totalSearchCount} matching{' '}
                  {totalSearchCount === 1 ? 'reel' : 'reels'}
                </span>
                {catalogLoading && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#181C3A]/60">
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    Searching catalog...
                  </span>
                )}
                <span className="text-xs text-[#181C3A]/60">
                  for &ldquo;{trimmedSearch}&rdquo;
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                className="text-xs font-semibold text-[#4F46E5] hover:underline whitespace-nowrap"
              >
                Clear search
              </button>
            </div>

            {totalSearchCount === 0 ? (
              <div className="max-w-lg mx-auto my-10 bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-4 shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-[#4F46E5]/10 text-[#4F46E5] mx-auto flex items-center justify-center">
                  <Search className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[#181C3A]">
                    No Matching Reels Yet
                  </h2>
                  <p className="text-xs text-[#181C3A]/70 leading-relaxed">
                    We couldn&apos;t find an existing published reel matching &ldquo;{trimmedSearch}&rdquo;. Generate a fresh reel on this topic to add it to ScholarReel.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleEmptySearchGenerate}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold shadow-xs transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    No reels found for &lsquo;{trimmedSearch}&rsquo; — Generate one now
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {searchMatches.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {searchMatches.map((entry, idx) => (
                      <ReelCard
                        key={entry.paper.id}
                        item={entry}
                        contextList={searchMatches}
                        index={idx}
                        variant="compact"
                        isLiked={likedIds.includes(entry.paper.id)}
                        isSaved={savedIds.includes(entry.paper.id)}
                        onToggleLike={onToggleLike}
                        onToggleSave={onToggleSave}
                        onShareLink={onShareLink}
                        onNotify={onNotify}
                      />
                    ))}
                  </div>
                )}
                {catalogOnlyMatches.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {catalogOnlyMatches.map((entry) => {
                      const isOpening = openingCatalogId === entry.id;
                      const fieldLabel = entry.field || 'Research';
                      const href = `/reel/${encodeURIComponent(entry.slug || entry.id)}`;
                      return (
                        <a
                          key={entry.id}
                          href={href}
                          onClick={(e) => {
                            if (!isPlainLeftClick(e)) return;
                            e.preventDefault();
                            void handleOpenCatalogEntry(entry);
                          }}
                          className="group bg-white border border-[#181C3A]/15 hover:border-[#4F46E5]/50 rounded-2xl p-4 flex flex-col gap-2 shadow-xs hover:shadow-md transition-all no-underline text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[#4F46E5]">
                              {fieldLabel}
                              {entry.year ? ` · ${entry.year}` : ''}
                            </span>
                            {isOpening && (
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin text-[#4F46E5]"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <h3 className="font-display text-sm sm:text-base font-bold text-[#181C3A] leading-snug line-clamp-2 group-hover:text-[#4F46E5] transition-colors">
                            {entry.title}
                          </h3>
                          {entry.hookLine && (
                            <p className="text-xs text-[#181C3A]/70 line-clamp-2 leading-relaxed">
                              {entry.hookLine}
                            </p>
                          )}
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
      <>
      {onSelectFeedFilter && (
        <div
          aria-label="Feed domain and field filters"
          className="w-full border-b border-[#181C3A]/10 bg-[#F7F4ED]/95 px-3 sm:px-6 py-1.5 shrink-0"
        >
          <div className="max-w-[1440px] mx-auto flex items-center gap-2">
            {onSelectLatestTab && (
              <div
                role="group"
                aria-label="Feed view mode"
                className="inline-flex items-center rounded-full bg-white border border-[#181C3A]/15 p-0.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={onSelectLatestTab}
                  aria-pressed={feedViewMode === 'latest'}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    feedViewMode === 'latest'
                      ? 'bg-[#4F46E5] text-white'
                      : 'text-[#181C3A]/75 hover:text-[#181C3A]'
                  }`}
                >
                  Latest
                </button>
              </div>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-[#181C3A]/60 whitespace-nowrap shrink-0">
              <Filter className="w-3 h-3 text-[#4F46E5]" />
              Filter
            </span>
            <div
              className={`flex-1 min-w-0 flex items-center gap-1.5 ${
                showAllFeedChips
                  ? 'flex-wrap max-h-32 overflow-y-auto py-0.5'
                  : 'overflow-x-auto flex-nowrap no-scrollbar py-0.5'
              }`}
            >
              <button
                type="button"
                onClick={() => (onSelectAllTab ? onSelectAllTab() : onSelectFeedFilter('All'))}
                aria-pressed={feedViewMode === 'all' && feedFilter === 'All'}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                  feedViewMode === 'all' && feedFilter === 'All'
                    ? 'bg-[#181C3A] text-white border-[#181C3A]'
                    : 'bg-white text-[#181C3A]/75 border-[#181C3A]/15 hover:border-[#4F46E5]'
                }`}
              >
                All ({totalAvailableCount})
              </button>

              {OPENALEX_DOMAINS.map((domain) => {
                const active = feedViewMode === 'all' && feedFilter === domain;
                const t = getDomainTheme(domain);
                const count = dynamicFilters.domainCounts[domain] ?? 0;
                return (
                  <a
                    key={domain}
                    href={`/field/${encodeURIComponent(toFieldSlug(domain))}`}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onSelectFeedFilter(active ? 'All' : domain);
                      }
                    }}
                    aria-current={active ? 'true' : undefined}
                    style={
                      active
                        ? { backgroundColor: t.primary, borderColor: t.primary, color: '#FFFFFF' }
                        : undefined
                    }
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                      active
                        ? 'shadow-xs'
                        : 'bg-white text-[#181C3A]/85 border-[#181C3A]/15 hover:border-[#4F46E5]'
                    }`}
                  >
                    {domain} <span className="font-mono opacity-75">({count})</span>
                  </a>
                );
              })}

              {visibleChips.map((chip) => {
                const active =
                  feedViewMode === 'all' && feedFilter.toLowerCase() === chip.label.toLowerCase();
                const t = getDomainTheme(chip.label);
                return (
                  <a
                    key={`${chip.kind}-${chip.label}`}
                    href={`/field/${encodeURIComponent(toFieldSlug(chip.label))}`}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onSelectFeedFilter(active ? 'All' : chip.label);
                      }
                    }}
                    aria-current={active ? 'true' : undefined}
                    style={
                      active
                        ? { backgroundColor: t.primary, borderColor: t.primary, color: '#FFFFFF' }
                        : undefined
                    }
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                      active
                        ? 'shadow-xs font-semibold'
                        : chip.count > 0
                          ? 'bg-white text-[#181C3A] border-[#181C3A]/18 hover:border-[#4F46E5]'
                          : 'bg-white/60 text-[#181C3A]/55 border-[#181C3A]/10 hover:text-[#181C3A]'
                    }`}
                  >
                    {chip.label}
                    {chip.count > 0 ? ` (${chip.count})` : ''}
                  </a>
                );
              })}

              {dynamicFilters.chips.length > 12 && (
                <button
                  type="button"
                  onClick={() => setShowAllFeedChips((v) => !v)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold text-[#4F46E5] hover:underline whitespace-nowrap shrink-0"
                >
                  {showAllFeedChips
                    ? 'Collapse fields'
                    : `+${dynamicFilters.chips.length - 12} more fields`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {feedError && (
        <div
          role="status"
          data-testid="feed-error-banner"
          className="w-full border-b border-[#D97706]/25 bg-[#FFFBEB] px-3 sm:px-6 py-2 shrink-0"
        >
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3 flex-wrap text-xs text-[#92400E]">
            <span className="font-medium">{feedError}</span>
            {onRetryFeed && (
              <button
                type="button"
                onClick={onRetryFeed}
                className="px-3 py-1 rounded-lg bg-white border border-[#D97706]/35 text-[#92400E] font-semibold hover:bg-[#FEF3C7] whitespace-nowrap"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      )}

      {!feedError && feedViewMode === 'latest' && !loadingFilter && feed.length > 0 && (
        <div
          data-testid="feed-latest-subtitle-bar"
          className="w-full border-b border-[#181C3A]/8 bg-white/80 px-3 sm:px-6 py-1.5 shrink-0"
        >
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-2 flex-wrap text-[11px] sm:text-xs">
            <span className="font-medium text-[#181C3A]/70">
              Uploaded today (<strong className="text-[#181C3A] tabular-nums">{feed.length}</strong>)
            </span>
            {feed.length < 10 && (
              <button
                type="button"
                onClick={() => (onSelectAllTab ? onSelectAllTab() : onSelectFeedFilter?.('All'))}
                data-testid="feed-browse-all-inline-btn"
                className="font-semibold text-[#4F46E5] hover:underline whitespace-nowrap"
              >
                {browseAllLabel}
              </button>
            )}
          </div>
        </div>
      )}

      {loadingFilter ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3 text-[#181C3A]/65">
          <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" aria-hidden="true" />
          <p className="text-xs font-medium">
            {feedViewMode === 'latest'
              ? "Loading today's latest reels..."
              : `Loading ${feedFilter === 'All' ? 'all' : feedFilter} reels...`}
          </p>
        </div>
      ) : feed.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6">
          {feedViewMode === 'latest' ? (
            <div className="max-w-md w-full bg-white border border-[#181C3A]/15 rounded-3xl p-7 text-center space-y-4 shadow-sm">
              <h2 className="font-display text-xl font-bold text-[#181C3A]">
                No New Reels Yet Today
              </h2>
              <p className="text-xs sm:text-sm text-[#181C3A]/70 leading-relaxed">
                No new reels uploaded yet today — fresh research drops every few hours.
              </p>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => (onSelectAllTab ? onSelectAllTab() : onSelectFeedFilter?.('All'))}
                  className="px-5 py-2.5 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold shadow-xs transition-colors"
                >
                  Browse All Reels{totalAvailableCount > 0 ? ` (${totalAvailableCount})` : ''}
                </button>
              </div>
            </div>
          ) : (
            <div className="max-w-md w-full bg-white border border-[#181C3A]/15 rounded-3xl p-7 text-center space-y-4 shadow-sm">
              <h2 className="font-display text-xl font-bold text-[#181C3A]">
                No Reels in &ldquo;{feedFilter}&rdquo; Yet
              </h2>
              <p className="text-xs text-[#181C3A]/70 leading-relaxed">
                Generate a fresh reel on this discipline directly from OpenAlex, or reset the feed filter to see all published reels.
              </p>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                {onSelectFeedFilter && (
                  <button
                    type="button"
                    onClick={() => (onSelectAllTab ? onSelectAllTab() : onSelectFeedFilter('All'))}
                    className="px-4 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#4F46E5]"
                  >
                    Show All Reels
                  </button>
                )}
                <button
                  type="button"
                  disabled={Boolean(generatingTopic)}
                  onClick={() => {
                    unlockSharedAudio();
                    void onGenerateTopicReel(feedFilter);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold disabled:opacity-55"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate Reel for {feedFilter}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex-1 min-h-0 w-full flex overflow-hidden">
          {/* Desktop Left Feed Queue Rail */}
          <aside
            aria-label="Feed playlist"
            className="hidden xl:flex flex-col w-72 shrink-0 border-r border-[#181C3A]/12 bg-[#F7F4ED]/80 p-4 gap-2.5 overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#181C3A]/10">
              <span className="text-xs font-semibold text-[#181C3A]/75">
                {feedViewMode === 'latest'
                  ? "Today's Latest"
                  : feedFilter === 'All'
                    ? 'All Reels'
                    : feedFilter}{' '}
                ({feed.length})
              </span>
              <span className="text-[11px] font-mono text-[#181C3A]/55">
                {activeIndex + 1} / {feed.length}
              </span>
            </div>
            {feed.map((entry, idx) => {
              const selected = idx === activeIndex;
              const t = getDomainTheme(entry.paper.domain);
              const slug = getReelSeoSlug(entry.paper, entry.reel);
              return (
                <a
                  key={entry.paper.id}
                  href={`/reel/${encodeURIComponent(slug)}`}
                  onClick={(e) => {
                    if (isPlainLeftClick(e)) {
                      e.preventDefault();
                      scrollToSlide(idx);
                    }
                  }}
                  style={
                    selected
                      ? { borderColor: t.primary, backgroundImage: t.gradientCss }
                      : undefined
                  }
                  className={`block w-full text-left p-3 rounded-2xl border transition-all space-y-1 no-underline ${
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
                </a>
              );
            })}
            {hasMoreReels && onLoadMoreReels && (
              <button
                type="button"
                onClick={onLoadMoreReels}
                disabled={loadingMoreReels}
                data-testid="feed-rail-load-more-btn"
                className="w-full mt-1 py-2 px-3 rounded-xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#4F46E5] disabled:opacity-55 inline-flex items-center justify-center gap-1.5"
              >
                {loadingMoreReels && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
                <span>{loadingMoreReels ? 'Loading more reels...' : 'Load More Reels'}</span>
              </button>
            )}
          </aside>

          {/* Full-Height Vertical Scroll-Snap Feed */}
          <div
            ref={containerRef}
            data-testid="feed-scroll-container"
            className="flex-1 h-full overflow-y-auto snap-y snap-mandatory scroll-smooth [overflow-anchor:none]"
          >
            {feed.map((entry, idx) => {
              const isCurrent = idx === activeIndex;
              const isForegroundCard = isCurrent && !fullscreenPaperId;
              const theme = getDomainTheme(entry.paper.domain);
              const isLiked = likedIds.includes(entry.paper.id);
              const isSaved = savedIds.includes(entry.paper.id);
              const likeCount = getDisplayLikeCount(entry);
              const saveCount = getDisplaySaveCount(entry);
              const commentCount = getDisplayCommentCount(
                entry,
                liveCommentCountById[entry.reel.id || entry.paper.id]
              );

              return (
                <div
                  key={entry.paper.id}
                  ref={(el) => {
                    slideRefs.current[idx] = el;
                  }}
                  data-reel-index={idx}
                  className="min-h-full w-full snap-start snap-always flex items-center justify-center px-3 sm:px-6 py-3"
                >
                  <div className="w-full max-w-[420px] flex flex-col items-center gap-2.5">
                    {/* 9:16 Vertical Animated Reel Card (Single tap -> Fullscreen, Double tap -> Like) */}
                    <div className="w-full flex justify-center">
                      <ErrorBoundary
                        inline
                        resetKey={entry.paper.id}
                        fallbackTitle="Unable to render this research reel"
                      >
                        <AnimatedReelPlayer
                          item={entry}
                          mode="9:16"
                          variant="card"
                          elapsedSec={isCurrent ? elapsedSec : 0}
                          isPlaying={isForegroundCard ? isPlaying : false}
                          isActive={isForegroundCard}
                          seekRevision={seekRevision}
                          speed={speed}
                          isMuted={isMuted}
                          onTogglePlay={isCurrent ? onTogglePlay : () => scrollToSlide(idx)}
                          onPause={onPause}
                          onResume={onResume}
                          onSeekSecond={(sec) => {
                            if (!isCurrent) scrollToSlide(idx);
                            onSeekSecond(sec);
                          }}
                          onElapsedChange={isForegroundCard ? onElapsedChange : undefined}
                          onPlaybackComplete={isForegroundCard ? onPlaybackComplete : undefined}
                          onStepScene={onStepScene}
                          onCycleSpeed={onCycleSpeed}
                          onToggleMute={onToggleMute}
                          onSingleTap={() => openFullscreenModal(entry, idx)}
                          onDoubleTap={() => {
                            if (!isSignedIn) {
                              onPause();
                              stopAllSharedAudio();
                              openSignInModal('like');
                              return;
                            }
                            setBursts((b) => ({ ...b, like: b.like + 1 }));
                            onToggleLike(entry.paper.id);
                          }}
                        />
                      </ErrorBoundary>
                    </div>

                    {/* Clean Horizontal Action Bar BELOW the Reel Card */}
                    <div
                      aria-label="Reel actions"
                      data-testid="reel-bottom-action-bar"
                      className="relative w-full bg-white border border-[#181C3A]/15 rounded-2xl px-1.5 py-1 shadow-xs flex items-center justify-between gap-0.5"
                    >
                      {/* Like + Count */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={() => {
                          if (!isSignedIn) {
                            onPause();
                            stopAllSharedAudio();
                            openSignInModal('like');
                            return;
                          }
                          setBursts((b) => ({ ...b, like: b.like + 1 }));
                          onToggleLike(entry.paper.id);
                        }}
                        aria-label={isLiked ? 'Unlike research reel' : 'Like research reel'}
                        aria-pressed={isLiked}
                        className="relative min-h-[40px] px-2 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#181C3A] hover:bg-[#FFF1F2] transition-colors whitespace-nowrap"
                      >
                        <MicroBurst activeKey={isCurrent ? bursts.like : 0} color="#F43F5E" />
                        <Heart
                          className={`w-4 h-4 shrink-0 ${
                            isLiked ? 'fill-[#F43F5E] text-[#F43F5E]' : 'text-[#181C3A]'
                          }`}
                        />
                        <span className="font-mono tabular-nums text-[11px]">{likeCount}</span>
                      </motion.button>

                      {/* Save / Bookmark */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={() => {
                          if (!isSignedIn) {
                            onPause();
                            stopAllSharedAudio();
                            openSignInModal('save');
                            return;
                          }
                          setBursts((b) => ({ ...b, save: b.save + 1 }));
                          onToggleSave(entry.paper.id);
                        }}
                        aria-label={isSaved ? 'Remove bookmark' : 'Bookmark research reel'}
                        aria-pressed={isSaved}
                        className="relative min-h-[40px] px-2 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#181C3A] hover:bg-[#EEF2FF] transition-colors whitespace-nowrap"
                      >
                        <MicroBurst activeKey={isCurrent ? bursts.save : 0} color={theme.primary} />
                        <Bookmark
                          className="w-4 h-4 shrink-0"
                          style={{
                            color: isSaved ? theme.primary : '#181C3A',
                            fill: isSaved ? theme.primary : 'none',
                          }}
                        />
                        <span className="font-mono tabular-nums text-[11px]">{saveCount}</span>
                      </motion.button>

                      {/* Comment */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={() => {
                          setDrawerTab('chat');
                          setDrawerItem(entry);
                        }}
                        aria-label="Open comments and paper Q&A"
                        className="min-h-[40px] px-2 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span className="font-mono tabular-nums text-[11px]">{commentCount}</span>
                      </motion.button>

                      {/* Cite / BibTeX */}
                      <div className="relative">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.9 }}
                          onClick={() =>
                            setCiteMenuForId((cur) =>
                              cur === entry.paper.id ? null : entry.paper.id
                            )
                          }
                          aria-label="Copy BibTeX or APA citation"
                          className="min-h-[40px] px-2 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] transition-colors whitespace-nowrap"
                        >
                          <Quote className="w-4 h-4 shrink-0" />
                          <span className="text-[11px]">Cite</span>
                        </motion.button>

                        {citeMenuForId === entry.paper.id && (
                          <div
                            role="dialog"
                            aria-label="Citation copy options"
                            className="absolute right-0 bottom-12 z-30 w-44 bg-white border border-[#181C3A]/20 rounded-2xl p-2 shadow-xl space-y-1"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopyText('BibTeX', entry.reel.bibtex);
                                setCiteMenuForId(null);
                              }}
                              className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] flex items-center justify-between"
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
                              className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] flex items-center justify-between"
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

                      {/* Deep Dive */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={() => {
                          setDrawerTab('breakdown');
                          setDrawerItem(entry);
                        }}
                        aria-label="Open Deep Dive drawer"
                        className="min-h-[40px] px-2 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] transition-colors whitespace-nowrap"
                      >
                        <BookOpen
                          className="w-4 h-4 shrink-0"
                          style={{ color: theme.primary }}
                        />
                        <span className="text-[11px]">Deep Dive</span>
                      </motion.button>

                      {/* Share */}
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onShareLink(entry);
                        }}
                        aria-label="Share reel link"
                        className="min-h-[40px] px-2 rounded-xl flex items-center justify-center gap-1 text-xs font-semibold text-[#181C3A] hover:bg-[#F7F4ED] transition-colors whitespace-nowrap"
                      >
                        <Share2 className="w-4 h-4 shrink-0" />
                        <span className="hidden sm:inline text-[11px]">Share</span>
                      </motion.button>
                    </div>

                    {/* Crawlable Direct Reel Page Link */}
                    <a
                      href={`/reel/${encodeURIComponent(getReelSeoSlug(entry.paper, entry.reel))}`}
                      onClick={(e) => {
                        if (isPlainLeftClick(e)) {
                          e.preventDefault();
                          onOpenWorkspace(getReelSeoSlug(entry.paper, entry.reel));
                        }
                      }}
                      className="w-full px-2 text-center text-[11px] font-medium text-[#181C3A]/65 hover:text-[#4F46E5] truncate transition-colors"
                    >
                      {entry.reel.title || entry.paper.title} &rarr;
                    </a>
                  </div>
                </div>
              );
            })}

            {hasMoreReels && onLoadMoreReels && (
              <div className="w-full py-6 flex items-center justify-center">
                <button
                  type="button"
                  onClick={onLoadMoreReels}
                  disabled={loadingMoreReels}
                  data-testid="feed-load-more-btn"
                  className="px-5 py-2.5 rounded-2xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#4F46E5] shadow-xs disabled:opacity-55 inline-flex items-center gap-2"
                >
                  {loadingMoreReels && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
                  <span>{loadingMoreReels ? 'Loading more reels...' : 'Load More Reels'}</span>
                </button>
              </div>
            )}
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
        </div>
      )}
      </>
      )}

      {/* Full-Screen Play Mode Overlay (Mobile & Desktop) */}
      <AnimatePresence>
        {fullscreenItem && (
          <motion.div
            key={`fullscreen-${fullscreenItem.paper.id}`}
            role="dialog"
            aria-modal="true"
            aria-label={`Fullscreen research reel: ${fullscreenItem.paper.title}`}
            data-testid="fullscreen-reel-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 h-[100dvh] w-screen bg-black flex flex-col overflow-hidden"
          >
            {/* Fullscreen Top Bar with Back Arrow */}
            <div className="px-3 sm:px-6 pt-3 pb-2 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                data-testid="fullscreen-back-button"
                aria-label="Back to feed"
                onClick={() => closeFullscreenImmediate(false)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <div className="min-w-0 flex-1 text-center px-2">
                <div className="text-xs font-display font-bold text-white truncate">
                  {fullscreenItem.paper.title}
                </div>
                <div className="text-[10px] font-mono text-white/65 truncate">
                  {fullscreenItem.paper.domain} · {fullscreenItem.paper.venue}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const targetId = fullscreenItem.paper.id;
                  closeFullscreenImmediate(false);
                  onOpenWorkspace(targetId);
                }}
                aria-label="Open 16:9 widescreen workspace"
                className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Workspace</span>
              </button>
            </div>

            {/* Fullscreen Animated Stage */}
            <div className="flex-1 min-h-0 px-2 sm:px-6 pb-2 flex items-center justify-center">
              <ErrorBoundary
                inline
                resetKey={fullscreenItem.paper.id}
                fallbackTitle="Unable to render fullscreen reel"
              >
                <AnimatedReelPlayer
                  item={fullscreenItem}
                  mode="9:16"
                  variant="fullscreen"
                  audioOwnerId="feed-fullscreen-modal"
                  elapsedSec={elapsedSec}
                  isPlaying={isPlaying}
                  isActive={true}
                  seekRevision={seekRevision}
                  speed={speed}
                  isMuted={isMuted}
                  onTogglePlay={onTogglePlay}
                  onPause={onPause}
                  onResume={onResume}
                  onSeekSecond={onSeekSecond}
                  onElapsedChange={onElapsedChange}
                  onPlaybackComplete={onPlaybackComplete}
                  onStepScene={onStepScene}
                  onCycleSpeed={onCycleSpeed}
                  onToggleMute={onToggleMute}
                  onOpenDeepDive={() => setFullscreenDrawerTab('breakdown')}
                  onSingleTap={onTogglePlay}
                  onDoubleTap={() => {
                    if (!isSignedIn) {
                      onPause();
                      stopAllSharedAudio();
                      openSignInModal('like');
                      return;
                    }
                    onToggleLike(fullscreenItem.paper.id);
                  }}
                />
              </ErrorBoundary>
            </div>

            {/* Fullscreen Bottom Action Tray */}
            <div className="px-2 sm:px-3 pb-3 pt-1 flex items-center justify-center shrink-0">
              {(() => {
                const fsLiked = likedIds.includes(fullscreenItem.paper.id);
                const fsSaved = savedIds.includes(fullscreenItem.paper.id);
                const fsLikeCount = getDisplayLikeCount(fullscreenItem);
                const fsSaveCount = getDisplaySaveCount(fullscreenItem);
                const fsCommentCount = getDisplayCommentCount(
                  fullscreenItem,
                  liveCommentCountById[fullscreenItem.reel.id || fullscreenItem.paper.id]
                );
                return (
                  <div
                    data-testid="fullscreen-bottom-action-bar"
                    className="max-w-[460px] w-full bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl px-1.5 sm:px-2 py-1 flex items-center justify-between gap-0.5 text-white"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (!isSignedIn) {
                          onPause();
                          stopAllSharedAudio();
                          openSignInModal('like');
                          return;
                        }
                        onToggleLike(fullscreenItem.paper.id);
                      }}
                      aria-label={fsLiked ? 'Unlike research reel' : 'Like research reel'}
                      className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                    >
                      <Heart
                        className={`w-4 h-4 shrink-0 ${
                          fsLiked ? 'fill-[#F43F5E] text-[#F43F5E]' : 'text-white'
                        }`}
                      />
                      <span className="font-mono tabular-nums text-[11px]">{fsLikeCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isSignedIn) {
                          onPause();
                          stopAllSharedAudio();
                          openSignInModal('save');
                          return;
                        }
                        onToggleSave(fullscreenItem.paper.id);
                      }}
                      aria-label={fsSaved ? 'Remove bookmark' : 'Bookmark research reel'}
                      className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                    >
                      <Bookmark
                        className={`w-4 h-4 shrink-0 ${fsSaved ? 'fill-[#818CF8] text-[#818CF8]' : 'text-white'}`}
                      />
                      <span className="font-mono tabular-nums text-[11px]">{fsSaveCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFullscreenDrawerTab('chat')}
                      aria-label={`Comments (${fsCommentCount})`}
                      className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span className="font-mono tabular-nums text-[11px]">{fsCommentCount}</span>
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
                      <span className="sm:hidden text-[11px]">Dive</span>
                      <span className="hidden sm:inline text-[11px]">Deep Dive</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onShareLink(fullscreenItem);
                      }}
                      aria-label="Share reel link"
                      className="min-h-[40px] px-2 sm:px-2.5 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
                    >
                      <Share2 className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Slide-Up Drawer inside Fullscreen Play Mode */}
            <AnimatePresence>
              {fullscreenDrawerTab && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setFullscreenDrawerTab(null)}
                  className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center"
                >
                  <motion.div
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-2xl bg-[#F7F4ED] text-[#181C3A] rounded-t-3xl max-h-[78dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-[#181C3A]/12 pb-3">
                      <div className="flex items-center gap-1.5">
                        {(['breakdown', 'chat', 'cite'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setFullscreenDrawerTab(t)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                              fullscreenDrawerTab === t
                                ? 'bg-[#181C3A] text-white'
                                : 'bg-white border border-[#181C3A]/15 text-[#181C3A]/75'
                            }`}
                          >
                            {t === 'breakdown'
                              ? 'Breakdown'
                              : t === 'chat'
                                ? 'Comments & Q&A'
                                : 'Cite'}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setFullscreenDrawerTab(null)}
                        aria-label="Close slide-up tray"
                        className="p-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-[#181C3A]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {fullscreenDrawerTab === 'chat' ? (
                      <div className="space-y-4">
                        <CommentsTrayContent
                          reelId={fullscreenItem.reel.id || fullscreenItem.paper.id}
                          initialCount={getDisplayCommentCount(
                            fullscreenItem,
                            liveCommentCountById[fullscreenItem.reel.id || fullscreenItem.paper.id]
                          )}
                          onRequireSignIn={onRequireSignIn}
                          onNotify={onNotify}
                          onCountChange={(count) => {
                            const key = fullscreenItem.reel.id || fullscreenItem.paper.id;
                            setLiveCommentCountById((prev) =>
                              prev[key] === count ? prev : { ...prev, [key]: count }
                            );
                          }}
                        />

                        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4">
                          <PaperChatPanel
                            item={fullscreenItem}
                            depth={depth}
                            theme={getDomainTheme(fullscreenItem.paper.domain)}
                            onJumpToChapterLabel={(label) => {
                              const matched = fullscreenItem.reel.chapters.find(
                                (c) => c.label.toLowerCase() === label.toLowerCase()
                              );
                              if (matched) {
                                onSeekSecond(matched.startSec);
                                setFullscreenDrawerTab(null);
                              }
                            }}
                          />
                        </div>
                      </div>
                    ) : fullscreenDrawerTab === 'cite' ? (
                      <div className="space-y-3">
                        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">BibTeX</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyText('BibTeX', fullscreenItem.reel.bibtex)}
                              className="px-2.5 py-1 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold"
                            >
                              Copy BibTeX
                            </button>
                          </div>
                          <pre className="text-[11px] font-mono text-[#181C3A]/85 overflow-x-auto whitespace-pre-wrap">
                            {fullscreenItem.reel.bibtex}
                          </pre>
                        </div>
                        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">APA 7th Edition</span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyText('APA', formatApaCitation(fullscreenItem.paper))
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#181C3A] text-white text-xs font-semibold"
                            >
                              Copy APA
                            </button>
                          </div>
                          <p className="text-xs text-[#181C3A]/85 leading-relaxed">
                            {formatApaCitation(fullscreenItem.paper)}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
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
                                    active ? 'bg-[#4F46E5] text-white' : 'text-[#181C3A]/70'
                                  }`}
                                >
                                  {labels[tab]}
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => setFlagMenuOpen((v) => !v)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#9A3412]"
                          >
                            <Flag className="w-3.5 h-3.5" />
                            Flag Issue
                          </button>
                        </div>

                        {flagMenuOpen && (
                          <div className="bg-white border border-[#F97316]/35 rounded-2xl p-3 space-y-2">
                            <div className="text-xs font-semibold text-[#181C3A]">
                              Report Fact-Check Issue
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                'Number or chart mismatch',
                                'Overstated causal claim',
                                'Citation issue',
                              ].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => {
                                    onFlagReel(fullscreenItem.reel.id, preset);
                                    setFlagMenuOpen(false);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#FFF7ED] text-[#9A3412] text-xs font-medium"
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (customFlagReason.trim().length < 3) return;
                                onFlagReel(fullscreenItem.reel.id, customFlagReason.trim());
                                setCustomFlagReason('');
                                setFlagMenuOpen(false);
                              }}
                              className="flex gap-1.5"
                            >
                              <input
                                type="text"
                                value={customFlagReason}
                                onChange={(e) => setCustomFlagReason(e.target.value)}
                                placeholder="Other note..."
                                className="flex-1 px-2.5 py-1 rounded-lg bg-[#F7F4ED] border border-[#181C3A]/15 text-xs"
                              />
                              <button
                                type="submit"
                                className="px-2.5 py-1 rounded-lg bg-[#F97316] text-white text-xs font-semibold"
                              >
                                Send
                              </button>
                            </form>
                          </div>
                        )}

                        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4 text-xs sm:text-sm text-[#181C3A]/90 leading-relaxed">
                          {fullscreenItem.reel.summaries[depth]}
                        </div>

                        <div className="space-y-1.5">
                          {fullscreenItem.reel.scenes.map((sc, sIdx) => {
                            const startSec = fullscreenItem.reel.chapters[sIdx]?.startSec ?? 0;
                            return (
                              <button
                                key={sc.id}
                                type="button"
                                onClick={() => {
                                  unlockSharedAudio();
                                  onSeekSecond(startSec);
                                  setFullscreenDrawerTab(null);
                                }}
                                className="w-full text-left p-3 rounded-2xl bg-white border border-[#181C3A]/12 hover:border-[#4F46E5]"
                              >
                                <div className="flex items-center justify-between text-[11px] font-mono text-[#4F46E5] font-semibold">
                                  <span>{sc.chapterLabel}</span>
                                  <span>@{formatDuration(startSec)}</span>
                                </div>
                                <div className="text-xs font-bold text-[#181C3A] mt-0.5">
                                  {sc.headline}
                                </div>
                                <p className="text-xs text-[#181C3A]/75 mt-0.5 leading-relaxed">
                                  {sc.narration}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Deep Dive & Comments Slide-Over Drawer (outside fullscreen) */}
      {drawerItem && (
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
                  {drawerItem.paper.domain} · {drawerItem.paper.venue} ({drawerItem.paper.year})
                </span>
                <h2 className="font-display text-lg font-bold text-[#181C3A] mt-0.5 leading-snug">
                  {drawerItem.paper.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrawerItem(null);
                  setFlagMenuOpen(false);
                }}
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
                  aria-selected={drawerTab === 'breakdown'}
                  onClick={() => setDrawerTab('breakdown')}
                  className={`px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                    drawerTab === 'breakdown'
                      ? 'bg-[#181C3A] text-white'
                      : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                  }`}
                >
                  Summary &amp; Script
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'chat'}
                  onClick={() => setDrawerTab('chat')}
                  className={`px-3 py-1 rounded-xl text-xs font-semibold transition-colors ${
                    drawerTab === 'chat'
                      ? 'bg-[#4F46E5] text-white'
                      : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                  }`}
                >
                  Comments &amp; Q&amp;A
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFlagMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#9A3412]"
                >
                  <Flag className="w-3.5 h-3.5" />
                  Flag
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = drawerItem.paper.id;
                    setDrawerItem(null);
                    onOpenWorkspace(id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E]"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  16:9 Workspace
                </button>
              </div>
            </div>

            {flagMenuOpen && (
              <div className="bg-white border border-[#F97316]/35 rounded-2xl p-3 space-y-2">
                <div className="text-xs font-semibold text-[#181C3A]">Report Fact-Check Issue</div>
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
                        onFlagReel(drawerItem.reel.id, preset);
                        setFlagMenuOpen(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xl text-left text-xs font-medium text-[#181C3A] bg-[#F7F4ED] hover:bg-[#FFF7ED] hover:text-[#9A3412]"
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
                    onFlagReel(drawerItem.reel.id, note);
                    setCustomFlagReason('');
                    setFlagMenuOpen(false);
                  }}
                  className="flex gap-1.5 pt-1 border-t border-[#181C3A]/10"
                >
                  <input
                    type="text"
                    value={customFlagReason}
                    onChange={(e) => setCustomFlagReason(e.target.value)}
                    placeholder="Other note..."
                    maxLength={500}
                    className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[#F7F4ED] border border-[#181C3A]/15 text-xs text-[#181C3A]"
                  />
                  <button
                    type="submit"
                    disabled={customFlagReason.trim().length < 3}
                    className="px-2.5 py-1 rounded-lg bg-[#F97316] text-white text-xs font-semibold disabled:opacity-45"
                  >
                    Send
                  </button>
                </form>
              </div>
            )}

            {drawerTab === 'chat' ? (
              <div className="space-y-4">
                <CommentsTrayContent
                  reelId={drawerItem.reel.id || drawerItem.paper.id}
                  initialCount={getDisplayCommentCount(
                    drawerItem,
                    liveCommentCountById[drawerItem.reel.id || drawerItem.paper.id]
                  )}
                  onRequireSignIn={onRequireSignIn}
                  onNotify={onNotify}
                  onCountChange={(count) => {
                    const key = drawerItem.reel.id || drawerItem.paper.id;
                    setLiveCommentCountById((prev) =>
                      prev[key] === count ? prev : { ...prev, [key]: count }
                    );
                  }}
                />

                <div className="bg-white border border-[#181C3A]/15 rounded-3xl p-4">
                  <ErrorBoundary
                    inline
                    resetKey={drawerItem.paper.id}
                    fallbackTitle="Paper Q&A unavailable"
                  >
                    <PaperChatPanel
                      item={drawerItem}
                      depth={depth}
                      theme={getDomainTheme(drawerItem.paper.domain)}
                      onJumpToChapterLabel={(label) => {
                        const matched = drawerItem.reel.chapters.find(
                          (c) => c.label.toLowerCase() === label.toLowerCase()
                        );
                        if (matched) {
                          onSeekSecond(matched.startSec);
                          setDrawerItem(null);
                        }
                      }}
                    />
                  </ErrorBoundary>
                </div>
              </div>
            ) : (
              <>
                <div
                  role="tablist"
                  aria-label="Explanation depth"
                  className="inline-flex p-1 rounded-2xl bg-white border border-[#181C3A]/15 gap-1"
                >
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
                  {drawerItem.reel.summaries[depth]}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#181C3A]/75">Chapter Transcript</h3>
                  {drawerItem.reel.scenes.map((sc, sIdx) => {
                    const startSec = drawerItem.reel.chapters[sIdx]?.startSec ?? 0;
                    const activeSceneIdx = resolveTimelineAtSecond(
                      drawerItem.reel,
                      elapsedSec
                    ).sceneIndex;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => {
                          onSeekSecond(startSec);
                          setDrawerItem(null);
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
                  {drawerItem.reel.glossary.map((g) => (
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
  );
};
