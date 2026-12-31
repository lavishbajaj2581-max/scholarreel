import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import {
  approveAndPublishDraftReel,
  auth,
  checkAdminClaimStatus,
  checkExistingReelInFirestore,
  claimFirstAdmin,
  DEFAULT_AGENT_CONFIG,
  deletePaperAndReelFromFirestore,
  fetchAllPapersAndReelsForAdmin,
  fetchExistingDoiSlugs,
  fetchExploreReelsPage,
  fetchFeedItemById,
  fetchOpenReelFlagsForAdmin,
  fetchPublishedReelCounts,
  fetchPublishedReelsPage,
  fetchReelsByFieldPage,
  fetchReelsByIdsBatch,
  fetchTodayReelsPage,
  flagReelForFactCheck,
  getCachedPublishedReelCounts,
  getCurrentUserIdToken,
  incrementCachedPublishedCount,
  incrementReelLikeCount,
  incrementReelSaveCount,
  incrementReelView,
  invalidatePublicFeedCaches,
  linkGeneratedReelToUser,
  loadAgentConfig,
  PAGE_SIZE,
  publishNewPaperAndReelToFirestore,
  publishPaperAndReelToFirestore,
  recordUserWatchedReel,
  resolveReelFlag,
  saveAgentConfig,
  saveUserInterests,
  saveUserPreferences,
  toggleUserLikedReel,
  toggleUserSavedReel,
  type PublishedCountsMap,
} from './lib/firebase';
import { appendUniqueById, buildExploreInterestsKey, getLocalTodayBounds } from './lib/pagination';
import {
  buildRoutePath,
  getSceneStartSecond,
  mergeFeedCatalog,
  parseAppRoute,
  resolveTimelineAtSecond,
  resolveUniquePaperSlug,
  sortFeedItemsNewestFirst,
  toDoiSlug,
} from './lib/reelLogic';
import { isAutoFreshnessDue } from './lib/agentPipeline';
import { formatFriendlyAiError } from './lib/aiErrors';
import {
  applyCounterDelta,
  clampEngagementCount,
  extractFirebaseErrorInfo,
  getDisplayEngagementCounts,
  isLikelyReelSeoSlug,
  resolveReelDocId,
  type ReelEngagementOverride,
  type ReelEngagementOverrideMap,
} from './lib/engagement';
import { stopAllSharedAudio, unlockSharedAudio } from './lib/ttsEngine';
import { ensureAudioOriginPreconnect } from './utils/audioCache';
import {
  type AgentConfig,
  type AppRoute,
  type ExplanationDepth,
  type FeedItem,
  type PlaybackSpeed,
  type ReelFlag,
  type UserProfile,
} from './types/scholar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedLoadingSkeleton, WorkspaceLoadingSkeleton } from './components/LoadingSkeletons';
import { TopNav } from './components/TopNav';
import { FeedView } from './components/FeedView';
import { ReelWorkspaceView } from './components/ReelWorkspaceView';
import { CatalogView } from './components/CatalogView';
import { OnboardingModal } from './components/OnboardingModal';
import { RadarView } from './components/RadarView';
import { AdminStudioView, type AgentLogEntry } from './components/AdminStudioView';
import { ReelPlayerProvider } from './components/ReelPlayerContext';
import { HomeView } from './components/HomeView';
import { KnowledgeBoxView } from './components/KnowledgeBoxView';
import { HowItWorksView } from './components/HowItWorksView';
import { SignInRequiredModal } from './components/SignInRequiredModal';
import { ShareReelModal } from './components/ShareReelModal';
import { ShareBiteModal } from './components/ShareBiteModal';
import { FieldHubView } from './components/FieldHubView';
import { expandDomainOrFieldMatchTerms, OPENALEX_DOMAINS } from './data/openalexTaxonomy';
import {
  buildReelSharePayload,
  buildSiteSharePayload,
  triggerKnowledgeBiteNativeShareSync,
  triggerNativeShareSync,
  type BiteSharePayload,
  type SharePayload,
} from './lib/share';
import {
  extractReelSeoContent,
  getReelSeoSlug,
  isPlainLeftClick,
  matchesReelSlug,
  resolveFieldFromSlug,
  resolveReelRouteMatch,
  toFieldSlug,
} from './lib/seo';

const SPEED_CYCLE: PlaybackSpeed[] = [1, 1.25, 1.5];

interface FeedFilterBucket {
  items: FeedItem[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  loaded: boolean;
}

interface ExplorePaginationState {
  key: string;
  items: FeedItem[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  loaded: boolean;
}

interface LibraryPaginationState {
  key: string;
  items: FeedItem[];
  offset: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  totalIds: number;
}

function getFeedBucketKey(filter: string): string {
  if (!filter || filter === 'All') return 'ALL';
  if ((OPENALEX_DOMAINS as readonly string[]).includes(filter)) {
    return `domain:${filter}`;
  }
  return `field:${filter}`;
}

function isDomainFeedFilter(filter: string): boolean {
  return (OPENALEX_DOMAINS as readonly string[]).includes(filter);
}

function hydrateInitialReelsFromWindow(): FeedItem[] {
  if (typeof window === 'undefined') return [];
  const raw = window.__INITIAL_REELS__;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const todayIso = new Date().toISOString().slice(0, 10);
  return raw
    .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.title === 'string')
    .map((entry) => {
      const slug = (entry.slug || entry.id).trim();
      const field = (entry.field || 'Computer Science').trim();
      const fieldSlug = (entry.fieldSlug || toFieldSlug(field)).trim();
      const hookLine = (entry.hookLine || '').trim();
      const domain = field;
      return {
        paper: {
          id: entry.id,
          doi: entry.id,
          title: entry.title,
          authors: ['ScholarReel Contributors'],
          year: new Date().getUTCFullYear(),
          publishedAt: todayIso,
          venue: 'Open-Access Repository',
          isPreprint: false,
          openAccessLicense: 'CC-BY-4.0',
          domain,
          field,
          topics: [field],
          citations: 0,
          trendScore: 80,
          sourceUrl: '',
          pdfUrl: '',
          status: 'published' as const,
        },
        reel: {
          id: entry.id,
          paperId: entry.id,
          slug,
          fieldSlug,
          title: entry.title,
          hookLine,
          totalDurationSec: 180,
          chapters: [{ id: 'ch-1', label: 'Overview', startSec: 0, endSec: 180 }],
          scenes: [
            {
              id: 'sc-1',
              chapterLabel: 'Overview',
              durationSec: 180,
              visualType: 'kinetic_hook',
              headline: entry.title,
              subtext: hookLine,
              narration: hookLine || entry.title,
              svgCode: '',
              visualData: {},
              citationQuote: '',
            },
          ],
          summaries: {
            eli5: hookLine || entry.title,
            practitioner: hookLine || entry.title,
            scholarly: hookLine || entry.title,
          },
          glossary: [],
          bibtex: '',
          factCheckScore: 90,
          flaggedCount: 0,
          viewCount: 0,
          publishedAt: todayIso,
          publishedAtIso: todayIso,
          updatedAtIso: todayIso,
          status: 'published' as const,
          domain,
          field,
          topics: [field],
        },
      };
    });
}

function isWindowStubFeedItem(entry: FeedItem): boolean {
  return (
    entry.reel.scenes.length === 1 &&
    entry.reel.scenes[0].id === 'sc-1' &&
    !entry.reel.scenes[0].svgCode &&
    !entry.reel.seo &&
    entry.reel.glossary.length === 0 &&
    !entry.reel.bibtex
  );
}

const SAVED_INTERESTS_STORAGE_KEY = 'scholarreel_saved_interests';

function loadSavedInterestsFromLocalStorage(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_INTERESTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0))
    );
  } catch {
    return [];
  }
}

interface ScholarReelAppProps {
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

function ScholarReelApp({ toastMessage, showToast }: ScholarReelAppProps) {
  const {
    currentUser,
    userProfile,
    authLoading,
    authActionBusy,
    showSignInModal,
    signInModalReason,
    openSignInModal,
    closeSignInModal,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    signOut,
    updateLocalUserProfile: setUserProfile,
  } = useAuth();
  const authReady = !authLoading;

  const [route, setRoute] = useState<AppRoute>(() =>
    parseAppRoute(typeof window !== 'undefined' ? window.location.pathname : '/feed')
  );

  const [adminClaimStatus, setAdminClaimStatus] = useState<{
    claimed: boolean;
    adminUid: string | null;
  }>({ claimed: false, adminUid: null });
  const [shareModalPayload, setShareModalPayload] = useState<SharePayload | null>(null);
  const [shareBitePayload, setShareBitePayload] = useState<BiteSharePayload | null>(null);

  const initialWindowReels = useMemo(() => hydrateInitialReelsFromWindow(), []);
  const [firestoreItems, setFirestoreItems] = useState<FeedItem[]>(initialWindowReels);

  const firstLoadedAudioUrl =
    firestoreItems.find((entry) => Boolean(entry.reel.audioUrl))?.reel.audioUrl ||
    (typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_SUPABASE_URL as string | undefined) || '' : '');
  useEffect(() => {
    if (firstLoadedAudioUrl) {
      ensureAudioOriginPreconnect(firstLoadedAudioUrl);
    }
  }, [firstLoadedAudioUrl]);
  const [extraPagedItems, setExtraPagedItems] = useState<FeedItem[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [lastFeedCursor, setLastFeedCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreReels, setHasMoreReels] = useState(false);
  const [loadingMoreReels, setLoadingMoreReels] = useState(false);
  const [feedLoading, setFeedLoading] = useState(false);
  const [publishedCounts, setPublishedCounts] = useState<PublishedCountsMap | null>(() =>
    getCachedPublishedReelCounts()
  );
  const [todayBucket, setTodayBucket] = useState<FeedFilterBucket>({
    items: [],
    lastCursor: null,
    hasMore: false,
    loaded: false,
  });
  const [todayLoading, setTodayLoading] = useState(false);
  const [feedBuckets, setFeedBuckets] = useState<Record<string, FeedFilterBucket>>({});
  const [feedLoadingFilter, setFeedLoadingFilter] = useState(false);
  const [feedLoadError, setFeedLoadError] = useState<string | null>(null);
  const [exploreState, setExploreState] = useState<ExplorePaginationState>({
    key: '',
    items: [],
    lastCursor: null,
    hasMore: false,
    loading: false,
    loadingMore: false,
    loaded: false,
  });
  const [savedLib, setSavedLib] = useState<LibraryPaginationState>({
    key: '',
    items: [],
    offset: 0,
    hasMore: false,
    loading: false,
    loadingMore: false,
    totalIds: 0,
  });
  const [generatedLib, setGeneratedLib] = useState<LibraryPaginationState>({
    key: '',
    items: [],
    offset: 0,
    hasMore: false,
    loading: false,
    loadingMore: false,
    totalIds: 0,
  });

  const [localInterests, setLocalInterests] = useState<string[]>(() =>
    loadSavedInterestsFromLocalStorage()
  );
  const [feedFilter, setFeedFilter] = useState<string>('All');
  const [feedViewMode, setFeedViewMode] = useState<'latest' | 'all'>('latest');
  const [depth, setDepth] = useState<ExplanationDepth>('practitioner');
  const [localWatchedIds, setLocalWatchedIds] = useState<string[]>([]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [seekRevision, setSeekRevision] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [isMuted, setIsMuted] = useState(false);

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [isFirstTimeOnboarding, setIsFirstTimeOnboarding] = useState(false);

  // Personalized 3-step topic generation state
  const [generatingTopic, setGeneratingTopic] = useState<string | null>(null);
  const [generationStep, setGenerationStep] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [pendingGenerateKeyword, setPendingGenerateKeyword] = useState<string | null>(null);
  const [autoOpenPaperId, setAutoOpenPaperId] = useState<string | null>(null);
  const [globalAutoOpenItem, setGlobalAutoOpenItem] = useState<FeedItem | null>(null);
  const recordedWatchedSetRef = useRef<Set<string>>(new Set());

  // Admin Agent Studio & Smart Auto-Freshness state
  const [agentConfig, setAgentConfig] = useState<AgentConfig>(DEFAULT_AGENT_CONFIG);
  const [adminItems, setAdminItems] = useState<FeedItem[]>([]);
  const [openFlags, setOpenFlags] = useState<ReelFlag[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [cycleRunning, setCycleRunning] = useState(false);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState(0);
  const [cycleLogs, setCycleLogs] = useState<AgentLogEntry[]>([]);
  const [criticWarningsById, setCriticWarningsById] = useState<Record<string, string[]>>({});
  const [freshnessBannerHours, setFreshnessBannerHours] = useState<number | null>(null);
  const [autoRunOnStale, setAutoRunOnStale] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('scholarreel_autorun_stale') === '1';
    } catch {
      return false;
    }
  });

  const viewedSetRef = useRef<Set<string>>(new Set());
  const autoFreshnessCheckedRef = useRef(false);
  const [engagementOverrides, setEngagementOverrides] = useState<ReelEngagementOverrideMap>({});
  const engagementInFlightRef = useRef<Set<string>>(new Set());

  const feedItems = useMemo(
    () =>
      mergeFeedCatalog({
        firestoreItems: [...firestoreItems, ...extraPagedItems],
        starterItems: [],
        deletedIds,
      }),
    [firestoreItems, extraPagedItems, deletedIds]
  );

  const firestoreIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const item of firestoreItems) ids.add(item.reel.id);
    for (const item of extraPagedItems) ids.add(item.reel.id);
    return ids;
  }, [firestoreItems, extraPagedItems]);

  const routeRef = useRef(route);
  routeRef.current = route;
  const lastNonKbRouteRef = useRef<AppRoute>({ view: 'home' });

  // Normalize legacy /interests and /settings route URLs cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clean = window.location.pathname.replace(/\/+$/, '');
    if (clean === '/interests' || clean.startsWith('/interests/')) {
      window.history.replaceState({}, '', '/explore');
    } else if (clean === '/settings' || clean.startsWith('/settings/')) {
      window.history.replaceState({}, '', '/radar');
    }
  }, []);

  const navigateTo = useCallback((nextRoute: AppRoute) => {
    stopAllSharedAudio();
    if (routeRef.current.view !== 'knowledge-box' && nextRoute.view === 'knowledge-box') {
      lastNonKbRouteRef.current = routeRef.current;
    } else if (nextRoute.view !== 'knowledge-box') {
      lastNonKbRouteRef.current = nextRoute;
    }
    setRoute(nextRoute);
    setIsPlaying(false);
    setElapsedSec(0);
    if (typeof window !== 'undefined') {
      const targetPath = buildRoutePath(nextRoute);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      if (routeRef.current.view === 'feed' && (e.state as { fromFeed?: boolean } | null)?.fromFeed) {
        return;
      }
      const nextRoute = parseAppRoute(window.location.pathname);
      if (buildRoutePath(nextRoute) !== buildRoutePath(routeRef.current)) {
        stopAllSharedAudio();
        setRoute(nextRoute);
        setIsPlaying(false);
        setElapsedSec(0);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const feedReqSeqRef = useRef(0);
  const todayReqSeqRef = useRef(0);
  const exploreReqSeqRef = useRef(0);
  const savedLibReqSeqRef = useRef(0);
  const generatedLibReqSeqRef = useRef(0);
  const countsFetchedRef = useRef(false);
  const loadMoreFeedLockRef = useRef(false);
  const loadMoreExploreLockRef = useRef(false);
  const loadMoreSavedLockRef = useRef(false);
  const loadMoreGeneratedLockRef = useRef(false);
  const fetchedTodayKeyRef = useRef<string>('');
  const fetchedExploreKeyRef = useRef<string>('');
  const fetchedSavedKeyRef = useRef<string>('');
  const fetchedGeneratedKeyRef = useRef<string>('');
  const adminLoadedForUidRef = useRef<string>('');
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const todayDateKey = getLocalTodayBounds().dateKey;

  const refreshPublishedCounts = useCallback(async (forceRefresh = false) => {
    try {
      const counts = await fetchPublishedReelCounts({ skipCache: forceRefresh });
      if (counts) {
        setPublishedCounts(counts);
      }
    } catch {
      // Non-fatal; existing badges remain displayed
    }
  }, []);
  const refreshPublishedCountsRef = useRef(refreshPublishedCounts);
  refreshPublishedCountsRef.current = refreshPublishedCounts;

  const loadFeedFromFirestore = useCallback(
    async (forceRefresh = false) => {
      setFeedLoading(true);
      try {
        if (forceRefresh) {
          invalidatePublicFeedCaches({ includeCounts: true });
          fetchedTodayKeyRef.current = '';
          fetchedExploreKeyRef.current = '';
          countsFetchedRef.current = false;
          setFeedBuckets({});
          setTodayBucket({ items: [], lastCursor: null, hasMore: false, loaded: false });
          setExploreState({
            key: '',
            items: [],
            lastCursor: null,
            hasMore: false,
            loading: false,
            loadingMore: false,
            loaded: false,
          });
        }
        const page = await fetchPublishedReelsPage({
          pageSize: PAGE_SIZE,
          skipCache: forceRefresh,
        });
        setFeedLoadError(page.error ?? null);
        // Never auto-retry on re-renders; only explicit Retry clears initialFeedFetchedRef
        initialFeedFetchedRef.current = true;
        setFirestoreItems(page.items);
        setExtraPagedItems([]);
        setLastFeedCursor(page.lastCursor);
        setHasMoreReels(page.hasMore);
        if (forceRefresh) {
          void refreshPublishedCounts(true);
        }
      } catch (err) {
        initialFeedFetchedRef.current = true;
        setFeedLoadError(err instanceof Error ? err.message : 'Unable to load published reels.');
      } finally {
        setFeedLoading(false);
      }
    },
    [refreshPublishedCounts]
  );

  const initialFeedFetchedRef = useRef(false);
  const fetchedFieldSlugsRef = useRef<Set<string>>(new Set());
  const fetchedReelSlugsRef = useRef<Set<string>>(new Set());
  const feedItemsRef = useRef<FeedItem[]>([]);
  feedItemsRef.current = feedItems;

  const ensureAllFeedLoaded = useCallback(() => {
    if (initialFeedFetchedRef.current) {
      feedReqSeqRef.current += 1;
      setFeedLoadingFilter(false);
      return;
    }
    initialFeedFetchedRef.current = true;
    const seq = ++feedReqSeqRef.current;
    setFeedLoadingFilter(true);
    void fetchPublishedReelsPage({ pageSize: PAGE_SIZE })
      .then((page) => {
        if (page.error) {
          // Keep initialFeedFetchedRef.current = true so re-renders never auto-retry; Retry button resets it
          setFeedLoadError(page.error);
        } else {
          setFeedLoadError(null);
        }
        if (page.items.length > 0) {
          setFirestoreItems((prev) => {
            const nonStubPrev = prev.filter((item) => !isWindowStubFeedItem(item));
            return appendUniqueById(page.items, nonStubPrev, (item) => item.paper.id);
          });
        }
        setLastFeedCursor(page.lastCursor);
        setHasMoreReels(page.hasMore);
        if (seq === feedReqSeqRef.current) {
          setFeedLoadingFilter(false);
        }
      })
      .catch((err) => {
        // Keep initialFeedFetchedRef.current = true; retries are strictly manual
        setFeedLoadError(err instanceof Error ? err.message : 'Unable to load published reels.');
        if (seq === feedReqSeqRef.current) {
          setFeedLoadingFilter(false);
        }
      });
  }, []);
  const ensureAllFeedLoadedRef = useRef(ensureAllFeedLoaded);
  ensureAllFeedLoadedRef.current = ensureAllFeedLoaded;

  const handleSelectLatestTab = useCallback(() => {
    setFeedViewMode('latest');
    setFeedFilter('All');
    setCurrentIndex(0);
    setIsPlaying(false);
    setElapsedSec(0);
    feedReqSeqRef.current += 1;
    setFeedLoadingFilter(false);
  }, []);

  const handleSelectAllTab = useCallback(() => {
    setFeedViewMode('all');
    setFeedFilter('All');
    setCurrentIndex(0);
    setIsPlaying(false);
    setElapsedSec(0);
    ensureAllFeedLoaded();
  }, [ensureAllFeedLoaded]);

  const handleSelectFeedFilter = useCallback(
    (nextFilter: string) => {
      if (!nextFilter || nextFilter === 'All') {
        handleSelectAllTab();
        return;
      }

      setFeedViewMode('all');
      setFeedFilter(nextFilter);
      setCurrentIndex(0);
      setIsPlaying(false);
      setElapsedSec(0);

      const key = getFeedBucketKey(nextFilter);
      if (feedBuckets[key]?.loaded) {
        feedReqSeqRef.current += 1;
        setFeedLoadingFilter(false);
        return;
      }

      const seq = ++feedReqSeqRef.current;
      setFeedLoadingFilter(true);
      const queryParams = isDomainFeedFilter(nextFilter)
        ? { domainLabel: nextFilter, pageSize: PAGE_SIZE }
        : { fieldLabel: nextFilter, pageSize: PAGE_SIZE };

      void fetchReelsByFieldPage(queryParams)
        .then((page) => {
          if (seq !== feedReqSeqRef.current) return;
          setFeedLoadError(page.error ?? null);
          if (!page.error) {
            setFeedBuckets((prev) => ({
              ...prev,
              [key]: {
                items: page.items,
                lastCursor: page.lastCursor,
                hasMore: page.hasMore,
                loaded: true,
              },
            }));
          }
          setFeedLoadingFilter(false);
        })
        .catch((err) => {
          if (seq !== feedReqSeqRef.current) return;
          setFeedLoadError(err instanceof Error ? err.message : 'Unable to load reels for this field.');
          setFeedLoadingFilter(false);
          showToast(err instanceof Error ? err.message : 'Unable to load reels for this field.');
        });
    },
    [feedBuckets, handleSelectAllTab, showToast]
  );

  const handleLoadMoreReels = useCallback(async () => {
    if (loadMoreFeedLockRef.current) return;

    if (feedViewMode === 'latest') {
      if (loadingMoreReels || !todayBucket.hasMore || !todayBucket.lastCursor) return;
      loadMoreFeedLockRef.current = true;
      const seq = ++todayReqSeqRef.current;
      setLoadingMoreReels(true);
      try {
        const nextPage = await fetchTodayReelsPage({
          pageSize: PAGE_SIZE,
          cursor: todayBucket.lastCursor,
        });
        if (seq !== todayReqSeqRef.current) return;
        setTodayBucket((prev) => ({
          items: appendUniqueById(prev.items, nextPage.items, (item) => item.paper.id),
          lastCursor: nextPage.lastCursor,
          hasMore: nextPage.hasMore,
          loaded: true,
        }));
      } catch (err) {
        if (seq === todayReqSeqRef.current) {
          showToastRef.current(
            err instanceof Error ? err.message : 'Unable to load more reels from today.'
          );
        }
      } finally {
        loadMoreFeedLockRef.current = false;
        if (seq === todayReqSeqRef.current) {
          setLoadingMoreReels(false);
        }
      }
      return;
    }

    if (feedFilter && feedFilter !== 'All') {
      const key = getFeedBucketKey(feedFilter);
      const bucket = feedBuckets[key];
      if (loadingMoreReels || !bucket || !bucket.hasMore || !bucket.lastCursor) return;
      loadMoreFeedLockRef.current = true;
      const seq = ++feedReqSeqRef.current;
      setLoadingMoreReels(true);
      try {
        const queryParams = isDomainFeedFilter(feedFilter)
          ? { domainLabel: feedFilter, pageSize: PAGE_SIZE, cursor: bucket.lastCursor }
          : { fieldLabel: feedFilter, pageSize: PAGE_SIZE, cursor: bucket.lastCursor };
        const nextPage = await fetchReelsByFieldPage(queryParams);
        if (seq !== feedReqSeqRef.current) return;
        setFeedBuckets((prev) => {
          const current = prev[key];
          if (!current) return prev;
          return {
            ...prev,
            [key]: {
              items: appendUniqueById(current.items, nextPage.items, (item) => item.paper.id),
              lastCursor: nextPage.lastCursor,
              hasMore: nextPage.hasMore,
              loaded: true,
            },
          };
        });
      } catch (err) {
        if (seq === feedReqSeqRef.current) {
          showToastRef.current(
            err instanceof Error ? err.message : 'Unable to load additional reels.'
          );
        }
      } finally {
        loadMoreFeedLockRef.current = false;
        if (seq === feedReqSeqRef.current) {
          setLoadingMoreReels(false);
        }
      }
      return;
    }

    if (loadingMoreReels || !hasMoreReels || !lastFeedCursor) return;
    loadMoreFeedLockRef.current = true;
    setLoadingMoreReels(true);
    try {
      const nextPage = await fetchPublishedReelsPage({
        pageSize: PAGE_SIZE,
        cursor: lastFeedCursor,
      });
      setExtraPagedItems((prev) => appendUniqueById(prev, nextPage.items, (i) => i.paper.id));
      setLastFeedCursor(nextPage.lastCursor);
      setHasMoreReels(nextPage.hasMore);
    } catch (err) {
      showToastRef.current(err instanceof Error ? err.message : 'Unable to load additional reels.');
    } finally {
      loadMoreFeedLockRef.current = false;
      setLoadingMoreReels(false);
    }
  }, [feedBuckets, feedFilter, feedViewMode, hasMoreReels, lastFeedCursor, loadingMoreReels, todayBucket]);

  const routeView = route.view;
  const routePaperId = route.view === 'reel' ? route.paperId : '';
  const routeFieldSlug = route.view === 'field' ? route.fieldSlug : '';

  // True database-wide published counts via module-level singleton (30-min TTL, stats/global first)
  useEffect(() => {
    if (routeView !== 'home' && routeView !== 'feed' && routeView !== 'explore') return;
    if (countsFetchedRef.current) return;
    countsFetchedRef.current = true;
    void refreshPublishedCountsRef.current(false);
  }, [routeView]);

  // Latest tab: load ONLY reels uploaded today (strictly primitive deps)
  useEffect(() => {
    if (routeView !== 'feed' || feedViewMode !== 'latest') return;
    if (fetchedTodayKeyRef.current === todayDateKey) return;
    fetchedTodayKeyRef.current = todayDateKey;

    const seq = ++todayReqSeqRef.current;
    setTodayLoading(true);
    void fetchTodayReelsPage({ pageSize: PAGE_SIZE })
      .then((page) => {
        if (seq !== todayReqSeqRef.current) return;
        setFeedLoadError(page.error ?? null);
        // Keep fetchedTodayKeyRef set so failed fetches never auto-retry on re-renders
        setTodayBucket({
          items: page.items,
          lastCursor: page.lastCursor,
          hasMore: page.hasMore,
          loaded: true,
        });
        setTodayLoading(false);
      })
      .catch((err) => {
        if (seq !== todayReqSeqRef.current) return;
        // Keep fetchedTodayKeyRef set; retries are strictly manual via Retry button
        setFeedLoadError(err instanceof Error ? err.message : "Unable to load today's reels.");
        setTodayBucket({ items: [], lastCursor: null, hasMore: false, loaded: true });
        setTodayLoading(false);
        showToastRef.current(
          err instanceof Error ? err.message : "Unable to load today's reels."
        );
      });
  }, [routeView, feedViewMode, todayDateKey]);

  // One-time cached paginated fetch (pageSize: 25) for ALL reels (strictly primitive deps)
  useEffect(() => {
    const shouldPreloadAll =
      (routeView === 'feed' && feedViewMode !== 'latest') || routeView === 'explore';
    if (!shouldPreloadAll || initialFeedFetchedRef.current) {
      return;
    }
    ensureAllFeedLoadedRef.current();
  }, [routeView, feedViewMode]);

  // Field-scoped query for /field/:fieldSlug so older reels in that field load without scanning the whole catalog
  useEffect(() => {
    if (routeView !== 'field' || !routeFieldSlug) return;
    const normalizedSlug = routeFieldSlug.trim().toLowerCase().replace(/\/+$/, '');
    if (!normalizedSlug || fetchedFieldSlugsRef.current.has(normalizedSlug)) return;
    fetchedFieldSlugsRef.current.add(normalizedSlug);

    let cancelled = false;
    void fetchReelsByFieldPage({ fieldSlug: normalizedSlug, pageSize: PAGE_SIZE })
      .then((page) => {
        if (cancelled || page.items.length === 0) return;
        setFirestoreItems((prev) => {
          const byId = new Map(prev.map((entry) => [entry.paper.id, entry]));
          for (const item of page.items) {
            const existing = byId.get(item.paper.id);
            if (!existing || isWindowStubFeedItem(existing)) {
              byId.set(item.paper.id, item);
            }
          }
          return Array.from(byId.values());
        });
      })
      .catch(() => {
        // Non-fatal; already-loaded items remain displayed
      });

    return () => {
      cancelled = true;
    };
  }, [routeView, routeFieldSlug]);

  const [checkedReelSlug, setCheckedReelSlug] = useState<string | null>(null);

  // If deep-linked to /reel/:slug and missing (or only a lightweight SSR stub), fetch that single reel once
  useEffect(() => {
    if (routeView !== 'reel' || !routePaperId) {
      setCheckedReelSlug(null);
      return;
    }
    const existing = feedItemsRef.current.find((entry) => matchesReelSlug(entry, routePaperId));
    if (existing && !isWindowStubFeedItem(existing)) {
      setCheckedReelSlug(routePaperId);
      return;
    }
    const normalizedKey = routePaperId.trim().toLowerCase();
    if (fetchedReelSlugsRef.current.has(normalizedKey)) {
      setCheckedReelSlug(routePaperId);
      return;
    }
    fetchedReelSlugsRef.current.add(normalizedKey);

    let cancelled = false;
    void fetchFeedItemById(routePaperId).then((found) => {
      if (cancelled) return;
      if (found) {
        setFirestoreItems((prev) => {
          const idx = prev.findIndex((e) => e.paper.id === found.paper.id);
          if (idx === -1) return [found, ...prev];
          if (isWindowStubFeedItem(prev[idx])) {
            const next = [...prev];
            next[idx] = found;
            return next;
          }
          return prev;
        });
      }
      setCheckedReelSlug(routePaperId);
    });
    return () => {
      cancelled = true;
    };
  }, [routeView, routePaperId]);

  // Sync depth when Firestore profile loads
  useEffect(() => {
    if (userProfile?.defaultDepth) {
      setDepth(userProfile.defaultDepth);
    }
  }, [userProfile?.defaultDepth]);

  const currentUserUid = currentUser?.uid ?? null;

  // Check admin claim sentinel independently so it NEVER blocks auth or profile hydration
  useEffect(() => {
    if (!currentUserUid) {
      setAdminClaimStatus({ claimed: false, adminUid: null });
      return;
    }
    let cancelled = false;
    void checkAdminClaimStatus()
      .then((claim) => {
        if (!cancelled) setAdminClaimStatus(claim);
      })
      .catch(() => {
        // Non-fatal; never affect signed-in state
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserUid]);

  const isSignedInUser = Boolean(currentUser && !currentUser.isAnonymous);
  const effectiveInterests = useMemo(
    () => (userProfile ? userProfile.interests : localInterests),
    [userProfile, localInterests]
  );
  const effectiveInterestsRef = useRef<string[]>(effectiveInterests);
  effectiveInterestsRef.current = effectiveInterests;
  const exploreInterestsKey = useMemo(
    () => buildExploreInterestsKey(effectiveInterests),
    [effectiveInterests]
  );
  const effectiveSavedIds = useMemo(
    () => (isSignedInUser ? (userProfile?.savedIds ?? []) : []),
    [isSignedInUser, userProfile?.savedIds]
  );
  const effectiveLikedIds = useMemo(
    () => (isSignedInUser ? (userProfile?.likedIds ?? []) : []),
    [isSignedInUser, userProfile?.likedIds]
  );
  const effectiveWatchedIds = userProfile ? userProfile.watchedIds : localWatchedIds;
  const userGeneratedIds = useMemo(
    () => (isSignedInUser ? (userProfile?.generatedIds ?? []) : []),
    [isSignedInUser, userProfile?.generatedIds]
  );

  // Explore tab: strict 25-reel interest-scoped pagination (strictly primitive deps)
  useEffect(() => {
    if (routeView !== 'explore') return;
    const interests = effectiveInterestsRef.current;
    if (interests.length === 0) {
      if (fetchedExploreKeyRef.current === '__none__') return;
      fetchedExploreKeyRef.current = '__none__';
      exploreReqSeqRef.current += 1;
      setExploreState({
        key: '__none__',
        items: [],
        lastCursor: null,
        hasMore: false,
        loading: false,
        loadingMore: false,
        loaded: true,
      });
      return;
    }

    if (fetchedExploreKeyRef.current === exploreInterestsKey) {
      return;
    }
    fetchedExploreKeyRef.current = exploreInterestsKey;

    const seq = ++exploreReqSeqRef.current;
    setExploreState({
      key: exploreInterestsKey,
      items: [],
      lastCursor: null,
      hasMore: false,
      loading: true,
      loadingMore: false,
      loaded: false,
    });

    void fetchExploreReelsPage({ interests, pageSize: PAGE_SIZE })
      .then((page) => {
        if (seq !== exploreReqSeqRef.current) return;
        setExploreState({
          key: exploreInterestsKey,
          items: page.items,
          lastCursor: page.lastCursor,
          hasMore: page.hasMore,
          loading: false,
          loadingMore: false,
          loaded: true,
        });
      })
      .catch((err) => {
        if (seq !== exploreReqSeqRef.current) return;
        setExploreState({
          key: exploreInterestsKey,
          items: [],
          lastCursor: null,
          hasMore: false,
          loading: false,
          loadingMore: false,
          loaded: true,
        });
        showToastRef.current(err instanceof Error ? err.message : 'Unable to load Explore reels.');
      });
  }, [routeView, exploreInterestsKey]);

  const handleLoadMoreExplore = useCallback(async () => {
    if (
      loadMoreExploreLockRef.current ||
      exploreState.loading ||
      exploreState.loadingMore ||
      !exploreState.hasMore ||
      !exploreState.lastCursor
    ) {
      return;
    }
    loadMoreExploreLockRef.current = true;
    const seq = ++exploreReqSeqRef.current;
    const targetKey = exploreState.key;
    setExploreState((prev) => ({ ...prev, loadingMore: true }));
    try {
      const nextPage = await fetchExploreReelsPage({
        interests: effectiveInterestsRef.current,
        pageSize: PAGE_SIZE,
        cursor: exploreState.lastCursor,
      });
      if (seq !== exploreReqSeqRef.current) return;
      setExploreState((prev) => {
        if (prev.key !== targetKey) return prev;
        return {
          ...prev,
          items: appendUniqueById(prev.items, nextPage.items, (item) => item.paper.id),
          lastCursor: nextPage.lastCursor,
          hasMore: nextPage.hasMore,
          loadingMore: false,
        };
      });
    } catch (err) {
      if (seq === exploreReqSeqRef.current) {
        setExploreState((prev) => ({ ...prev, loadingMore: false }));
        showToastRef.current(
          err instanceof Error ? err.message : 'Unable to load more Explore reels.'
        );
      }
    } finally {
      loadMoreExploreLockRef.current = false;
    }
  }, [exploreState]);

  // Library tab: sequential 25-ID batched hydration (newest-first) for Saved & Generated
  const reversedSavedIds = useMemo(() => [...effectiveSavedIds].reverse(), [effectiveSavedIds]);
  const savedIdsKey = useMemo(() => reversedSavedIds.join('|'), [reversedSavedIds]);
  const reversedSavedIdsRef = useRef<string[]>(reversedSavedIds);
  reversedSavedIdsRef.current = reversedSavedIds;

  const reversedGeneratedIds = useMemo(() => [...userGeneratedIds].reverse(), [userGeneratedIds]);
  const generatedIdsKey = useMemo(() => reversedGeneratedIds.join('|'), [reversedGeneratedIds]);
  const reversedGeneratedIdsRef = useRef<string[]>(reversedGeneratedIds);
  reversedGeneratedIdsRef.current = reversedGeneratedIds;

  useEffect(() => {
    if (routeView !== 'library' || !isSignedInUser) return;
    if (fetchedSavedKeyRef.current === savedIdsKey) return;
    fetchedSavedKeyRef.current = savedIdsKey;

    const ids = reversedSavedIdsRef.current;
    if (ids.length === 0) {
      savedLibReqSeqRef.current += 1;
      setSavedLib({
        key: savedIdsKey,
        items: [],
        offset: 0,
        hasMore: false,
        loading: false,
        loadingMore: false,
        totalIds: 0,
      });
      return;
    }

    const seq = ++savedLibReqSeqRef.current;
    setSavedLib({
      key: savedIdsKey,
      items: [],
      offset: 0,
      hasMore: false,
      loading: true,
      loadingMore: false,
      totalIds: ids.length,
    });

    void fetchReelsByIdsBatch({ ids, offset: 0, pageSize: PAGE_SIZE })
      .then((res) => {
        if (seq !== savedLibReqSeqRef.current) return;
        setSavedLib({
          key: savedIdsKey,
          items: res.items,
          offset: res.nextOffset,
          hasMore: res.hasMore,
          loading: false,
          loadingMore: false,
          totalIds: res.totalIds,
        });
      })
      .catch((err) => {
        if (seq !== savedLibReqSeqRef.current) return;
        setSavedLib((prev) => ({ ...prev, loading: false }));
        showToastRef.current(err instanceof Error ? err.message : 'Unable to load saved reels.');
      });
  }, [routeView, isSignedInUser, savedIdsKey]);

  const handleLoadMoreLibrarySaved = useCallback(async () => {
    if (
      loadMoreSavedLockRef.current ||
      savedLib.loading ||
      savedLib.loadingMore ||
      !savedLib.hasMore
    ) {
      return;
    }
    loadMoreSavedLockRef.current = true;
    const seq = ++savedLibReqSeqRef.current;
    const targetKey = savedLib.key;
    setSavedLib((prev) => ({ ...prev, loadingMore: true }));
    try {
      const res = await fetchReelsByIdsBatch({
        ids: reversedSavedIdsRef.current,
        offset: savedLib.offset,
        pageSize: PAGE_SIZE,
      });
      if (seq !== savedLibReqSeqRef.current) return;
      setSavedLib((prev) => {
        if (prev.key !== targetKey) return prev;
        return {
          ...prev,
          items: appendUniqueById(prev.items, res.items, (item) => item.paper.id),
          offset: res.nextOffset,
          hasMore: res.hasMore,
          loadingMore: false,
          totalIds: res.totalIds,
        };
      });
    } catch (err) {
      if (seq === savedLibReqSeqRef.current) {
        setSavedLib((prev) => ({ ...prev, loadingMore: false }));
        showToastRef.current(
          err instanceof Error ? err.message : 'Unable to load more saved reels.'
        );
      }
    } finally {
      loadMoreSavedLockRef.current = false;
    }
  }, [savedLib]);

  useEffect(() => {
    if (routeView !== 'library' || !isSignedInUser) return;
    if (fetchedGeneratedKeyRef.current === generatedIdsKey) return;
    fetchedGeneratedKeyRef.current = generatedIdsKey;

    const ids = reversedGeneratedIdsRef.current;
    if (ids.length === 0) {
      generatedLibReqSeqRef.current += 1;
      setGeneratedLib({
        key: generatedIdsKey,
        items: [],
        offset: 0,
        hasMore: false,
        loading: false,
        loadingMore: false,
        totalIds: 0,
      });
      return;
    }

    const seq = ++generatedLibReqSeqRef.current;
    setGeneratedLib({
      key: generatedIdsKey,
      items: [],
      offset: 0,
      hasMore: false,
      loading: true,
      loadingMore: false,
      totalIds: ids.length,
    });

    void fetchReelsByIdsBatch({ ids, offset: 0, pageSize: PAGE_SIZE })
      .then((res) => {
        if (seq !== generatedLibReqSeqRef.current) return;
        setGeneratedLib({
          key: generatedIdsKey,
          items: res.items,
          offset: res.nextOffset,
          hasMore: res.hasMore,
          loading: false,
          loadingMore: false,
          totalIds: res.totalIds,
        });
      })
      .catch((err) => {
        if (seq !== generatedLibReqSeqRef.current) return;
        setGeneratedLib((prev) => ({ ...prev, loading: false }));
        showToastRef.current(
          err instanceof Error ? err.message : 'Unable to load generated reels.'
        );
      });
  }, [routeView, isSignedInUser, generatedIdsKey]);

  const handleLoadMoreLibraryGenerated = useCallback(async () => {
    if (
      loadMoreGeneratedLockRef.current ||
      generatedLib.loading ||
      generatedLib.loadingMore ||
      !generatedLib.hasMore
    ) {
      return;
    }
    loadMoreGeneratedLockRef.current = true;
    const seq = ++generatedLibReqSeqRef.current;
    const targetKey = generatedLib.key;
    setGeneratedLib((prev) => ({ ...prev, loadingMore: true }));
    try {
      const res = await fetchReelsByIdsBatch({
        ids: reversedGeneratedIdsRef.current,
        offset: generatedLib.offset,
        pageSize: PAGE_SIZE,
      });
      if (seq !== generatedLibReqSeqRef.current) return;
      setGeneratedLib((prev) => {
        if (prev.key !== targetKey) return prev;
        return {
          ...prev,
          items: appendUniqueById(prev.items, res.items, (item) => item.paper.id),
          offset: res.nextOffset,
          hasMore: res.hasMore,
          loadingMore: false,
          totalIds: res.totalIds,
        };
      });
    } catch (err) {
      if (seq === generatedLibReqSeqRef.current) {
        setGeneratedLib((prev) => ({ ...prev, loadingMore: false }));
        showToastRef.current(
          err instanceof Error ? err.message : 'Unable to load more generated reels.'
        );
      }
    } finally {
      loadMoreGeneratedLockRef.current = false;
    }
  }, [generatedLib]);

  const activeFeedBucketKey = getFeedBucketKey(feedFilter);
  const activeFieldBucket =
    feedViewMode === 'all' && feedFilter !== 'All' ? feedBuckets[activeFeedBucketKey] : undefined;
  const activeFeedHasMore =
    feedViewMode === 'latest'
      ? todayBucket.hasMore
      : feedFilter !== 'All'
        ? Boolean(activeFieldBucket?.hasMore)
        : hasMoreReels;
  const activeFeedLoadingFilter = feedViewMode === 'latest' ? todayLoading : feedLoadingFilter;

  const deletedIdSet = useMemo(() => new Set(deletedIds), [deletedIds]);

  const activeFeedList = useMemo(() => {
    if (feedViewMode === 'latest') {
      return sortFeedItemsNewestFirst(
        todayBucket.items.filter((item) => !deletedIdSet.has(item.paper.id))
      );
    }
    if (feedFilter && feedFilter !== 'All') {
      return sortFeedItemsNewestFirst(
        (activeFieldBucket?.items ?? []).filter((item) => !deletedIdSet.has(item.paper.id))
      );
    }
    return sortFeedItemsNewestFirst(feedItems);
  }, [feedViewMode, todayBucket.items, feedFilter, activeFieldBucket, deletedIdSet, feedItems]);

  const visibleExploreItems = useMemo(
    () => exploreState.items.filter((item) => !deletedIdSet.has(item.paper.id)),
    [exploreState.items, deletedIdSet]
  );

  const visibleSavedLibItems = useMemo(
    () => savedLib.items.filter((item) => !deletedIdSet.has(item.paper.id)),
    [savedLib.items, deletedIdSet]
  );

  const visibleGeneratedLibItems = useMemo(
    () => generatedLib.items.filter((item) => !deletedIdSet.has(item.paper.id)),
    [generatedLib.items, deletedIdSet]
  );

  const appendCycleLog = useCallback((step: AgentLogEntry['step'], message: string) => {
    const timestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setCycleLogs((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, timestamp, step, message },
    ]);
  }, []);

  const refreshAdminQueue = useCallback(async () => {
    if (!userProfile?.isAdmin) return;
    setAdminLoading(true);
    try {
      const [items, flags] = await Promise.all([
        fetchAllPapersAndReelsForAdmin(50),
        fetchOpenReelFlagsForAdmin(50),
      ]);
      setAdminItems(items);
      setOpenFlags(flags);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to sync admin queues.');
    } finally {
      setAdminLoading(false);
    }
  }, [userProfile?.isAdmin, showToast]);

  const runAutonomousAgentCycle = useCallback(
    async (configOverride?: AgentConfig) => {
      if (cycleRunning || !userProfile?.isAdmin) return;
      const cfg = configOverride ?? agentConfig;
      const batchSize = Math.min(3, Math.max(1, Number(cfg.papersPerBatch) || 2));

      setCycleRunning(true);
      setCycleLogs([]);
      setFreshnessBannerHours(null);

      try {
        appendCycleLog('dedup', '1. Reading existing doiSlugs from Cloud Firestore...');
        const existingSlugs = await fetchExistingDoiSlugs(250);
        const mergedExisting = Array.from(
          new Set([...existingSlugs, ...adminItems.map((i) => i.paper.id)])
        );
        appendCycleLog(
          'dedup',
          `Found ${mergedExisting.length} indexed papers for deduplication.`
        );

        appendCycleLog(
          'scout',
          `2. Calling Scout & Curator across ${cfg.targetDomains.join(', ')}...`
        );
        const scoutRes = await fetch('/api/agents/scout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetDomains: cfg.targetDomains,
            customKeywords: cfg.customKeywords,
            existingDoiSlugs: mergedExisting,
            maxCandidates: 12,
          }),
        });
        const scoutData = (await scoutRes.json()) as {
          shortlistedPapers?: Array<{
            doi: string;
            doiSlug: string;
            title: string;
            abstract: string;
            authors: string[];
            year: number;
            publishedAt: string;
            venue: string;
            isPreprint: boolean;
            openAccessLicense: string;
            domain: string;
            field: string;
            topics: string[];
            citations: number;
            trendScore: number;
            sourceUrl: string;
            pdfUrl: string;
          }>;
          candidates?: Array<{
            doi: string;
            doiSlug: string;
            title: string;
            abstract: string;
            authors: string[];
            year: number;
            publishedAt: string;
            venue: string;
            isPreprint: boolean;
            openAccessLicense: string;
            domain: string;
            field: string;
            topics: string[];
            citations: number;
            trendScore: number;
            sourceUrl: string;
            pdfUrl: string;
          }>;
          stats?: { fetchedCount?: number; openAlexCount?: number; arxivCount?: number };
          error?: string;
        };

        if (!scoutRes.ok) {
          throw new Error(scoutData.error || 'Scout & Curator request failed.');
        }

        const pool =
          (scoutData.shortlistedPapers && scoutData.shortlistedPapers.length > 0
            ? scoutData.shortlistedPapers
            : scoutData.candidates) ?? [];
        const selected = pool.slice(0, batchSize);

        if (selected.length === 0) {
          appendCycleLog('done', 'No net-new papers found outside existing catalog.');
          return;
        }

        appendCycleLog(
          'scout',
          `Shortlisted ${selected.length} paper(s) from ${scoutData.stats?.fetchedCount ?? pool.length} candidates (arXiv: ${scoutData.stats?.arxivCount ?? 0}, OpenAlex: ${scoutData.stats?.openAlexCount ?? 0}).`
        );

        const idToken = await getCurrentUserIdToken();
        const activeUser = auth.currentUser;
        if (!idToken || !activeUser || activeUser.isAnonymous) {
          throw new Error('Sign in required to run autonomous generation.');
        }

        let publishedCount = 0;
        for (let idx = 0; idx < selected.length; idx++) {
          const paper = selected[idx];
          appendCycleLog(
            'generate',
            `3.${idx + 1}. Generating & fact-checking reel for "${paper.title}"...`
          );

          const genRes = await fetch('/api/agents/generate-reel', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ paper }),
          });
          const genData = (await genRes.json()) as {
            paper?: FeedItem['paper'];
            reel?: FeedItem['reel'];
            factCheckScore?: number;
            warnings?: string[];
            correctionsApplied?: number;
            error?: string;
          };

          if (!genRes.ok || !genData.reel) {
            appendCycleLog(
              'error',
              `Skipped "${paper.title}": ${formatFriendlyAiError(genData.error, 'Synthesis failed')}`
            );
          } else {
            const slug = toDoiSlug(paper.doi);
            const item: FeedItem = {
              paper: {
                ...paper,
                ...(genData.paper ?? {}),
                id: slug,
                status: cfg.autoPublish ? 'published' : 'draft',
              },
              reel: {
                ...genData.reel,
                id: slug,
                paperId: slug,
                title: paper.title,
                flaggedCount: 0,
                viewCount: 1,
                publishedAt: paper.publishedAt || new Date().toISOString().slice(0, 10),
              },
            };

            await publishPaperAndReelToFirestore(item, {
              uid: activeUser.uid,
              name: activeUser.displayName || activeUser.email || 'ScholarReel Agent',
              source: 'agent',
            });
            publishedCount += 1;

            if (genData.warnings && genData.warnings.length > 0) {
              setCriticWarningsById((prev) => ({
                ...prev,
                [slug]: genData.warnings ?? [],
              }));
            }

            appendCycleLog(
              'publish',
              `4.${idx + 1}. Saved "${paper.title}" to Firestore (${cfg.autoPublish ? 'published' : 'draft'} · Critic ${genData.factCheckScore ?? item.reel.factCheckScore}%).`
            );
          }

          if (idx < selected.length - 1) {
            appendCycleLog(
              'cooldown',
              'Cooling down 15s between papers to stay comfortably inside Gemini Free Tier RPM limits...'
            );
            for (let sec = 15; sec > 0; sec--) {
              setCooldownRemainingSec(sec);
              await new Promise((r) => window.setTimeout(r, 1000));
            }
            setCooldownRemainingSec(0);
          }
        }

        const updatedConfig: AgentConfig = {
          ...cfg,
          lastCrawlAt: new Date().toISOString(),
        };
        await saveAgentConfig(updatedConfig);
        setAgentConfig(updatedConfig);

        await Promise.all([refreshAdminQueue(), loadFeedFromFirestore(true)]);
        appendCycleLog(
          'done',
          `Autonomous cycle finished: ${publishedCount} reel(s) written and agent_config/global.lastCrawlAt updated.`
        );
        showToast(
          `Autonomous agent cycle complete (${publishedCount} ${cfg.autoPublish ? 'published' : 'draft'} reel${publishedCount === 1 ? '' : 's'}).`
        );
      } catch (err) {
        const message = formatFriendlyAiError(err, 'Autonomous cycle failed.');
        appendCycleLog('error', message);
        showToast(message);
      } finally {
        setCooldownRemainingSec(0);
        setCycleRunning(false);
      }
    },
    [
      adminItems,
      agentConfig,
      appendCycleLog,
      cycleRunning,
      loadFeedFromFirestore,
      refreshAdminQueue,
      showToast,
      userProfile?.isAdmin,
    ]
  );

  const runAutonomousAgentCycleRef = useRef(runAutonomousAgentCycle);
  runAutonomousAgentCycleRef.current = runAutonomousAgentCycle;
  const isAdminUser = Boolean(userProfile?.isAdmin);

  // Load agent_config/global + admin moderation queues ONCE per admin login (strictly primitive deps!)
  useEffect(() => {
    if (!authReady || !isAdminUser || !currentUserUid) {
      adminLoadedForUidRef.current = '';
      autoFreshnessCheckedRef.current = false;
      setFreshnessBannerHours(null);
      return;
    }
    if (adminLoadedForUidRef.current === currentUserUid) return;
    adminLoadedForUidRef.current = currentUserUid;

    let cancelled = false;
    (async () => {
      try {
        const [cfg, items, flags] = await Promise.all([
          loadAgentConfig(),
          fetchAllPapersAndReelsForAdmin(50),
          fetchOpenReelFlagsForAdmin(50),
        ]);
        if (cancelled) return;

        const effectiveCfg = cfg ?? DEFAULT_AGENT_CONFIG;
        setAgentConfig(effectiveCfg);
        setAdminItems(items);
        setOpenFlags(flags);

        if (!autoFreshnessCheckedRef.current) {
          autoFreshnessCheckedRef.current = true;
          const check = isAutoFreshnessDue(
            effectiveCfg.lastCrawlAt,
            effectiveCfg.autoRefreshHours
          );
          if (check.due) {
            if (autoRunOnStale) {
              void runAutonomousAgentCycleRef.current(effectiveCfg);
            } else {
              setFreshnessBannerHours(
                check.hoursSinceLastCrawl ?? effectiveCfg.autoRefreshHours
              );
            }
          }
        }
      } catch {
        // Non-fatal if offline or config not seeded yet
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, isAdminUser, currentUserUid, autoRunOnStale]);

  const safeIndex = Math.min(currentIndex, Math.max(0, activeFeedList.length - 1));

  const workspaceMatch = useMemo(() => {
    if (route.view !== 'reel') return null;
    return resolveReelRouteMatch(feedItems, route.paperId);
  }, [route, feedItems]);

  const workspaceItem = useMemo(() => {
    if (route.view !== 'reel') return null;
    return workspaceMatch?.item ?? null;
  }, [route.view, workspaceMatch]);

  // Smoothly canonicalize old doiSlug URLs to /reel/{doc.slug} on SPA navigation
  useEffect(() => {
    if (route.view !== 'reel' || !workspaceMatch?.redirectToSlug) return;
    if (typeof window === 'undefined') return;
    const nextPath = `/reel/${encodeURIComponent(workspaceMatch.redirectToSlug)}`;
    if (window.location.pathname !== nextPath) {
      window.history.replaceState({}, '', nextPath);
      setRoute({ view: 'reel', paperId: workspaceMatch.redirectToSlug });
    }
  }, [route.view, workspaceMatch]);

  const activeFieldItems = useMemo(() => {
    if (route.view !== 'field') return [];
    const normalizedSlug = route.fieldSlug.trim().toLowerCase().replace(/\/+$/, '');
    const resolvedName = resolveFieldFromSlug(route.fieldSlug);
    const matchTerms = resolvedName ? expandDomainOrFieldMatchTerms(resolvedName) : [];
    return feedItems.filter((entry) => {
      const explicitFieldSlug = (entry.reel.fieldSlug || '').trim().toLowerCase();
      if (explicitFieldSlug && explicitFieldSlug === normalizedSlug) {
        return true;
      }
      if (matchTerms.length === 0) return false;
      const hay = [
        entry.paper.field,
        entry.paper.domain,
        entry.reel.field,
        entry.reel.domain,
        entry.reel.seo?.factTable?.field,
        ...(entry.paper.topics ?? []),
      ]
        .filter(Boolean)
        .map((s) => String(s).toLowerCase());
      return matchTerms.some((term) => hay.includes(term));
    });
  }, [route, feedItems]);

  const activeFieldName = useMemo(() => {
    if (route.view !== 'field') return null;
    return (
      resolveFieldFromSlug(route.fieldSlug) ??
      (activeFieldItems.length > 0
        ? activeFieldItems[0].reel.seo?.factTable?.field ||
          activeFieldItems[0].reel.field ||
          activeFieldItems[0].paper.field ||
          route.fieldSlug
        : null)
    );
  }, [route, activeFieldItems]);

  const activeFeedItem =
    route.view === 'feed' ? (activeFeedList[safeIndex] ?? null) : null;

  // Keep URL bar synced with the currently active vertical reel in /feed using replaceState (never pushState)
  useEffect(() => {
    if (route.view !== 'feed' || feedLoading || !activeFeedItem) return;
    if (typeof window === 'undefined') return;
    const slug = getReelSeoSlug(activeFeedItem.paper, activeFeedItem.reel);
    const nextPath = `/reel/${encodeURIComponent(slug)}`;
    if (window.location.pathname !== nextPath) {
      window.history.replaceState(
        { ...(window.history.state && typeof window.history.state === 'object' ? window.history.state : {}), fromFeed: true },
        '',
        nextPath
      );
    }
  }, [route.view, feedLoading, activeFeedItem]);

  // Keep document title & meta description synced during SPA navigation
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let nextTitle = 'ScholarReel — Vertical Research Paper Discovery';
    let nextDesc =
      'Complex research papers turned into 3–5 minute animated reels with plain-English takeaways, study facts, and verified citations across 26 academic fields.';
    if (route.view === 'reel' && workspaceItem) {
      const c = extractReelSeoContent(workspaceItem);
      nextTitle = c.metaTitle;
      nextDesc = c.metaDescription;
    } else if (route.view === 'reel' && checkedReelSlug === route.paperId) {
      nextTitle = 'Research Reel Not Found — ScholarReel';
    } else if (route.view === 'feed' && activeFeedItem) {
      const c = extractReelSeoContent(activeFeedItem);
      nextTitle = c.metaTitle;
      nextDesc = c.metaDescription;
    } else if (route.view === 'field' && activeFieldName) {
      nextTitle = `${activeFieldName} Research Reels — ScholarReel`;
      nextDesc = `Browse ${activeFieldItems.length} animated research paper explainers in ${activeFieldName} with plain-English takeaways, study facts, and verified citations.`;
    }
    document.title = nextTitle;
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) descMeta.setAttribute('content', nextDesc);
  }, [route, workspaceItem, activeFeedItem, checkedReelSlug, activeFieldName, activeFieldItems.length]);

  const activeItem =
    route.view === 'reel'
      ? workspaceItem
      : route.view === 'feed'
        ? activeFeedItem
        : null;

  useEffect(() => {
    setElapsedSec(0);
  }, [activeItem?.paper.id]);

  const handleRecordReelViewed = useCallback(
    (reelId: string) => {
      const cleanId = (reelId || '').trim();
      if (!cleanId) return;

      if (currentUser && !currentUser.isAnonymous) {
        if (!recordedWatchedSetRef.current.has(cleanId)) {
          recordedWatchedSetRef.current.add(cleanId);
          setUserProfile((prev) =>
            prev
              ? {
                  ...prev,
                  watchedIds: prev.watchedIds.includes(cleanId)
                    ? prev.watchedIds
                    : [...prev.watchedIds, cleanId].slice(-1000),
                }
              : prev
          );
          void recordUserWatchedReel(currentUser.uid, cleanId);
        }
      } else {
        setLocalWatchedIds((prev) =>
          prev.includes(cleanId) ? prev : [...prev, cleanId].slice(-1000)
        );
      }
    },
    [currentUser, setUserProfile]
  );

  // Track active watched reel for Curiosity Radar
  useEffect(() => {
    if (!activeItem) return;
    handleRecordReelViewed(activeItem.reel.id || activeItem.paper.id);
  }, [activeItem, handleRecordReelViewed]);

  // Playback timing is now strictly driven by AnimatedReelPlayer's Audio-Master-Clock engine.

  useEffect(() => {
    if (!authReady || !userProfile?.isAdmin || !activeItem) return;
    const reelId = activeItem.reel.id;
    if (!firestoreIdSet.has(reelId)) return;
    if (viewedSetRef.current.has(reelId)) return;
    viewedSetRef.current.add(reelId);
    void incrementReelView(reelId);
  }, [authReady, userProfile?.isAdmin, activeItem, firestoreIdSet]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (showOnboarding) return;

      if (e.key === ' ' && activeItem) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (route.view === 'feed' && e.key === 'ArrowDown') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(activeFeedList.length - 1, i + 1));
      } else if (route.view === 'feed' && e.key === 'ArrowUp') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeItem, route.view, activeFeedList.length, showOnboarding]);

  const handleSignIn = async () => {
    await signInWithGoogle();
  };

  const handleSignInWithEmail = async (email: string, password: string) => {
    await signInWithEmail(email, password);
  };

  const handleSignUpWithEmail = async (name: string, email: string, password: string) => {
    await signUpWithEmail(name, email, password);
  };

  const handleSignOut = async () => {
    await signOut();
  };

  const persistLocalInterests = (next: string[]) => {
    setLocalInterests(next);
    try {
      window.localStorage.setItem(SAVED_INTERESTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleSaveExploreInterests = async (nextInterests: string[]) => {
    const cleaned = Array.from(
      new Set(nextInterests.map((x) => x.trim()).filter(Boolean))
    ).slice(0, 60);
    persistLocalInterests(cleaned);
    if (currentUser && !currentUser.isAnonymous) {
      setUserProfile((prev) =>
        prev
          ? { ...prev, interests: cleaned }
          : prev
      );
      try {
        await saveUserInterests(currentUser.uid, cleaned);
        showToast(
          cleaned.length > 0
            ? `Saved ${cleaned.length} research interest${cleaned.length === 1 ? '' : 's'} to your account.`
            : 'Cleared your saved research interests.'
        );
      } catch (err) {
        console.error('Failed to save interests to Firestore:', err);
        showToast('Saved locally. Sign-in sync will retry when online.');
      }
    } else {
      showToast(
        cleaned.length > 0
          ? `Saved ${cleaned.length} research interest${cleaned.length === 1 ? '' : 's'} for Explore.`
          : 'Cleared your saved research interests.'
      );
    }
    setCurrentIndex(0);
  };

  const handleSavePreferences = async (interests: string[], newDepth: ExplanationDepth) => {
    setDepth(newDepth);
    persistLocalInterests(interests);
    if (currentUser && !currentUser.isAnonymous) {
      await saveUserPreferences(currentUser.uid, { interests, defaultDepth: newDepth });
      setUserProfile((prev) =>
        prev ? { ...prev, interests, defaultDepth: newDepth } : prev
      );
      showToast('Research preferences saved to your profile.');
    } else {
      showToast('Preferences applied to your current session.');
    }
    setCurrentIndex(0);
  };

  const handleAddInterest = async (rawTopic: string) => {
    const cleaned = rawTopic.trim().slice(0, 40);
    if (!cleaned) return;
    if (effectiveInterests.some((i) => i.toLowerCase() === cleaned.toLowerCase())) {
      showToast(`"${cleaned}" is already in your interests.`);
      return;
    }
    const next = [...effectiveInterests, cleaned].slice(0, 60);
    await handleSaveExploreInterests(next);
  };

  const handleRemoveInterest = async (topic: string) => {
    const next = effectiveInterests.filter((i) => i !== topic);
    await handleSaveExploreInterests(next);
  };

  const handleGenerateTopicReel = async (
    topic: string,
    opts?: { openFullscreenOnSuccess?: boolean }
  ): Promise<boolean> => {
    if (generatingTopic) return false;

    const exactTopic = topic.trim();

    // Strict client-side gate: block unauthenticated or anonymous visitors before any API call
    const activeUser = auth.currentUser;
    if (!activeUser || activeUser.isAnonymous) {
      setGenerationError(null);
      if (exactTopic) setPendingGenerateKeyword(exactTopic);
      openSignInModal('generate');
      return false;
    }

    const cleanTopic = exactTopic || effectiveInterests[0] || 'AI & ML';
    setPendingGenerateKeyword(null);
    unlockSharedAudio();
    setGenerationError(null);
    setGeneratingTopic(cleanTopic);
    setGenerationStep('1/3 Finding open-access paper...');

    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) {
        if (exactTopic) setPendingGenerateKeyword(exactTopic);
        openSignInModal('generate');
        return false;
      }

      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };

      const findRes = await fetch('/api/papers/find-for-topic', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          topic: cleanTopic,
          existingDoiSlugs: feedItems.map((f) => f.paper.id),
        }),
      });
      if (findRes.status === 401) {
        openSignInModal('generate');
        throw new Error('Sign in required to generate reels.');
      }
      const findData = (await findRes.json().catch(() => ({}))) as {
        paper?: FeedItem['paper'] & { doiSlug?: string; abstract?: string };
        error?: string;
      };
      if (!findRes.ok || !findData.paper) {
        throw new Error(
          findData.error ?? `No open-access papers found on OpenAlex for "${cleanTopic}".`
        );
      }

      const candidate = findData.paper;
      const slug = resolveUniquePaperSlug({
        doi: candidate.doi,
        id: candidate.doiSlug || candidate.id || '',
        title: candidate.title,
      });

      // Check Firestore before generating so we never overwrite an existing reel
      const preExisting = await checkExistingReelInFirestore(slug);
      if (preExisting) {
        setFirestoreItems((prev) => [
          preExisting,
          ...prev.filter((p) => p.paper.id !== preExisting.paper.id),
        ]);
        setFeedViewMode('all');
        setFeedFilter('All');
        setCurrentIndex(0);
        setElapsedSec(0);
        setSeekRevision((r) => r + 1);
        setAutoOpenPaperId(preExisting.paper.id);
        if (opts?.openFullscreenOnSuccess) {
          setGlobalAutoOpenItem(preExisting);
        }
        showToast('This paper already has a reel—opening it now!');
        return true;
      }

      setGenerationStep('2/3 Building animated scenes...');

      const genRes = await fetch('/api/agents/generate-reel', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          paper: candidate,
          quickMode: true,
        }),
      });
      if (genRes.status === 401) {
        openSignInModal('generate');
        throw new Error('Sign in required to generate reels.');
      }
      const genData = (await genRes.json().catch(() => ({}))) as {
        paper?: FeedItem['paper'];
        reel?: FeedItem['reel'];
        factCheckScore?: number;
        error?: string;
      };
      if (!genRes.ok || !genData.reel) {
        throw new Error(genData.error ?? 'Unable to synthesize animated scenes for this paper.');
      }

      setGenerationStep('3/3 Saving reel permanently...');

      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const mergedTopics = Array.from(
        new Set([...(candidate.topics ?? []), cleanTopic])
      ).slice(0, 12);
      const creatorName =
        activeUser.displayName || activeUser.email || 'Community Scholar';

      const newItem: FeedItem = {
        paper: {
          ...candidate,
          ...(genData.paper ?? {}),
          id: slug,
          topics: mergedTopics,
          status: 'published',
          createdByUid: activeUser.uid,
          createdByName: creatorName,
          createdSource: 'user',
        },
        reel: {
          ...genData.reel,
          id: slug,
          paperId: slug,
          title: candidate.title,
          flaggedCount: 0,
          viewCount: 1,
          likeCount: 0,
          saveCount: 0,
          commentCount: 0,
          publishedAt: nowIso.slice(0, 10),
          publishedAtMs: nowMs,
          status: 'published',
          domain: candidate.domain,
          field: candidate.field,
          topics: mergedTopics,
          createdByUid: activeUser.uid,
          createdByName: creatorName,
          createdSource: 'user',
        },
      };

      // Permanently persist to Firestore FIRST — never silently drop to local-only state
      const saveResult = await publishNewPaperAndReelToFirestore(newItem, {
        uid: activeUser.uid,
        name: creatorName,
        source: 'user',
      });
      if (!saveResult.alreadyExisted) {
        invalidatePublicFeedCaches({
          reelIdOrSlug: saveResult.slug,
          fieldSlug: newItem.reel.fieldSlug || newItem.paper.field,
        });
        const bumped = incrementCachedPublishedCount({
          domain: newItem.reel.domain,
          field: newItem.reel.field,
          delta: 1,
        });
        if (bumped) {
          setPublishedCounts(bumped);
        } else {
          void refreshPublishedCounts(true);
        }
        setFeedBuckets({});
        setExploreState((prev) => ({ ...prev, key: '', loaded: false }));
      }

      if (saveResult.alreadyExisted && saveResult.existingItem) {
        const existingItem = saveResult.existingItem;
        setFirestoreItems((prev) => [
          existingItem,
          ...prev.filter((p) => p.paper.id !== existingItem.paper.id),
        ]);
        setFeedViewMode('all');
        setFeedFilter('All');
        setCurrentIndex(0);
        setElapsedSec(0);
        setSeekRevision((r) => r + 1);
        if (opts?.openFullscreenOnSuccess) {
          setGlobalAutoOpenItem(existingItem);
        } else {
          setAutoOpenPaperId(existingItem.paper.id);
        }
        showToast('This paper already has a reel—opening it now!');
        return true;
      }

      // Link newly generated reel to user's profile (generatedIds & savedIds) without touching role/isAdmin
      try {
        await linkGeneratedReelToUser(activeUser.uid, slug, {
          email: activeUser.email,
          displayName: creatorName,
        });
      } catch {
        // Non-fatal: global reel document is already permanently saved in Firestore
      }
      setUserProfile((prev) =>
        prev
          ? {
              ...prev,
              generatedIds: Array.from(new Set([...(prev.generatedIds ?? []), slug])),
              savedIds: Array.from(new Set([...prev.savedIds, slug])),
            }
          : prev
      );

      // Immediately place the saved Firestore reel at the top of Latest (today) and All
      setFirestoreItems((prev) => [newItem, ...prev.filter((p) => p.paper.id !== slug)]);
      setTodayBucket((prev) => ({
        ...prev,
        items: [newItem, ...prev.items.filter((p) => p.paper.id !== slug)],
      }));
      setFeedViewMode('latest');
      setFeedFilter('All');
      setCurrentIndex(0);
      setElapsedSec(0);
      setSeekRevision((r) => r + 1);
      if (opts?.openFullscreenOnSuccess) {
        setGlobalAutoOpenItem(newItem);
      } else {
        setAutoOpenPaperId(slug);
      }
      showToast(`Saved "${candidate.title}" permanently to ScholarReel!`);
      return true;
    } catch (err) {
      const friendly = formatFriendlyAiError(
        err,
        'Unable to generate and save reel to ScholarReel.'
      );
      setGenerationError(friendly);
      showToast(friendly);
      throw new Error(friendly);
    } finally {
      setGeneratingTopic(null);
      setGenerationStep(null);
    }
  };

  const findLoadedItemByAnyId = useCallback(
    (rawId: string): FeedItem | undefined => {
      const target = rawId.trim();
      if (!target) return undefined;
      const pools: FeedItem[][] = [
        feedItems,
        exploreState.items,
        savedLib.items,
        generatedLib.items,
        todayBucket.items,
        ...Object.values(feedBuckets).map((b) => b.items),
      ];
      for (const list of pools) {
        const hit = list.find(
          (entry) =>
            resolveReelDocId(entry) === target ||
            entry.reel.id === target ||
            entry.reel.docId === target ||
            entry.paper.id === target ||
            entry.reel.slug === target
        );
        if (hit) return hit;
      }
      return undefined;
    },
    [feedItems, exploreState.items, savedLib.items, generatedLib.items, todayBucket.items, feedBuckets]
  );

  const adjustLocalReelCounter = useCallback(
    (
      reelDocId: string,
      field: keyof ReelEngagementOverride,
      delta: 1 | -1
    ) => {
      const updater = (prev: FeedItem[]) =>
        prev.map((entry) => {
          if (
            resolveReelDocId(entry) !== reelDocId &&
            entry.reel.id !== reelDocId &&
            entry.paper.id !== reelDocId
          ) {
            return entry;
          }
          const nextVal = applyCounterDelta(entry.reel[field], delta);
          return { ...entry, reel: { ...entry.reel, [field]: nextVal } };
        });
      setFirestoreItems(updater);
      setExtraPagedItems(updater);
      setTodayBucket((prev) => ({ ...prev, items: updater(prev.items) }));
      setFeedBuckets((prev) => {
        const next: Record<string, FeedFilterBucket> = {};
        for (const [k, b] of Object.entries(prev)) {
          next[k] = { ...b, items: updater(b.items) };
        }
        return next;
      });
      setExploreState((prev) => ({ ...prev, items: updater(prev.items) }));
      setSavedLib((prev) => ({ ...prev, items: updater(prev.items) }));
      setGeneratedLib((prev) => ({ ...prev, items: updater(prev.items) }));
    },
    []
  );

  const setLocalReelCounter = useCallback(
    (
      reelDocId: string,
      field: keyof ReelEngagementOverride,
      value: number
    ) => {
      const safe = clampEngagementCount(value);
      const updater = (prev: FeedItem[]) =>
        prev.map((entry) => {
          if (
            resolveReelDocId(entry) !== reelDocId &&
            entry.reel.id !== reelDocId &&
            entry.paper.id !== reelDocId
          ) {
            return entry;
          }
          return { ...entry, reel: { ...entry.reel, [field]: safe } };
        });
      setFirestoreItems(updater);
      setExtraPagedItems(updater);
      setTodayBucket((prev) => ({ ...prev, items: updater(prev.items) }));
      setFeedBuckets((prev) => {
        const next: Record<string, FeedFilterBucket> = {};
        for (const [k, b] of Object.entries(prev)) {
          next[k] = { ...b, items: updater(b.items) };
        }
        return next;
      });
      setExploreState((prev) => ({ ...prev, items: updater(prev.items) }));
      setSavedLib((prev) => ({ ...prev, items: updater(prev.items) }));
      setGeneratedLib((prev) => ({ ...prev, items: updater(prev.items) }));
    },
    []
  );

  const setEngagementCount = useCallback(
    (reelDocId: string, field: keyof ReelEngagementOverride, value: number) => {
      const safe = clampEngagementCount(value);
      setEngagementOverrides((prev) => {
        const current = prev[reelDocId];
        if (current?.[field] === safe) return prev;
        return {
          ...prev,
          [reelDocId]: {
            ...current,
            [field]: safe,
          },
        };
      });
    },
    []
  );

  const adjustEngagementCount = useCallback(
    (reelDocId: string, field: keyof ReelEngagementOverride, delta: 1 | -1) => {
      const matched = findLoadedItemByAnyId(reelDocId);
      setEngagementOverrides((prev) => {
        const existing = prev[reelDocId]?.[field];
        const base =
          existing !== undefined
            ? existing
            : matched
              ? getDisplayEngagementCounts(matched.reel, undefined, reelDocId)[field]
              : 0;
        const nextVal = applyCounterDelta(base, delta);
        return {
          ...prev,
          [reelDocId]: {
            ...prev[reelDocId],
            [field]: nextVal,
          },
        };
      });
      adjustLocalReelCounter(reelDocId, field, delta);
    },
    [findLoadedItemByAnyId, adjustLocalReelCounter]
  );

  const resolveCanonicalReelId = useCallback(
    async (rawId: string): Promise<{ reelDocId: string; matchedItem?: FeedItem }> => {
      const clean = rawId.trim();
      const matched = findLoadedItemByAnyId(clean);
      if (matched) {
        const resolved = resolveReelDocId(matched);
        if (resolved && !isLikelyReelSeoSlug(resolved, matched.reel.slug)) {
          return { reelDocId: resolved, matchedItem: matched };
        }
        return { reelDocId: resolved || clean, matchedItem: matched };
      }
      if (isLikelyReelSeoSlug(clean)) {
        const fetched = await fetchFeedItemById(clean);
        if (fetched) {
          return { reelDocId: resolveReelDocId(fetched), matchedItem: fetched };
        }
      }
      return { reelDocId: clean };
    },
    [findLoadedItemByAnyId]
  );

  const handleToggleLike = async (rawId: string) => {
    const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);
    if (!isSignedIn || !currentUser) {
      openSignInModal('like');
      return;
    }

    const { reelDocId, matchedItem } = await resolveCanonicalReelId(rawId);
    if (!reelDocId) return;

    const lockKey = `like:${reelDocId}`;
    if (engagementInFlightRef.current.has(lockKey)) return;
    engagementInFlightRef.current.add(lockKey);

    const legacyPaperId = matchedItem?.paper.id;
    const wasLiked =
      effectiveLikedIds.includes(reelDocId) ||
      Boolean(legacyPaperId && effectiveLikedIds.includes(legacyPaperId));
    const delta: 1 | -1 = wasLiked ? -1 : 1;
    const nextLiked = wasLiked
      ? effectiveLikedIds.filter((x) => x !== reelDocId && x !== legacyPaperId)
      : [...effectiveLikedIds, reelDocId];

    const prevLiked = userProfile?.likedIds ?? [];
    const prevOverride = engagementOverrides[reelDocId]?.likeCount;
    const baseLikeCount =
      prevOverride !== undefined
        ? prevOverride
        : matchedItem
          ? getDisplayEngagementCounts(matchedItem.reel, undefined, reelDocId).likeCount
          : 0;
    const optimisticLikeCount = applyCounterDelta(baseLikeCount, delta);

    setUserProfile((prev) => (prev ? { ...prev, likedIds: nextLiked } : prev));
    setEngagementCount(reelDocId, 'likeCount', optimisticLikeCount);
    adjustLocalReelCounter(reelDocId, 'likeCount', delta);

    let counterWritten = false;
    try {
      await incrementReelLikeCount(reelDocId, delta);
      counterWritten = true;
      await toggleUserLikedReel(currentUser.uid, reelDocId, wasLiked);
    } catch (err) {
      if (counterWritten) {
        await incrementReelLikeCount(reelDocId, (delta === 1 ? -1 : 1) as 1 | -1).catch(() => {});
      }
      const info = extractFirebaseErrorInfo(err);
      console.error('Engagement update failed:', info.code, info.message);
      setUserProfile((prev) => (prev ? { ...prev, likedIds: prevLiked } : prev));
      setEngagementOverrides((prev) => {
        const current = { ...(prev[reelDocId] ?? {}) };
        if (prevOverride === undefined) {
          delete current.likeCount;
        } else {
          current.likeCount = prevOverride;
        }
        return { ...prev, [reelDocId]: current };
      });
      setLocalReelCounter(reelDocId, 'likeCount', baseLikeCount);
      showToast('Could not update like right now. Please try again.');
    } finally {
      engagementInFlightRef.current.delete(lockKey);
    }
  };

  const handleToggleSave = async (rawId: string) => {
    const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);
    if (!isSignedIn || !currentUser) {
      openSignInModal('save');
      return;
    }

    const { reelDocId, matchedItem } = await resolveCanonicalReelId(rawId);
    if (!reelDocId) return;

    const lockKey = `save:${reelDocId}`;
    if (engagementInFlightRef.current.has(lockKey)) return;
    engagementInFlightRef.current.add(lockKey);

    const legacyPaperId = matchedItem?.paper.id;
    const wasSaved =
      effectiveSavedIds.includes(reelDocId) ||
      Boolean(legacyPaperId && effectiveSavedIds.includes(legacyPaperId));
    const delta: 1 | -1 = wasSaved ? -1 : 1;
    const nextSaved = wasSaved
      ? effectiveSavedIds.filter((x) => x !== reelDocId && x !== legacyPaperId)
      : [...effectiveSavedIds, reelDocId];

    const prevSaved = userProfile?.savedIds ?? [];
    const prevOverride = engagementOverrides[reelDocId]?.saveCount;
    const baseSaveCount =
      prevOverride !== undefined
        ? prevOverride
        : matchedItem
          ? getDisplayEngagementCounts(matchedItem.reel, undefined, reelDocId).saveCount
          : 0;
    const optimisticSaveCount = applyCounterDelta(baseSaveCount, delta);

    setUserProfile((prev) => (prev ? { ...prev, savedIds: nextSaved } : prev));
    setEngagementCount(reelDocId, 'saveCount', optimisticSaveCount);
    adjustLocalReelCounter(reelDocId, 'saveCount', delta);

    let counterWritten = false;
    try {
      await incrementReelSaveCount(reelDocId, delta);
      counterWritten = true;
      await toggleUserSavedReel(currentUser.uid, reelDocId, wasSaved);
      showToast(!wasSaved ? 'Saved to your Library.' : 'Removed from Library.');
    } catch (err) {
      if (counterWritten) {
        await incrementReelSaveCount(reelDocId, (delta === 1 ? -1 : 1) as 1 | -1).catch(() => {});
      }
      const info = extractFirebaseErrorInfo(err);
      console.error('Engagement update failed:', info.code, info.message);
      setUserProfile((prev) => (prev ? { ...prev, savedIds: prevSaved } : prev));
      setEngagementOverrides((prev) => {
        const current = { ...(prev[reelDocId] ?? {}) };
        if (prevOverride === undefined) {
          delete current.saveCount;
        } else {
          current.saveCount = prevOverride;
        }
        return { ...prev, [reelDocId]: current };
      });
      setLocalReelCounter(reelDocId, 'saveCount', baseSaveCount);
      showToast('Could not update bookmark right now. Please try again.');
    } finally {
      engagementInFlightRef.current.delete(lockKey);
    }
  };

  const handleFlagReel = async (reelId: string, reason?: string) => {
    if (!userProfile || !firestoreIdSet.has(reelId)) {
      showToast('Fact-check feedback noted locally. Sign in with Google to submit to Firestore.');
      return;
    }
    try {
      await flagReelForFactCheck(reelId, reason);
      showToast('Report submitted to the editorial fact-check queue.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to submit fact-check report.');
    }
  };

  const handleClaimAdmin = async () => {
    if (!userProfile) return;
    await claimFirstAdmin(userProfile.uid);
    setUserProfile((prev) => (prev ? { ...prev, isAdmin: true } : prev));
    setAdminClaimStatus({ claimed: true, adminUid: userProfile.uid });
  };

  const handleSeekSecond = useCallback((sec: number) => {
    setElapsedSec(sec);
    setSeekRevision((r) => r + 1);
  }, []);

  const handleStepScene = (delta: -1 | 1) => {
    if (!activeItem) return;
    const tl = resolveTimelineAtSecond(activeItem.reel, elapsedSec);
    const nextIdx = Math.max(0, Math.min(activeItem.reel.scenes.length - 1, tl.sceneIndex + delta));
    handleSeekSecond(getSceneStartSecond(activeItem.reel.scenes, nextIdx));
  };

  const handleCycleSpeed = () => {
    setSpeed((cur) => {
      const idx = SPEED_CYCLE.indexOf(cur);
      return SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
    });
  };

  const openReelByIdOrSlug = useCallback(
    (idOrSlug: string) => {
      const matched = resolveReelRouteMatch(feedItems, idOrSlug)?.item;
      const slug = matched ? getReelSeoSlug(matched.paper, matched.reel) : idOrSlug;
      navigateTo({ view: 'reel', paperId: slug });
    },
    [feedItems, navigateTo]
  );

  const handleShareLink = useCallback((item: FeedItem) => {
    triggerNativeShareSync(buildReelSharePayload(item), setShareModalPayload);
  }, []);

  const handleShareSite = useCallback(() => {
    triggerNativeShareSync(buildSiteSharePayload(), setShareModalPayload);
  }, []);

  const handleShareBite = useCallback(
    (payload: BiteSharePayload | { url: string; title: string; text: string }) => {
      if ('biteSlug' in payload) {
        triggerKnowledgeBiteNativeShareSync(payload, setShareBitePayload);
        return;
      }
      const fallbackSlug =
        payload.url.split('/knowledge-box/')[1]?.split(/[?#]/)[0] || 'research-bite';
      const normalized: BiteSharePayload = {
        ...payload,
        kind: 'bite',
        biteSlug: fallbackSlug,
        downloadFilename: `${fallbackSlug}-knowledge-bite.png`,
        forceOpenModal: true,
      };
      setShareBitePayload(normalized);
    },
    []
  );

  const isFeedViewport = route.view === 'feed' && !feedLoading;
  const isKnowledgeBoxViewport = route.view === 'knowledge-box';

  return (
    <ReelPlayerProvider
      feedItems={feedItems}
      likedIds={effectiveLikedIds}
      savedIds={effectiveSavedIds}
      engagementOverrides={engagementOverrides}
      onSetEngagementCount={setEngagementCount}
      onAdjustEngagementCount={adjustEngagementCount}
      onToggleLike={(id) => void handleToggleLike(id)}
      onToggleSave={(id) => void handleToggleSave(id)}
      onReelViewed={handleRecordReelViewed}
      onRequireSignIn={openSignInModal}
      autoOpenItem={globalAutoOpenItem}
      onConsumeAutoOpenItem={() => setGlobalAutoOpenItem(null)}
      onOpenWorkspace={openReelByIdOrSlug}
      onShareLink={handleShareLink}
      onNotify={showToast}
      depth={depth}
      onChangeDepth={setDepth}
      speed={speed}
      isMuted={isMuted}
      onToggleMute={() => setIsMuted((m) => !m)}
      onCycleSpeed={handleCycleSpeed}
    >
      <div
        className={
          isFeedViewport
            ? 'h-[100dvh] overflow-hidden zine-dot-grid text-[#181C3A] flex flex-col'
            : isKnowledgeBoxViewport
              ? 'h-[100dvh] overflow-hidden md:h-auto md:min-h-screen md:overflow-visible zine-dot-grid text-[#181C3A] flex flex-col'
              : 'min-h-screen zine-dot-grid text-[#181C3A] flex flex-col'
        }
      >
      <TopNav
        activeView={route.view}
        onNavigate={navigateTo}
        onSignIn={handleSignIn}
        onSignOut={() => void handleSignOut()}
        savedCount={effectiveSavedIds.length}
        generatedCount={
          userProfile?.generatedIds?.length ??
          feedItems.filter(
            (e) =>
              Boolean(currentUser?.uid) &&
              (e.reel.createdByUid === currentUser?.uid ||
                e.paper.createdByUid === currentUser?.uid)
          ).length
        }
      />

      {userProfile?.isAdmin && freshnessBannerHours !== null && !cycleRunning && (
        <div
          role="region"
          aria-label="Smart auto-freshness alert"
          className="bg-[#EEF2FF] border-b border-[#4F46E5]/25 px-4 sm:px-6 py-2.5"
        >
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#181C3A]">
            <span>
              <strong>Smart Auto-Freshness:</strong> Last autonomous crawl ran {freshnessBannerHours}h ago (exceeds {agentConfig.autoRefreshHours}h interval).
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void runAutonomousAgentCycle()}
                className="px-3 py-1 rounded-lg bg-[#4F46E5] text-white font-semibold hover:bg-[#4338CA] whitespace-nowrap"
              >
                Fetch Fresh Batch
              </button>
              <button
                type="button"
                onClick={() => navigateTo({ view: 'admin' })}
                className="px-3 py-1 rounded-lg bg-white border border-[#181C3A]/15 font-semibold hover:border-[#4F46E5] whitespace-nowrap"
              >
                Open Admin Studio
              </button>
              <button
                type="button"
                onClick={() => setFreshnessBannerHours(null)}
                className="px-2 py-1 rounded-lg text-[#181C3A]/65 hover:text-[#181C3A]"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      <main
        className={
          isFeedViewport
            ? 'flex-1 min-h-0 w-full flex flex-col overflow-hidden'
            : isKnowledgeBoxViewport
              ? 'flex-1 min-h-0 w-full flex flex-col overflow-hidden md:overflow-visible'
              : 'flex-1 w-full'
        }
      >
        {route.view === 'home' ? (
          <HomeView
            onNavigate={navigateTo}
            totalReelsCount={firestoreItems.length + extraPagedItems.length}
            publishedTotalCount={publishedCounts?.total ?? null}
            onOpenLatestFeed={() => {
              handleSelectLatestTab();
              navigateTo({ view: 'feed' });
            }}
            onOpenAllFeed={() => {
              handleSelectAllTab();
              navigateTo({ view: 'feed' });
            }}
            onShareSite={handleShareSite}
            onShareBite={handleShareBite}
            onNotify={showToast}
          />
        ) : route.view === 'knowledge-box' ? (
          <KnowledgeBoxView
            feedItems={feedItems}
            initialBiteSlug={route.biteSlug}
            onNavigate={navigateTo}
            onExit={() => navigateTo(lastNonKbRouteRef.current)}
            onShareBite={handleShareBite}
            onNotify={showToast}
          />
        ) : route.view === 'how-it-works' ? (
          <HowItWorksView
            onNavigate={navigateTo}
            onOpenLatestFeed={() => {
              handleSelectLatestTab();
              navigateTo({ view: 'feed' });
            }}
            onOpenAllFeed={() => {
              handleSelectAllTab();
              navigateTo({ view: 'feed' });
            }}
          />
        ) : feedLoading && route.view === 'feed' ? (
          <FeedLoadingSkeleton />
        ) : route.view === 'admin' ? (
          <AdminStudioView
            userProfile={userProfile}
            onSignIn={handleSignIn}
            onBackToFeed={() => navigateTo({ view: 'feed' })}
            agentConfig={agentConfig}
            onSaveConfig={async (next) => {
              await saveAgentConfig(next);
              setAgentConfig(next);
            }}
            autoRunOnStale={autoRunOnStale}
            onToggleAutoRunOnStale={(enabled) => {
              setAutoRunOnStale(enabled);
              try {
                window.localStorage.setItem('scholarreel_autorun_stale', enabled ? '1' : '0');
              } catch {
                // Ignore
              }
            }}
            cycleRunning={cycleRunning}
            cooldownRemainingSec={cooldownRemainingSec}
            cycleLogs={cycleLogs}
            onRunCycleNow={() => runAutonomousAgentCycle()}
            adminItems={adminItems}
            adminLoading={adminLoading}
            onRefreshAdminQueue={refreshAdminQueue}
            onApproveDraft={async (paperId) => {
              await approveAndPublishDraftReel(paperId);
              await Promise.all([refreshAdminQueue(), loadFeedFromFirestore(true)]);
              showToast('Draft approved and published to the live feed.');
            }}
            onDeleteItem={async (paperId) => {
              await deletePaperAndReelFromFirestore(paperId);
              setDeletedIds((prev) => (prev.includes(paperId) ? prev : [...prev, paperId]));
              await Promise.all([refreshAdminQueue(), loadFeedFromFirestore(true)]);
              showToast('Removed paper and reel from Firestore.');
            }}
            openFlags={openFlags}
            onResolveFlag={async (reelId, flagId) => {
              await resolveReelFlag(reelId, flagId);
              setOpenFlags((prev) => prev.filter((f) => f.id !== flagId));
              showToast('Fact-check report marked as resolved.');
            }}
            criticWarningsById={criticWarningsById}
            onNotify={showToast}
          />
        ) : route.view === 'feed' ? (
          <FeedView
            feed={activeFeedList}
            allFeedItems={feedItems}
            feedFilter={feedFilter}
            onSelectFeedFilter={handleSelectFeedFilter}
            feedViewMode={feedViewMode}
            onSelectLatestTab={handleSelectLatestTab}
            onSelectAllTab={handleSelectAllTab}
            publishedCounts={publishedCounts}
            loadingFilter={activeFeedLoadingFilter}
            feedError={feedLoadError}
            onRetryFeed={() => {
              setFeedLoadError(null);
              if (feedViewMode === 'latest') {
                fetchedTodayKeyRef.current = todayDateKey;
                const seq = ++todayReqSeqRef.current;
                setTodayLoading(true);
                void fetchTodayReelsPage({ pageSize: PAGE_SIZE, skipCache: true })
                  .then((page) => {
                    if (seq !== todayReqSeqRef.current) return;
                    setFeedLoadError(page.error ?? null);
                    setTodayBucket({
                      items: page.items,
                      lastCursor: page.lastCursor,
                      hasMore: page.hasMore,
                      loaded: true,
                    });
                    setTodayLoading(false);
                  })
                  .catch((err) => {
                    if (seq !== todayReqSeqRef.current) return;
                    setFeedLoadError(
                      err instanceof Error ? err.message : "Unable to load today's reels."
                    );
                    setTodayLoading(false);
                  });
                return;
              }
              if (feedFilter && feedFilter !== 'All') {
                const key = getFeedBucketKey(feedFilter);
                setFeedBuckets((prev) => {
                  const next = { ...prev };
                  delete next[key];
                  return next;
                });
                const seq = ++feedReqSeqRef.current;
                setFeedLoadingFilter(true);
                const queryParams = isDomainFeedFilter(feedFilter)
                  ? { domainLabel: feedFilter, pageSize: PAGE_SIZE, skipCache: true }
                  : { fieldLabel: feedFilter, pageSize: PAGE_SIZE, skipCache: true };
                void fetchReelsByFieldPage(queryParams)
                  .then((page) => {
                    if (seq !== feedReqSeqRef.current) return;
                    setFeedLoadError(page.error ?? null);
                    if (!page.error) {
                      setFeedBuckets((prev) => ({
                        ...prev,
                        [key]: {
                          items: page.items,
                          lastCursor: page.lastCursor,
                          hasMore: page.hasMore,
                          loaded: true,
                        },
                      }));
                    }
                    setFeedLoadingFilter(false);
                  })
                  .catch((err) => {
                    if (seq !== feedReqSeqRef.current) return;
                    setFeedLoadError(
                      err instanceof Error ? err.message : 'Unable to load reels for this field.'
                    );
                    setFeedLoadingFilter(false);
                  });
                return;
              }
              initialFeedFetchedRef.current = false;
              void loadFeedFromFirestore(true);
            }}
            hasMoreReels={activeFeedHasMore}
            loadingMoreReels={loadingMoreReels}
            onLoadMoreReels={() => void handleLoadMoreReels()}
            activeIndex={safeIndex}
            onSelectIndex={(idx) => {
              setCurrentIndex(idx);
              setIsPlaying(false);
              setElapsedSec(0);
            }}
            elapsedSec={elapsedSec}
            seekRevision={seekRevision}
            isPlaying={isPlaying}
            speed={speed}
            isMuted={isMuted}
            depth={depth}
            onChangeDepth={setDepth}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onPause={() => setIsPlaying(false)}
            onResume={() => setIsPlaying(true)}
            onSeekSecond={handleSeekSecond}
            onElapsedChange={setElapsedSec}
            onPlaybackComplete={() => setIsPlaying(false)}
            onStepScene={handleStepScene}
            onCycleSpeed={handleCycleSpeed}
            onToggleMute={() => setIsMuted((m) => !m)}
            likedIds={effectiveLikedIds}
            savedIds={effectiveSavedIds}
            onToggleLike={(id) => void handleToggleLike(id)}
            onToggleSave={(id) => void handleToggleSave(id)}
            onReelViewed={handleRecordReelViewed}
            onFlagReel={(id, reason) => void handleFlagReel(id, reason)}
            onOpenWorkspace={openReelByIdOrSlug}
            onShareLink={handleShareLink}
            onNotify={showToast}
            interests={effectiveInterests}
            onAddInterest={handleAddInterest}
            onRemoveInterest={handleRemoveInterest}
            onGenerateTopicReel={handleGenerateTopicReel}
            generatingTopic={generatingTopic}
            generationStep={generationStep}
            generationError={generationError}
            autoOpenPaperId={autoOpenPaperId}
            onConsumeAutoOpen={() => setAutoOpenPaperId(null)}
            isSignedIn={Boolean(currentUser && !currentUser.isAnonymous)}
            onRequireSignIn={openSignInModal}
          />
        ) : route.view === 'field' ? (
          <FieldHubView
            fieldName={activeFieldName ?? 'Research Field'}
            fieldSlug={route.fieldSlug}
            items={activeFieldItems}
            savedIds={effectiveSavedIds}
            onOpenReel={openReelByIdOrSlug}
            onOpenField={(slug) => navigateTo({ view: 'field', fieldSlug: slug })}
            onNavigateHome={() => navigateTo({ view: 'home' })}
            onNavigateExplore={() => navigateTo({ view: 'explore' })}
            onToggleSave={(id) => void handleToggleSave(id)}
          />
        ) : route.view === 'reel' ? (
          workspaceItem ? (
            <ReelWorkspaceView
              item={workspaceItem}
              elapsedSec={elapsedSec}
              seekRevision={seekRevision}
              isPlaying={isPlaying}
              speed={speed}
              isMuted={isMuted}
              depth={depth}
              onChangeDepth={setDepth}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onPause={() => setIsPlaying(false)}
              onResume={() => setIsPlaying(true)}
              onSeekSecond={handleSeekSecond}
              onElapsedChange={setElapsedSec}
              onPlaybackComplete={() => setIsPlaying(false)}
              onStepScene={handleStepScene}
              onCycleSpeed={handleCycleSpeed}
              onToggleMute={() => setIsMuted((m) => !m)}
              isSaved={
                effectiveSavedIds.includes(resolveReelDocId(workspaceItem)) ||
                effectiveSavedIds.includes(workspaceItem.paper.id)
              }
              onToggleSave={() => void handleToggleSave(resolveReelDocId(workspaceItem))}
              onBackToFeed={() => navigateTo({ view: 'feed' })}
              onShareLink={() => handleShareLink(workspaceItem)}
              onOpenField={(slug) => navigateTo({ view: 'field', fieldSlug: slug })}
              onNotify={showToast}
            />
          ) : checkedReelSlug !== route.paperId ? (
            <WorkspaceLoadingSkeleton />
          ) : (
            <div className="max-w-lg mx-auto my-16 px-4">
              <div className="bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-4 shadow-sm">
                <h1 className="font-display text-2xl font-bold text-[#181C3A]">
                  Research Reel Not Found
                </h1>
                <p className="text-sm text-[#181C3A]/70 leading-relaxed">
                  We could not find a published reel at this link. Browse all 26 research fields or return to the homepage.
                </p>
                <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
                  <a
                    href="/"
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        navigateTo({ view: 'home' });
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#4F46E5]"
                  >
                    Back to Home
                  </a>
                  <a
                    href="/explore"
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        navigateTo({ view: 'explore' });
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold hover:bg-[#4338CA]"
                  >
                    Explore 26 Fields
                  </a>
                </div>
              </div>
            </div>
          )
        ) : route.view === 'radar' ? (
          <RadarView
            feedItems={feedItems}
            watchedIds={effectiveWatchedIds}
            likedIds={effectiveLikedIds}
            savedIds={effectiveSavedIds}
            generatedIds={userProfile?.generatedIds ?? []}
            onSignIn={handleSignIn}
            onBrowseFeed={() => navigateTo({ view: 'feed' })}
            onBrowseExplore={() => navigateTo({ view: 'explore' })}
          />
        ) : (
          <CatalogView
            mode={route.view === 'library' ? 'library' : 'explore'}
            feedItems={feedItems}
            savedInterests={effectiveInterests}
            onSaveInterests={handleSaveExploreInterests}
            savedIds={effectiveSavedIds}
            likedIds={effectiveLikedIds}
            generatedIds={userProfile?.generatedIds ?? []}
            hasMoreReels={hasMoreReels}
            loadingMoreReels={loadingMoreReels}
            onLoadMoreReels={() => void handleLoadMoreReels()}
            exploreItems={visibleExploreItems}
            exploreLoading={exploreState.loading}
            exploreHasMore={exploreState.hasMore}
            exploreLoadingMore={exploreState.loadingMore}
            onLoadMoreExplore={() => void handleLoadMoreExplore()}
            librarySavedItems={visibleSavedLibItems}
            librarySavedTotalCount={effectiveSavedIds.length}
            librarySavedHasMore={savedLib.hasMore}
            librarySavedLoading={savedLib.loading}
            librarySavedLoadingMore={savedLib.loadingMore}
            onLoadMoreLibrarySaved={() => void handleLoadMoreLibrarySaved()}
            libraryGeneratedItems={visibleGeneratedLibItems}
            libraryGeneratedTotalCount={userGeneratedIds.length}
            libraryGeneratedHasMore={generatedLib.hasMore}
            libraryGeneratedLoading={generatedLib.loading}
            libraryGeneratedLoadingMore={generatedLib.loadingMore}
            onLoadMoreLibraryGenerated={() => void handleLoadMoreLibraryGenerated()}
            onToggleSave={(id) => void handleToggleSave(id)}
            onToggleLike={(id) => void handleToggleLike(id)}
            onShareLink={handleShareLink}
            onNotify={showToast}
            onOpenReel={openReelByIdOrSlug}
            onExploreAll={() => navigateTo({ view: 'explore' })}
            onGenerateTopicReel={handleGenerateTopicReel}
            generatingTopic={generatingTopic}
            generationStep={generationStep}
            generationError={generationError}
            onSignIn={handleSignIn}
          />
        )}
      </main>

      <OnboardingModal
        open={showOnboarding}
        isFirstTime={isFirstTimeOnboarding}
        userProfile={userProfile}
        initialInterests={effectiveInterests}
        initialDepth={depth}
        onClose={() => setShowOnboarding(false)}
        onSave={handleSavePreferences}
        onSignIn={handleSignIn}
      />

      <SignInRequiredModal
        open={showSignInModal}
        onClose={closeSignInModal}
        onSignInWithGoogle={handleSignIn}
        onSignInWithEmail={handleSignInWithEmail}
        onSignUpWithEmail={handleSignUpWithEmail}
        authLoading={authActionBusy}
        reason={signInModalReason}
        pendingTopic={pendingGenerateKeyword}
      />

      <ShareReelModal
        payload={shareModalPayload}
        onClose={() => setShareModalPayload(null)}
        onNotify={showToast}
      />

      <ShareBiteModal
        payload={shareBitePayload}
        onClose={() => setShareBitePayload(null)}
        onNotify={showToast}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 left-4 sm:left-auto sm:right-4 z-[80] max-w-sm px-4 py-2.5 rounded-2xl bg-[#181C3A] text-white text-xs font-medium shadow-xl"
        >
          {toastMessage}
        </div>
      )}
    </div>
    </ReelPlayerProvider>
  );
}

export default function App() {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider onNotify={showToast}>
        <ScholarReelApp toastMessage={toastMessage} showToast={showToast} />
      </AuthProvider>
    </ErrorBoundary>
  );
}
