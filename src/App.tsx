import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { DEMO_FEED_ITEMS } from './data/demoReels';
import {
  approveAndPublishDraftReel,
  auth,
  checkAdminClaimStatus,
  claimFirstAdmin,
  DEFAULT_AGENT_CONFIG,
  deletePaperAndReelFromFirestore,
  fetchAllPapersAndReelsForAdmin,
  fetchExistingDoiSlugs,
  fetchFeedItemById,
  fetchOpenReelFlagsForAdmin,
  fetchPublishedFeed,
  flagReelForFactCheck,
  getOrCreateUserProfile,
  incrementReelView,
  loadAgentConfig,
  publishPaperAndReelToFirestore,
  resolveReelFlag,
  saveAgentConfig,
  saveUserPreferences,
  seedDemoReelsToFirestore,
  signInWithGooglePopup,
  signOutUser,
  updateUserReelLists,
} from './lib/firebase';
import {
  buildRoutePath,
  canGenerateTopicNow,
  filterAndRankFeed,
  getSceneStartSecond,
  parseAppRoute,
  resolveTimelineAtSecond,
  toDoiSlug,
} from './lib/reelLogic';
import { isAutoFreshnessDue } from './lib/agentPipeline';
import { formatFriendlyAiError } from './lib/aiErrors';
import {
  RESEARCH_FIELDS,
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
import { SettingsDrawer } from './components/SettingsDrawer';
import { AdminStudioView, type AgentLogEntry } from './components/AdminStudioView';

const SPEED_CYCLE: PlaybackSpeed[] = [1, 1.25, 1.5];

function ScholarReelApp() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseAppRoute(typeof window !== 'undefined' ? window.location.pathname : '/feed')
  );

  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [adminClaimStatus, setAdminClaimStatus] = useState<{
    claimed: boolean;
    adminUid: string | null;
  }>({ claimed: false, adminUid: null });

  const [feedItems, setFeedItems] = useState<FeedItem[]>(DEMO_FEED_ITEMS);
  const [usingLocalStarter, setUsingLocalStarter] = useState(true);
  const [feedLoading, setFeedLoading] = useState(true);

  const [localInterests, setLocalInterests] = useState<string[]>([
    'AI & ML',
    'Clean Energy & Batteries',
  ]);
  const [depth, setDepth] = useState<ExplanationDepth>('practitioner');
  const [localSavedIds, setLocalSavedIds] = useState<string[]>([]);
  const [localLikedIds, setLocalLikedIds] = useState<string[]>([]);
  const [localWatchedIds, setLocalWatchedIds] = useState<string[]>([]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [isMuted, setIsMuted] = useState(false);

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [isFirstTimeOnboarding, setIsFirstTimeOnboarding] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Personalized topic generation (1 per user per hour)
  const [generatingTopic, setGeneratingTopic] = useState<string | null>(null);
  const [lastTopicGenAtMs, setLastTopicGenAtMs] = useState<number | null>(null);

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

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const navigateTo = useCallback((nextRoute: AppRoute) => {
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
    const onPopState = () => {
      setRoute(parseAppRoute(window.location.pathname));
      setIsPlaying(false);
      setElapsedSec(0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadFeedFromFirestore = useCallback(async () => {
    setFeedLoading(true);
    try {
      const items = await fetchPublishedFeed(30);
      if (items.length > 0) {
        setFeedItems(items);
        setUsingLocalStarter(false);
      } else {
        setFeedItems(DEMO_FEED_ITEMS);
        setUsingLocalStarter(true);
      }
    } catch {
      setFeedItems(DEMO_FEED_ITEMS);
      setUsingLocalStarter(true);
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeedFromFirestore();
  }, [loadFeedFromFirestore]);

  // If deep-linked to /reel/:paperId and not yet in feedItems, check Firestore directly
  useEffect(() => {
    if (route.view !== 'reel') return;
    const exists = feedItems.some((entry) => entry.paper.id === route.paperId);
    if (exists) return;
    void fetchFeedItemById(route.paperId).then((found) => {
      if (found) {
        setFeedItems((prev) =>
          prev.some((e) => e.paper.id === found.paper.id) ? prev : [found, ...prev]
        );
      }
    });
  }, [route, feedItems]);

  useEffect(() => {
    const autostart = new URLSearchParams(window.location.search).get('autostart') === '1';

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setUserProfile(null);
        setAdminClaimStatus({ claimed: false, adminUid: null });
        setAuthReady(true);
        return;
      }

      try {
        const [{ profile, isNewUser }, claim] = await Promise.all([
          getOrCreateUserProfile(firebaseUser),
          checkAdminClaimStatus(),
        ]);
        setUserProfile(profile);
        setDepth(profile.defaultDepth);
        setAdminClaimStatus(claim);
        if (isNewUser && !autostart) {
          setIsFirstTimeOnboarding(true);
          setShowOnboarding(true);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to load profile.');
      } finally {
        setAuthReady(true);
      }
    });

    return unsub;
  }, [showToast]);

  const effectiveInterests = userProfile ? userProfile.interests : localInterests;
  const effectiveSavedIds = userProfile ? userProfile.savedIds : localSavedIds;
  const effectiveLikedIds = userProfile ? userProfile.likedIds : localLikedIds;
  const effectiveWatchedIds = userProfile ? userProfile.watchedIds : localWatchedIds;

  const rankedForYouFeed = useMemo(
    () =>
      filterAndRankFeed(feedItems, {
        tab: 'for_you',
        domainFilter: 'All',
        searchQuery: '',
        preprintFilter: 'all',
        interests: effectiveInterests,
        savedIds: effectiveSavedIds,
        watchedIds: effectiveWatchedIds,
      }),
    [feedItems, effectiveInterests, effectiveSavedIds, effectiveWatchedIds]
  );

  // Sync per-user 1/hr topic generation cooldown from localStorage
  useEffect(() => {
    const key = `scholarreel_topic_gen_${userProfile?.uid ?? 'guest'}`;
    try {
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? Number(raw) : NaN;
      setLastTopicGenAtMs(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
    } catch {
      setLastTopicGenAtMs(null);
    }
  }, [userProfile?.uid]);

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
        fetchAllPapersAndReelsForAdmin(80),
        fetchOpenReelFlagsForAdmin(100),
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

        let publishedCount = 0;
        for (let idx = 0; idx < selected.length; idx++) {
          const paper = selected[idx];
          appendCycleLog(
            'generate',
            `3.${idx + 1}. Generating & fact-checking reel for "${paper.title}"...`
          );

          const genRes = await fetch('/api/agents/generate-reel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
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

            await publishPaperAndReelToFirestore(item);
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

        await Promise.all([refreshAdminQueue(), loadFeedFromFirestore()]);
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

  // Load agent_config/global + admin moderation queues & run Smart Auto-Freshness check when admin opens site
  useEffect(() => {
    if (!authReady || !userProfile?.isAdmin) {
      autoFreshnessCheckedRef.current = false;
      setFreshnessBannerHours(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const [cfg, items, flags] = await Promise.all([
          loadAgentConfig(),
          fetchAllPapersAndReelsForAdmin(80),
          fetchOpenReelFlagsForAdmin(100),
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
              void runAutonomousAgentCycle(effectiveCfg);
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
  }, [authReady, userProfile?.isAdmin, autoRunOnStale, runAutonomousAgentCycle]);

  const safeIndex = Math.min(currentIndex, Math.max(0, rankedForYouFeed.length - 1));

  const workspaceItem = useMemo(() => {
    if (route.view !== 'reel') return null;
    return (
      feedItems.find((entry) => entry.paper.id === route.paperId) ??
      rankedForYouFeed[0] ??
      null
    );
  }, [route, feedItems, rankedForYouFeed]);

  const activeItem =
    route.view === 'reel'
      ? workspaceItem
      : route.view === 'feed'
        ? (rankedForYouFeed[safeIndex] ?? null)
        : null;

  useEffect(() => {
    setElapsedSec(0);
  }, [activeItem?.paper.id]);

  // Track watched papers for Curiosity Radar
  useEffect(() => {
    if (!activeItem) return;
    const paperId = activeItem.paper.id;
    if (!effectiveWatchedIds.includes(paperId)) {
      const next = [...effectiveWatchedIds, paperId].slice(-1000);
      if (userProfile) {
        setUserProfile((prev) => (prev ? { ...prev, watchedIds: next } : prev));
        void updateUserReelLists(userProfile.uid, { watchedIds: next }).catch(() => {});
      } else {
        setLocalWatchedIds(next);
      }
    }
  }, [activeItem, effectiveWatchedIds, userProfile]);

  // Speed-aware playback timer
  useEffect(() => {
    if (!isPlaying || !activeItem) return;
    const total = activeItem.reel.scenes.reduce((sum, s) => sum + s.durationSec, 0);
    const intervalMs = Math.max(250, Math.round(1000 / speed));
    const id = window.setInterval(() => {
      setElapsedSec((prev) => {
        if (prev + 1 >= total) {
          setIsPlaying(false);
          return total;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlaying, activeItem, speed]);

  useEffect(() => {
    if (!authReady || !userProfile?.isAdmin || !activeItem || usingLocalStarter) return;
    const reelId = activeItem.reel.id;
    if (viewedSetRef.current.has(reelId)) return;
    viewedSetRef.current.add(reelId);
    void incrementReelView(reelId);
  }, [authReady, userProfile?.isAdmin, activeItem, usingLocalStarter]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (showOnboarding || showSettings) return;

      if (e.key === ' ' && activeItem) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (route.view === 'feed' && e.key === 'ArrowDown') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(rankedForYouFeed.length - 1, i + 1));
      } else if (route.view === 'feed' && e.key === 'ArrowUp') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeItem, route.view, rankedForYouFeed.length, showOnboarding, showSettings]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google sign-in cancelled.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setUserProfile(null);
    showToast('Signed out.');
  };

  const handleSavePreferences = async (interests: string[], newDepth: ExplanationDepth) => {
    setDepth(newDepth);
    if (userProfile) {
      await saveUserPreferences(userProfile.uid, { interests, defaultDepth: newDepth });
      setUserProfile((prev) =>
        prev ? { ...prev, interests, defaultDepth: newDepth } : prev
      );
      showToast('Research preferences saved to your profile.');
    } else {
      setLocalInterests(interests);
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
    const next = [...effectiveInterests, cleaned].slice(0, 30);
    if (userProfile) {
      setUserProfile((prev) => (prev ? { ...prev, interests: next } : prev));
      await saveUserPreferences(userProfile.uid, { interests: next, defaultDepth: depth });
    } else {
      setLocalInterests(next);
    }
    setCurrentIndex(0);
    showToast(`Added "${cleaned}" and re-ranked your feed.`);
  };

  const handleRemoveInterest = async (topic: string) => {
    if (effectiveInterests.length <= 1) return;
    const next = effectiveInterests.filter((i) => i !== topic);
    if (userProfile) {
      setUserProfile((prev) => (prev ? { ...prev, interests: next } : prev));
      await saveUserPreferences(userProfile.uid, { interests: next, defaultDepth: depth });
    } else {
      setLocalInterests(next);
    }
    setCurrentIndex(0);
  };

  const handleGenerateTopicReel = async (topic: string) => {
    const cleanTopic = topic.trim() || effectiveInterests[0] || 'AI & ML';
    const rate = canGenerateTopicNow(lastTopicGenAtMs);
    if (!rate.allowed) {
      throw new Error(`Rate limit: 1 custom reel per hour. Ready in ${rate.remainingMinutes} min.`);
    }

    setGeneratingTopic(cleanTopic);
    try {
      const matchedDomain =
        RESEARCH_FIELDS.find(
          (f) =>
            f.toLowerCase().includes(cleanTopic.toLowerCase()) ||
            cleanTopic.toLowerCase().includes(f.toLowerCase())
        ) ??
        effectiveInterests.find((i) =>
          RESEARCH_FIELDS.includes(i as (typeof RESEARCH_FIELDS)[number])
        ) ??
        'AI & ML';

      const scoutRes = await fetch('/api/agents/scout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetDomains: [matchedDomain],
          customKeywords: [cleanTopic],
          existingDoiSlugs: feedItems.map((f) => f.paper.id),
          maxCandidates: 8,
        }),
      });
      const scoutData = (await scoutRes.json()) as {
        shortlistedPapers?: FeedItem['paper'][];
        candidates?: FeedItem['paper'][];
        error?: string;
      };
      if (!scoutRes.ok) {
        throw new Error(scoutData.error ?? 'Unable to scout papers on this topic.');
      }

      const candidate =
        scoutData.shortlistedPapers?.[0] ?? scoutData.candidates?.[0] ?? null;
      if (!candidate) {
        throw new Error(`No fresh open-access papers found for "${cleanTopic}".`);
      }

      const genRes = await fetch('/api/agents/generate-reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paper: candidate }),
      });
      const genData = (await genRes.json()) as {
        paper?: FeedItem['paper'];
        reel?: FeedItem['reel'];
        factCheckScore?: number;
        error?: string;
      };
      if (!genRes.ok || !genData.reel) {
        throw new Error(genData.error ?? 'Unable to synthesize reel for this topic.');
      }

      const slug = toDoiSlug(candidate.doi);
      const newItem: FeedItem = {
        paper: {
          ...candidate,
          ...(genData.paper ?? {}),
          id: slug,
          topics: Array.from(new Set([...(candidate.topics ?? []), cleanTopic])).slice(0, 12),
          status: 'published',
        },
        reel: {
          ...genData.reel,
          id: slug,
          paperId: slug,
          title: candidate.title,
          flaggedCount: 0,
          viewCount: 1,
          publishedAt: candidate.publishedAt || new Date().toISOString().slice(0, 10),
        },
      };

      if (userProfile?.isAdmin) {
        await publishPaperAndReelToFirestore(newItem);
      }

      const now = Date.now();
      const key = `scholarreel_topic_gen_${userProfile?.uid ?? 'guest'}`;
      try {
        window.localStorage.setItem(key, String(now));
      } catch {
        // Ignore storage errors
      }
      setLastTopicGenAtMs(now);

      setFeedItems((prev) => [newItem, ...prev.filter((p) => p.paper.id !== slug)]);
      setCurrentIndex(0);
      showToast(
        `Generated "${candidate.title}" for "${cleanTopic}" (Critic ${genData.factCheckScore ?? newItem.reel.factCheckScore}%).`
      );
    } finally {
      setGeneratingTopic(null);
    }
  };

  const handleToggleLike = async (paperId: string) => {
    const next = effectiveLikedIds.includes(paperId)
      ? effectiveLikedIds.filter((x) => x !== paperId)
      : [...effectiveLikedIds, paperId];

    if (userProfile) {
      setUserProfile((prev) => (prev ? { ...prev, likedIds: next } : prev));
      await updateUserReelLists(userProfile.uid, { likedIds: next });
    } else {
      setLocalLikedIds(next);
    }
  };

  const handleToggleSave = async (paperId: string) => {
    const next = effectiveSavedIds.includes(paperId)
      ? effectiveSavedIds.filter((x) => x !== paperId)
      : [...effectiveSavedIds, paperId];

    if (userProfile) {
      setUserProfile((prev) => (prev ? { ...prev, savedIds: next } : prev));
      await updateUserReelLists(userProfile.uid, { savedIds: next });
      showToast(next.includes(paperId) ? 'Saved to your Library.' : 'Removed from Library.');
    } else {
      setLocalSavedIds(next);
      showToast(next.includes(paperId) ? 'Saved to Library for this session.' : 'Removed from Library.');
    }
  };

  const handleFlagReel = async (reelId: string, reason?: string) => {
    if (!userProfile || usingLocalStarter) {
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

  const handleStepScene = (delta: -1 | 1) => {
    if (!activeItem) return;
    const tl = resolveTimelineAtSecond(activeItem.reel, elapsedSec);
    const nextIdx = Math.max(0, Math.min(activeItem.reel.scenes.length - 1, tl.sceneIndex + delta));
    setElapsedSec(getSceneStartSecond(activeItem.reel.scenes, nextIdx));
  };

  const handleCycleSpeed = () => {
    setSpeed((cur) => {
      const idx = SPEED_CYCLE.indexOf(cur);
      return SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
    });
  };

  const handleShareLink = async (item: FeedItem) => {
    const shareUrl = `${window.location.origin}/reel/${encodeURIComponent(item.paper.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Clipboard fallback
    }
    showToast('Shareable reel link copied.');
  };

  return (
    <div className="min-h-screen zine-dot-grid text-[#181C3A] flex flex-col">
      <TopNav
        activeView={route.view}
        onNavigate={navigateTo}
        onOpenOnboarding={() => {
          setIsFirstTimeOnboarding(false);
          setShowOnboarding(true);
        }}
        onOpenSettings={() => setShowSettings(true)}
        onSignIn={handleSignIn}
        userProfile={userProfile}
        authLoading={authLoading}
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

      <main className="flex-1 w-full">
        {feedLoading ? (
          route.view === 'reel' ? <WorkspaceLoadingSkeleton /> : <FeedLoadingSkeleton />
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
              await Promise.all([refreshAdminQueue(), loadFeedFromFirestore()]);
              showToast('Draft approved and published to the live feed.');
            }}
            onDeleteItem={async (paperId) => {
              await deletePaperAndReelFromFirestore(paperId);
              await Promise.all([refreshAdminQueue(), loadFeedFromFirestore()]);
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
            feed={rankedForYouFeed}
            activeIndex={safeIndex}
            onSelectIndex={(idx) => {
              setCurrentIndex(idx);
              setIsPlaying(false);
              setElapsedSec(0);
            }}
            elapsedSec={elapsedSec}
            isPlaying={isPlaying}
            speed={speed}
            isMuted={isMuted}
            depth={depth}
            onChangeDepth={setDepth}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onPause={() => setIsPlaying(false)}
            onResume={() => setIsPlaying(true)}
            onSeekSecond={(sec) => setElapsedSec(sec)}
            onStepScene={handleStepScene}
            onCycleSpeed={handleCycleSpeed}
            onToggleMute={() => setIsMuted((m) => !m)}
            likedIds={effectiveLikedIds}
            savedIds={effectiveSavedIds}
            onToggleLike={(id) => void handleToggleLike(id)}
            onToggleSave={(id) => void handleToggleSave(id)}
            onFlagReel={(id, reason) => void handleFlagReel(id, reason)}
            onOpenWorkspace={(paperId) => navigateTo({ view: 'reel', paperId })}
            onShareLink={(item) => void handleShareLink(item)}
            onNotify={showToast}
            interests={effectiveInterests}
            onAddInterest={handleAddInterest}
            onRemoveInterest={handleRemoveInterest}
            onGenerateTopicReel={handleGenerateTopicReel}
            lastTopicGenAtMs={lastTopicGenAtMs}
            generatingTopic={generatingTopic}
          />
        ) : route.view === 'reel' && workspaceItem ? (
          <ReelWorkspaceView
            item={workspaceItem}
            elapsedSec={elapsedSec}
            isPlaying={isPlaying}
            speed={speed}
            isMuted={isMuted}
            depth={depth}
            onChangeDepth={setDepth}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onPause={() => setIsPlaying(false)}
            onResume={() => setIsPlaying(true)}
            onSeekSecond={(sec) => setElapsedSec(sec)}
            onStepScene={handleStepScene}
            onCycleSpeed={handleCycleSpeed}
            onToggleMute={() => setIsMuted((m) => !m)}
            isSaved={effectiveSavedIds.includes(workspaceItem.paper.id)}
            onToggleSave={() => void handleToggleSave(workspaceItem.paper.id)}
            onBackToFeed={() => navigateTo({ view: 'feed' })}
            onShareLink={() => void handleShareLink(workspaceItem)}
            onNotify={showToast}
          />
        ) : (
          <CatalogView
            mode={route.view === 'library' ? 'library' : 'explore'}
            feedItems={feedItems}
            interests={effectiveInterests}
            savedIds={effectiveSavedIds}
            onToggleSave={(id) => void handleToggleSave(id)}
            onOpenReel={(paperId) => navigateTo({ view: 'reel', paperId })}
            onExploreAll={() => navigateTo({ view: 'explore' })}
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

      <SettingsDrawer
        open={showSettings}
        onClose={() => setShowSettings(false)}
        userProfile={userProfile}
        adminClaimStatus={adminClaimStatus}
        feedItems={feedItems}
        watchedIds={effectiveWatchedIds}
        likedIds={effectiveLikedIds}
        savedIds={effectiveSavedIds}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onClaimAdmin={handleClaimAdmin}
        onSeedDemoReels={seedDemoReelsToFirestore}
        onRefreshFeed={loadFeedFromFirestore}
        onInjectLocalDemoReels={() => {
          setFeedItems(DEMO_FEED_ITEMS);
          setUsingLocalStarter(true);
        }}
        onOpenOnboarding={() => {
          setIsFirstTimeOnboarding(false);
          setShowOnboarding(true);
        }}
        onOpenAdminStudio={() => {
          setShowSettings(false);
          navigateTo({ view: 'admin' });
        }}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 left-4 sm:left-auto sm:right-4 z-50 max-w-sm px-4 py-2.5 rounded-2xl bg-[#181C3A] text-white text-xs font-medium shadow-xl"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ScholarReelApp />
    </ErrorBoundary>
  );
}
