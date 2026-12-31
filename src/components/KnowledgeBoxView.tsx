import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  animate,
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
} from 'framer-motion';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Play,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import type { AppRoute, FeedItem, KnowledgeBite } from '../types/scholar';
import { useAuth } from '../contexts/AuthContext';
import {
  auth,
  fetchFeedItemById,
  fetchKnowledgeBiteById,
  fetchKnowledgeBitesInitialBatch,
  fetchKnowledgeBitesNextBatchCursor,
  fetchUserCuriosityState,
  recordUserBiteSeen,
} from '../lib/firebase';
import {
  BITE_THEME_PALETTES,
  BITE_TYPE_LABELS,
  buildBiteSlug,
  buildKnowledgeBiteShareData,
  CATALOG_REFRESH_COOLDOWN_MS,
  dedupeBitesByReelId,
  formatBiteTypeAnnouncement,
  getBiteKey,
  getUnseenCandidatesInDeck,
  isBiteSeen,
  isSwipeMovement,
  KNOWLEDGE_BITE_BATCH_SIZE,
  pickRandomIndex,
  readLocalCuriosityState,
  renderKnowledgeBiteCardPng,
  resolveBiteBySlug,
  resolveSwipeGesture,
  shouldTriggerBatchPreload,
  shuffleDeck,
  SWIPE_VISUAL_THRESHOLD_PX,
  takeUnseenBatch,
  UNSEEN_PRELOAD_THRESHOLD,
  writeLocalCuriosityState,
  type RenderedKnowledgeBiteCard,
} from '../lib/knowledgeBites';
import type { BiteSharePayload } from '../lib/share';
import { CANONICAL_ORIGIN, isPlainLeftClick, matchesReelSlug } from '../lib/seo';
import { unlockSharedAudio } from '../lib/ttsEngine';
import { useReelPlayer } from './ReelPlayerContext';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

const REVEAL_INTRO_DURATION_MS = 1750;
const MAX_PNG_CACHE_ENTRIES = 10;

interface KnowledgeBoxViewProps {
  feedItems: FeedItem[];
  initialBiteSlug?: string;
  onNavigate: (route: AppRoute) => void;
  onExit: () => void;
  onShareBite: (payload: BiteSharePayload) => void;
  onNotify: (msg: string) => void;
}

const COSMIC_STARS: ReadonlyArray<{
  id: number;
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
}> = [
  { id: 1, left: '8%', top: '14%', size: 2, delay: '0s', duration: '4.2s' },
  { id: 2, left: '22%', top: '28%', size: 1.5, delay: '1.1s', duration: '5.1s' },
  { id: 3, left: '36%', top: '10%', size: 2.5, delay: '0.4s', duration: '3.8s' },
  { id: 4, left: '54%', top: '18%', size: 1.5, delay: '2.0s', duration: '4.9s' },
  { id: 5, left: '72%', top: '11%', size: 2, delay: '0.8s', duration: '4.4s' },
  { id: 6, left: '88%', top: '22%', size: 2.5, delay: '1.6s', duration: '3.9s' },
  { id: 7, left: '14%', top: '58%', size: 2, delay: '2.3s', duration: '5.4s' },
  { id: 8, left: '92%', top: '62%', size: 1.5, delay: '0.6s', duration: '4.7s' },
  { id: 9, left: '28%', top: '82%', size: 2, delay: '1.4s', duration: '4.1s' },
  { id: 10, left: '66%', top: '86%', size: 2, delay: '0.2s', duration: '5.0s' },
  { id: 11, left: '81%', top: '76%', size: 1.5, delay: '1.9s', duration: '4.6s' },
  { id: 12, left: '46%', top: '78%', size: 1.5, delay: '2.6s', duration: '5.2s' },
];

const NO_SELECT_TOUCH_STYLE: React.CSSProperties = {
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
};

const DESKTOP_CARD_TEXT_STYLE: React.CSSProperties = {
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
};

const revealCardVariants = {
  enter: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? 56 : -56,
    opacity: 0,
    scale: 0.97,
  }),
  center: {
    x: 0,
    opacity: 1,
    scale: 1,
    transition: {
      duration: 0.6,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? -180 : 180,
    opacity: 0,
    scale: 0.96,
    transition: {
      duration: 0.3,
      ease: [0.32, 0.72, 0, 1] as const,
    },
  }),
};

interface BiteTypeRevealCardProps {
  bite: KnowledgeBite;
  shouldBlockClick: () => boolean;
  onSkip: () => void;
}

const BiteTypeRevealCard: React.FC<BiteTypeRevealCardProps> = ({
  bite,
  shouldBlockClick,
  onSkip,
}) => {
  const palette =
    BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];
  const announcement = formatBiteTypeAnnouncement(bite);
  const accentText =
    bite.accentTheme === 'solar-amber'
      ? '#FCD34D'
      : bite.accentTheme === 'emerald-pulse'
        ? '#6EE7B7'
        : bite.accentTheme === 'crimson-spark'
          ? '#FDA4AF'
          : bite.accentTheme === 'cyber-cyan'
            ? '#67E8F9'
            : '#C4B5FD';

  return (
    <motion.div
      key="phase-intro"
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{
        opacity: 1,
        scale: 1,
        transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] },
      }}
      exit={{
        opacity: 0,
        scale: 1.03,
        transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
      }}
      onClick={(e) => {
        if (shouldBlockClick()) {
          e.preventDefault();
          return;
        }
        onSkip();
      }}
      style={NO_SELECT_TOUCH_STYLE}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSkip();
        }
      }}
      data-testid="kb-type-reveal-splash"
      data-bite-id={bite.reelId}
      aria-label={`${announcement}. Tap to reveal`}
      className="w-full min-h-[290px] sm:min-h-[340px] md:min-h-[360px] rounded-[28px] bg-slate-950/85 backdrop-blur-xl border border-white/20 shadow-[0_32px_84px_-16px_rgba(4,6,20,0.9)] p-6 sm:p-8 md:p-9 flex flex-col items-center justify-center text-center gap-4 sm:gap-5 relative overflow-hidden cursor-pointer select-none"
    >
      {/* Accent breathing aurora backdrop */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0.3, scale: 0.96 }}
        animate={{ opacity: [0.34, 0.54, 0.34], scale: [1, 1.09, 1] }}
        transition={{ duration: 2.2, ease: 'easeInOut', repeat: Infinity }}
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 44%, ${palette.gradientFrom}88 0%, ${palette.gradientTo}28 45%, transparent 72%)`,
        }}
      />

      {/* Pulsing icon + radial particle ripple burst */}
      <div className="pointer-events-none relative flex items-center justify-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute w-24 h-24 rounded-full border-2 kb-reveal-ripple"
          style={{ borderColor: accentText }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute w-20 h-20 rounded-full kb-reveal-ripple"
          style={{
            background: `radial-gradient(circle, ${palette.gradientFrom}55 0%, transparent 70%)`,
            animationDelay: '0.16s',
          }}
        />
        <motion.div
          initial={{ scale: 0.72, rotate: -10, opacity: 0 }}
          animate={{ scale: [0.72, 1.06, 1], rotate: [-10, 4, 0], opacity: 1 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none relative"
        >
          <KnowledgeBiteIcon size={72} animated={true} />
        </motion.div>
      </div>

      {/* Kinetic Bite Type Announcement (zero headline/body spoiler) */}
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.12, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none relative space-y-2.5"
      >
        <div
          className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-none"
          style={{
            color: accentText,
            textShadow: `0 0 28px ${palette.glow}`,
          }}
        >
          {announcement}
        </div>
        {bite.field && (
          <p className="inline-flex items-center px-3 py-1 rounded-full bg-white/8 border border-white/12 text-xs sm:text-sm font-medium text-white/75 tracking-wide">
            {bite.field}
          </p>
        )}
      </motion.div>

      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.55 }}
        transition={{ delay: 0.38, duration: 0.45, ease: 'easeOut' }}
        className="pointer-events-none relative text-[11px] font-medium tracking-wide text-white/60"
      >
        Tap to reveal now
      </motion.p>

      {/* Subtle 1.75s reveal progress glow bar */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 right-0 h-1 bg-white/10"
      >
        <motion.div
          key={`progress-${bite.reelId}`}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: REVEAL_INTRO_DURATION_MS / 1000, ease: 'linear' }}
          style={{
            transformOrigin: 'left',
            background: `linear-gradient(90deg, ${palette.gradientFrom}, ${accentText})`,
            boxShadow: `0 0 12px ${palette.glow}`,
          }}
          className="h-full w-full"
        />
      </div>
    </motion.div>
  );
};


interface SwipeableBiteCardProps {
  bite: KnowledgeBite;
  openingReel: boolean;
  shouldBlockClick: () => boolean;
  onOpenReel: (bite: KnowledgeBite) => void;
  onShare: (bite: KnowledgeBite) => void;
}

const SwipeableBiteCard: React.FC<SwipeableBiteCardProps> = ({
  bite,
  openingReel,
  shouldBlockClick,
  onOpenReel,
  onShare,
}) => {
  const palette =
    BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];

  const darkLabelColor =
    bite.accentTheme === 'solar-amber'
      ? '#FCD34D'
      : bite.accentTheme === 'emerald-pulse'
        ? '#6EE7B7'
        : bite.accentTheme === 'crimson-spark'
          ? '#FDA4AF'
          : bite.accentTheme === 'cyber-cyan'
            ? '#67E8F9'
            : '#C4B5FD';

  return (
    <motion.article
      key="phase-card"
      initial={{ opacity: 0, scale: 0.98, y: 10 }}
      animate={{
        opacity: 1,
        scale: 1,
        y: 0,
        transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] },
      }}
      exit={{
        opacity: 0,
        scale: 0.98,
        transition: { duration: 0.2, ease: [0.32, 0.72, 0, 1] },
      }}
      style={DESKTOP_CARD_TEXT_STYLE}
      onClick={(e) => {
        if (shouldBlockClick()) {
          e.preventDefault();
          return;
        }
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a')) return;
        onOpenReel(bite);
      }}
      data-testid="active-knowledge-bite-card"
      data-bite-id={bite.reelId}
      aria-label={`Knowledge Bite: ${bite.headline}`}
      className="w-full max-h-full md:max-h-none rounded-[26px] sm:rounded-[28px] bg-slate-950/85 backdrop-blur-md border border-white/20 shadow-[0_28px_72px_-16px_rgba(4,6,20,0.9)] p-4 sm:p-5 md:px-8 md:py-6 flex flex-col relative cursor-grab active:cursor-grabbing touch-none md:touch-auto select-none"
    >
      {/* Decorative layers strictly behind all readable text */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 rounded-[26px] sm:rounded-[28px] overflow-hidden"
      >
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl opacity-30"
          style={{ background: palette.gradientFrom }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-16 w-56 h-56 rounded-full blur-3xl opacity-20"
          style={{ background: palette.gradientTo }}
        />
      </div>

      {/* Single elevated z-10 content wrapper with zero clipping/truncation */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between gap-2.5 sm:gap-3.5 md:gap-4 select-none">
        {/* Top kicker metadata */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col gap-1 sm:gap-1.5 text-xs text-slate-200 min-w-0 shrink-0"
        >
          <div className="flex items-start justify-between gap-3 min-w-0 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <KnowledgeBiteIcon size={22} animated={false} />
              <span
                className="font-bold tracking-wide break-words whitespace-normal"
                style={{ color: darkLabelColor }}
              >
                {bite.badgeLabel || BITE_TYPE_LABELS[bite.biteType]}
              </span>
            </div>
            {bite.year && (
              <span className="shrink-0 text-slate-200 font-mono tabular-nums">
                {bite.year}
              </span>
            )}
          </div>
          {bite.field && (
            <div className="text-[11px] sm:text-xs font-medium text-slate-200 break-words whitespace-normal pl-7.5">
              {bite.field}
            </div>
          )}
        </motion.div>

        {/* Main text area: NO overflow-y-auto on mobile so swipes are never hijacked; md:overflow-y-auto preserved for short desktop laptops */}
        <div className="flex-1 min-h-0 overflow-visible md:overflow-y-auto pr-0.5 flex flex-col touch-none md:touch-auto">
          <div className="my-auto flex flex-col gap-2 sm:gap-2.5 md:gap-3.5 py-0.5 md:py-1">
            <motion.h2
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="font-display text-lg sm:text-xl md:text-[2.1rem] font-bold leading-[1.22] md:leading-[1.2] tracking-tight text-white break-words whitespace-normal [text-wrap:balance]"
            >
              {bite.headline}
            </motion.h2>

            {bite.statHighlight && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.22, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                className="font-mono text-base sm:text-lg md:text-[1.4rem] font-bold text-[#FCD34D] tabular-nums tracking-tight break-words whitespace-normal"
              >
                {bite.statHighlight}
              </motion.div>
            )}

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.32, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-1.5 sm:space-y-2 md:space-y-2.5"
            >
              <p className="text-sm sm:text-[15px] md:text-base text-slate-100 leading-snug sm:leading-relaxed break-words whitespace-normal">
                {bite.body || 'Tap to open the full animated research reel and explore how this finding works.'}
              </p>

              {bite.paperTitle && (
                <p className="text-[11px] sm:text-xs md:text-[13px] text-slate-200/90 pt-0.5 leading-snug sm:leading-relaxed break-words whitespace-normal">
                  Source: {bite.paperTitle}
                </p>
              )}
            </motion.div>
          </div>
        </div>

        {/* Bottom card actions: Watch Full Reel + strictly ONE Share button (no stopPropagation on non-button wrapper) */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.42, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-2.5 sm:pt-3 border-t border-white/15 shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              if (shouldBlockClick()) return;
              onOpenReel(bite);
            }}
            disabled={openingReel}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] sm:min-h-[44px] px-3.5 sm:px-5 rounded-2xl bg-white text-[#10142C] text-xs sm:text-sm font-bold hover:bg-[#F7F4ED] active:scale-[0.98] transition-all break-words whitespace-normal text-left disabled:opacity-70"
          >
            {openingReel ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current shrink-0" aria-hidden="true" />
            )}
            <span>{openingReel ? 'Opening...' : 'Tap to watch full reel →'}</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (shouldBlockClick()) return;
              onShare(bite);
            }}
            aria-label={`Share ${bite.headline}`}
            data-testid="kb-share-bite-btn"
            className="inline-flex items-center justify-center gap-2 min-h-[42px] sm:min-h-[44px] px-3.5 sm:px-4 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition-colors shrink-0"
          >
            <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Share</span>
          </button>
        </motion.div>
      </div>
    </motion.article>
  );
};

export const KnowledgeBoxView: React.FC<KnowledgeBoxViewProps> = ({
  feedItems,
  initialBiteSlug,
  onNavigate,
  onExit,
  onShareBite,
  onNotify,
}) => {
  const { currentUser, userProfile } = useAuth();
  const { openFullscreenReel } = useReelPlayer();

  const [deck, setDeck] = useState<KnowledgeBite[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const [revealPhase, setRevealPhase] = useState<'intro' | 'card'>('intro');
  const [hasSwipedOnce, setHasSwipedOnce] = useState(false);
  const [openingReelId, setOpeningReelId] = useState<string | null>(null);
  const [scorePulseKey, setScorePulseKey] = useState(0);
  const revealTimerRef = useRef<number | null>(null);

  const [curiosityScore, setCuriosityScore] = useState<number>(
    () => readLocalCuriosityState().score
  );

  // Synchronous Set refs keep seen tracking immediate across rapid swipes & Surprise Me
  // without ever re-running deck initialization when signed-in userProfile updates
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;
  const curiosityScoreRef = useRef<number>(curiosityScore);
  curiosityScoreRef.current = curiosityScore;
  const seenIdsRef = useRef<Set<string>>(
    new Set(readLocalCuriosityState().seenIds.map((id) => id.trim()).filter(Boolean))
  );
  const cycleSeenRef = useRef<Set<string>>(new Set());
  const isRecycledCycleRef = useRef<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveRafRef = useRef<number | null>(null);
  const hydratedUidRef = useRef<string | null>(null);
  const initialDeckReadyRef = useRef<boolean>(false);
  const currentIndexRef = useRef<number>(currentIndex);
  currentIndexRef.current = currentIndex;

  // 10-bite batched unseen queue & background preload mirror refs
  const sourceRef = useRef<'catalog' | 'firestore'>('firestore');
  const allBitesPoolRef = useRef<KnowledgeBite[]>([]);
  const unseenPoolRef = useRef<KnowledgeBite[]>([]);
  const nextBatchBufferRef = useRef<KnowledgeBite[]>([]);
  const lastVisibleDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasMoreFirestoreRef = useRef<boolean>(false);
  const orderedByCreatedAtRef = useRef<boolean>(true);
  const isLoadingBatchRef = useRef<boolean>(false);
  const preloadPromiseRef = useRef<Promise<void> | null>(null);
  const isPromotingBatchRef = useRef<boolean>(false);
  const isAdvancingRef = useRef<boolean>(false);
  const lastServerCatalogFetchRef = useRef<number>(0);
  const activeDeckRef = useRef<KnowledgeBite[]>(deck);
  activeDeckRef.current = deck;

  const getActiveSeenSet = useCallback(
    (): Set<string> => (isRecycledCycleRef.current ? cycleSeenRef.current : seenIdsRef.current),
    []
  );

  // Single unified outer swipe controller state & Framer Motion visual drag offsets
  const swipeStageRef = useRef<HTMLDivElement | null>(null);
  const dragX = useMotionValue(0);
  const dragY = useMotionValue(0);
  const dragRotate = useTransform(dragX, [-260, 0, 260], [-6, 0, 6]);
  const didSwipeRef = useRef(false);
  const swipeResetTimerRef = useRef<number | null>(null);
  const gestureRef = useRef<{
    active: boolean;
    source: 'touch' | 'pointer' | null;
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startTime: number;
    moved: boolean;
  }>({
    active: false,
    source: null,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    moved: false,
  });

  const shouldBlockClick = useCallback(() => didSwipeRef.current, []);

  const markDidSwipeTemporarily = useCallback(() => {
    didSwipeRef.current = true;
    if (swipeResetTimerRef.current) {
      window.clearTimeout(swipeResetTimerRef.current);
    }
    swipeResetTimerRef.current = window.setTimeout(() => {
      didSwipeRef.current = false;
      swipeResetTimerRef.current = null;
    }, 320);
  }, []);

  const springCardBack = useCallback(() => {
    animate(dragX, 0, { type: 'spring', stiffness: 420, damping: 32 });
    animate(dragY, 0, { type: 'spring', stiffness: 420, damping: 32 });
  }, [dragX, dragY]);

  // Lock document.body scroll on mobile (< 768px) while mounted; restore cleanly on unmount
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;

    const syncOverflow = () => {
      if (window.innerWidth < 768) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = prevOverflow;
      }
    };

    syncOverflow();
    window.addEventListener('resize', syncOverflow);
    return () => {
      window.removeEventListener('resize', syncOverflow);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const authUidKey = currentUser && !currentUser.isAnonymous ? currentUser.uid : 'guest';
  const signedInUid = authUidKey === 'guest' ? null : authUidKey;
  const signedInUidRef = useRef<string | null>(signedInUid);
  signedInUidRef.current = signedInUid;

  // Synchronous seen-bite tracker: updates seenIdsRef & cycleSeenRef immediately BEFORE any async sync
  // Always persists newly read bite keys with arrayUnion(biteKey) so users/{uid}.bitesReadIds is never overwritten
  const markBiteSeenSync = useCallback((bite: KnowledgeBite | null | undefined) => {
    const biteKey = getBiteKey(bite);
    if (!bite || !biteKey) return;
    const wasNewLifetime = !isBiteSeen(bite, seenIdsRef.current);
    seenIdsRef.current.add(biteKey);
    cycleSeenRef.current.add(biteKey);

    if (!wasNewLifetime) return;

    const nextScore = curiosityScoreRef.current + 1;
    const nextSeenList = Array.from(seenIdsRef.current).slice(-500);
    curiosityScoreRef.current = nextScore;
    setCuriosityScore(nextScore);
    setScorePulseKey((k) => k + 1);
    writeLocalCuriosityState({ score: nextScore, seenIds: nextSeenList });

    const uid = signedInUidRef.current || (auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null);
    if (uid) {
      void recordUserBiteSeen(uid, nextScore, biteKey);
    }
  }, []);

  // Fetches stats/bites_catalog (auto-bypassing 5-min sessionStorage cache if < 10 unseen bites exist)
  // and merges any newly discovered unseen bites into allBitesPoolRef & unseenPoolRef.
  const fetchCatalogBites = useCallback(
    async (opts: { forceServer: boolean }) => {
      const activeSeen = getActiveSeenSet();
      const res = await fetchKnowledgeBitesInitialBatch(KNOWLEDGE_BITE_BATCH_SIZE, {
        forceServer: opts.forceServer,
        skipCache: opts.forceServer,
        seenIds: isRecycledCycleRef.current ? undefined : activeSeen,
        minUnseen: KNOWLEDGE_BITE_BATCH_SIZE,
      });

      if (res.fetchedFromServer || opts.forceServer) {
        lastServerCatalogFetchRef.current = Date.now();
      }

      if (res.source === 'catalog' && res.items.length > 0) {
        sourceRef.current = 'catalog';
        const uniqueFresh = dedupeBitesByReelId(res.items);
        const byKey = new Map<string, KnowledgeBite>();
        for (const existingItem of allBitesPoolRef.current) {
          const k = getBiteKey(existingItem);
          if (k) byKey.set(k, existingItem);
        }

        const activeDeckKeys = new Set(activeDeckRef.current.map(getBiteKey).filter(Boolean));
        const bufferedKeys = new Set(nextBatchBufferRef.current.map(getBiteKey).filter(Boolean));
        const queuedKeys = new Set(unseenPoolRef.current.map(getBiteKey).filter(Boolean));
        const newlyDiscoveredUnseen: KnowledgeBite[] = [];

        for (const item of uniqueFresh) {
          const k = getBiteKey(item);
          if (!k) continue;
          byKey.set(k, item);
          if (
            !isBiteSeen(item, getActiveSeenSet()) &&
            !activeDeckKeys.has(k) &&
            !bufferedKeys.has(k) &&
            !queuedKeys.has(k)
          ) {
            newlyDiscoveredUnseen.push(item);
            queuedKeys.add(k);
          }
        }

        allBitesPoolRef.current = shuffleDeck(Array.from(byKey.values()));
        if (newlyDiscoveredUnseen.length > 0) {
          unseenPoolRef.current = [
            ...unseenPoolRef.current,
            ...shuffleDeck(newlyDiscoveredUnseen),
          ];
        }
      }

      return res;
    },
    [getActiveSeenSet]
  );

  // Preload next 10 unseen bites into nextBatchBufferRef (concurrency-guarded, callers await active promise)
  const preloadNextUnseenBatch = useCallback(async () => {
    if (preloadPromiseRef.current) {
      return preloadPromiseRef.current;
    }
    if (isLoadingBatchRef.current) return;

    const task = (async () => {
      isLoadingBatchRef.current = true;
      try {
        const activeSeenNow = getActiveSeenSet();
        const activeDeckKeysNow = new Set(activeDeckRef.current.map(getBiteKey).filter(Boolean));

        // Discard any buffered items that became seen or are already on the active deck
        if (nextBatchBufferRef.current.length > 0) {
          nextBatchBufferRef.current = dedupeBitesByReelId(
            nextBatchBufferRef.current.filter((b) => {
              const k = getBiteKey(b);
              return Boolean(k && !isBiteSeen(b, activeSeenNow) && !activeDeckKeysNow.has(k));
            })
          );
        }
        if (nextBatchBufferRef.current.length >= KNOWLEDGE_BITE_BATCH_SIZE) return;

        const collected: KnowledgeBite[] = [...nextBatchBufferRef.current];
        const excludeSet = new Set<string>([
          ...activeDeckKeysNow,
          ...activeSeenNow,
          ...collected.map(getBiteKey).filter(Boolean),
        ]);

        const fillFromUnseenPool = () => {
          if (unseenPoolRef.current.length === 0 || collected.length >= KNOWLEDGE_BITE_BATCH_SIZE) {
            return;
          }
          const needed = KNOWLEDGE_BITE_BATCH_SIZE - collected.length;
          const { batch, remainingPool } = takeUnseenBatch(
            unseenPoolRef.current,
            excludeSet,
            needed
          );
          unseenPoolRef.current = remainingPool;
          for (const item of batch) {
            const k = getBiteKey(item);
            if (!k) continue;
            collected.push(item);
            excludeSet.add(k);
          }
        };

        // 1) Pull up to 10 strictly unseen bites from unseenPoolRef
        fillFromUnseenPool();

        // 2) Paginated Firestore fallback ONLY when stats/bites_catalog doesn't exist / is empty
        if (
          sourceRef.current === 'firestore' &&
          collected.length < KNOWLEDGE_BITE_BATCH_SIZE &&
          hasMoreFirestoreRef.current &&
          lastVisibleDocRef.current
        ) {
          let pagesFetched = 0;
          const MAX_FALLBACK_PAGES = 5;
          while (
            collected.length < KNOWLEDGE_BITE_BATCH_SIZE &&
            hasMoreFirestoreRef.current &&
            lastVisibleDocRef.current &&
            pagesFetched < MAX_FALLBACK_PAGES
          ) {
            pagesFetched++;
            const nextPage = await fetchKnowledgeBitesNextBatchCursor(
              lastVisibleDocRef.current,
              KNOWLEDGE_BITE_BATCH_SIZE,
              orderedByCreatedAtRef.current
            );
            lastVisibleDocRef.current = nextPage.lastCursor;
            hasMoreFirestoreRef.current = nextPage.hasMore;
            if (nextPage.items.length === 0) break;

            const byKey = new Map(allBitesPoolRef.current.map((b) => [getBiteKey(b), b]));
            for (const item of nextPage.items) {
              const k = getBiteKey(item);
              if (k) byKey.set(k, item);
            }
            allBitesPoolRef.current = Array.from(byKey.values());

            const freshShuffled = shuffleDeck(
              nextPage.items.filter((b) => !isBiteSeen(b, excludeSet))
            );
            for (const item of freshShuffled) {
              const k = getBiteKey(item);
              if (!k) continue;
              if (collected.length < KNOWLEDGE_BITE_BATCH_SIZE) {
                collected.push(item);
                excludeSet.add(k);
              } else {
                unseenPoolRef.current.push(item);
              }
            }
          }
        }

        // 3) If unseenPoolRef couldn't supply 10 unseen bites and cooldown (30s) elapsed,
        //    force a fresh server read via getDocFromServer('stats/bites_catalog')
        if (
          collected.length < KNOWLEDGE_BITE_BATCH_SIZE &&
          Date.now() - lastServerCatalogFetchRef.current > CATALOG_REFRESH_COOLDOWN_MS
        ) {
          try {
            await fetchCatalogBites({ forceServer: true });
            fillFromUnseenPool();
          } catch {
            // Non-fatal; caller handles exhausted unseen pool gracefully
          }
        }

        nextBatchBufferRef.current = dedupeBitesByReelId(collected);
      } finally {
        isLoadingBatchRef.current = false;
        preloadPromiseRef.current = null;
      }
    })();

    preloadPromiseRef.current = task;
    return task;
  }, [fetchCatalogBites, getActiveSeenSet]);

  const clearRevealTimer = useCallback(() => {
    if (revealTimerRef.current) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  // Load ONLY the first 10 unseen bites AFTER auth & users/{uid} seen history are settled.
  // NEVER depend on userProfile, curiosityScore, or bitesReadIds so swipes never reset!
  useEffect(() => {
    let active = true;
    initialDeckReadyRef.current = false;
    setLoading(true);

    void (async () => {
      try {
        // 1. Wait for Firebase Auth to settle so auth.currentUser is known before slicing deck
        if (typeof auth.authStateReady === 'function') {
          try {
            await auth.authStateReady();
          } catch {
            // Continue safely with localStorage seen history
          }
        }
        if (!active) return;

        // 2. Build initialSeenSet from localStorage read IDs
        const localState = readLocalCuriosityState();
        const initialSeenSet = new Set<string>(
          localState.seenIds.map((id) => id.trim()).filter(Boolean)
        );
        let initialScore = localState.score;

        // 3. Merge signed-in user's persisted bitesReadIds / seenBiteIds BEFORE filtering unseenPoolRef
        const settledUser = auth.currentUser;
        if (settledUser && !settledUser.isAnonymous) {
          hydratedUidRef.current = settledUser.uid;
          signedInUidRef.current = settledUser.uid;
          const memProfile = userProfileRef.current;
          const hasMemoryReadIds =
            memProfile &&
            memProfile.uid === settledUser.uid &&
            ((Array.isArray(memProfile.bitesReadIds) && memProfile.bitesReadIds.length > 0) ||
              (Array.isArray(memProfile.seenBiteIds) && memProfile.seenBiteIds.length > 0));

          if (hasMemoryReadIds && memProfile) {
            for (const rawId of [...(memProfile.bitesReadIds || []), ...(memProfile.seenBiteIds || [])]) {
              const clean = String(rawId || '').trim();
              if (clean) initialSeenSet.add(clean);
            }
            if (typeof memProfile.curiosityScore === 'number') {
              initialScore = Math.max(initialScore, memProfile.curiosityScore);
            }
          } else {
            const remote = await fetchUserCuriosityState(settledUser.uid);
            if (!active) return;
            if (remote) {
              initialScore = Math.max(initialScore, remote.score);
              for (const rawId of remote.seenIds) {
                const clean = String(rawId || '').trim();
                if (clean) initialSeenSet.add(clean);
              }
            }
          }
        }

        // 4. Commit initialSeenSet BEFORE loading & filtering catalog
        seenIdsRef.current = initialSeenSet;
        curiosityScoreRef.current = initialScore;
        setCuriosityScore(initialScore);
        writeLocalCuriosityState({
          score: initialScore,
          seenIds: Array.from(initialSeenSet).slice(-500),
        });

        isRecycledCycleRef.current = false;
        cycleSeenRef.current = new Set();
        nextBatchBufferRef.current = [];
        unseenPoolRef.current = [];
        allBitesPoolRef.current = [];

        // 5. Fetch catalog (auto-ignores stale 5-min cache if < 10 unseen bites exist for this user)
        const res = await fetchCatalogBites({ forceServer: false });
        if (!active) return;

        const uniqueItems = dedupeBitesByReelId(res.items);
        sourceRef.current = res.source;
        allBitesPoolRef.current = shuffleDeck(uniqueItems);
        lastVisibleDocRef.current = res.lastCursor;
        hasMoreFirestoreRef.current = res.hasMore;
        orderedByCreatedAtRef.current = res.orderedByCreatedAt;

        let targetBite: KnowledgeBite | null = initialBiteSlug
          ? resolveBiteBySlug(uniqueItems, initialBiteSlug)
          : null;

        // If permalink wasn't in the initial slice, try a single doc GET by ID
        if (initialBiteSlug && !targetBite) {
          targetBite = await fetchKnowledgeBiteById(initialBiteSlug);
          if (!active) return;
          if (targetBite) {
            const targetKey = getBiteKey(targetBite);
            if (!allBitesPoolRef.current.some((b) => getBiteKey(b) === targetKey)) {
              allBitesPoolRef.current = [targetBite, ...allBitesPoolRef.current];
            }
          }
        }

        const excludeForPool = new Set<string>(seenIdsRef.current);
        if (targetBite) {
          const targetKey = getBiteKey(targetBite);
          if (targetKey) excludeForPool.add(targetKey);
        }

        const unseenShuffled = shuffleDeck(
          uniqueItems.filter((b) => !isBiteSeen(b, excludeForPool))
        );

        let firstBatch: KnowledgeBite[] = [];
        if (targetBite) {
          firstBatch.push(targetBite);
          const { batch, remainingPool } = takeUnseenBatch(
            unseenShuffled,
            excludeForPool,
            KNOWLEDGE_BITE_BATCH_SIZE - 1
          );
          firstBatch = [...firstBatch, ...batch];
          unseenPoolRef.current = remainingPool;
        } else if (unseenShuffled.length > 0) {
          const { batch, remainingPool } = takeUnseenBatch(
            unseenShuffled,
            seenIdsRef.current,
            KNOWLEDGE_BITE_BATCH_SIZE
          );
          firstBatch = batch;
          unseenPoolRef.current = remainingPool;
        }

        // If paginated Firestore fallback page 1 had < 10 unseen bites, pull next unseen pages before recycling
        if (
          sourceRef.current === 'firestore' &&
          firstBatch.length < KNOWLEDGE_BITE_BATCH_SIZE &&
          hasMoreFirestoreRef.current &&
          lastVisibleDocRef.current
        ) {
          activeDeckRef.current = firstBatch;
          await preloadNextUnseenBatch();
          if (!active) return;
          const needed = KNOWLEDGE_BITE_BATCH_SIZE - firstBatch.length;
          const pulled = nextBatchBufferRef.current.slice(0, needed);
          nextBatchBufferRef.current = nextBatchBufferRef.current.slice(needed);
          if (pulled.length > 0) {
            firstBatch = dedupeBitesByReelId([...firstBatch, ...pulled]);
          }
        }

        if (firstBatch.length === 0 && allBitesPoolRef.current.length > 0) {
          // 100% of DB already seen in prior sessions -> start a fresh shuffled round without subtracting lifetime score
          isRecycledCycleRef.current = true;
          cycleSeenRef.current = new Set();
          const reshuffled = shuffleDeck(allBitesPoolRef.current);
          const { batch, remainingPool } = takeUnseenBatch(
            reshuffled,
            new Set(),
            KNOWLEDGE_BITE_BATCH_SIZE
          );
          firstBatch = batch;
          unseenPoolRef.current = remainingPool;
        }

        // CRITICAL: Mark ONLY the currently displayed bite (index 0) as seen — NEVER bulk-mark all 10!
        if (firstBatch.length > 0) {
          markBiteSeenSync(firstBatch[0]);
        }

        activeDeckRef.current = firstBatch;
        currentIndexRef.current = 0;
        initialDeckReadyRef.current = true;
        setDeck(firstBatch);
        setCurrentIndex(0);
        setDirection(0);

        if (
          firstBatch.length > 0 &&
          shouldTriggerBatchPreload({
            activeDeck: firstBatch,
            currentIndex: 0,
            currentReelId: getBiteKey(firstBatch[0]),
            blockedIds: getActiveSeenSet(),
          })
        ) {
          void preloadNextUnseenBatch();
        }
      } catch {
        if (active) onNotifyRef.current('Could not load Knowledge Bites right now.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [initialBiteSlug, fetchCatalogBites, getActiveSeenSet, markBiteSeenSync, preloadNextUnseenBatch]);

  // Mid-session sign-in sync keyed strictly on uid || 'guest':
  // merges users/{uid}.bitesReadIds into seenIdsRef and silently prunes queued pools
  // without touching the currently visible card so animations and swipes never reset.
  useEffect(() => {
    if (authUidKey === 'guest') {
      hydratedUidRef.current = null;
      return;
    }
    if (hydratedUidRef.current === authUidKey) return;
    hydratedUidRef.current = authUidKey;
    let active = true;
    void fetchUserCuriosityState(authUidKey).then((remote) => {
      if (!active || !remote) return;
      const mergedScore = Math.max(curiosityScoreRef.current, remote.score);
      for (const id of remote.seenIds) {
        const clean = String(id || '').trim();
        if (clean) seenIdsRef.current.add(clean);
      }
      const mergedSeen = Array.from(seenIdsRef.current).slice(-500);
      curiosityScoreRef.current = mergedScore;
      writeLocalCuriosityState({ score: mergedScore, seenIds: mergedSeen });
      setCuriosityScore(mergedScore);

      if (!isRecycledCycleRef.current) {
        unseenPoolRef.current = unseenPoolRef.current.filter(
          (b) => !isBiteSeen(b, seenIdsRef.current)
        );
        nextBatchBufferRef.current = nextBatchBufferRef.current.filter(
          (b) => !isBiteSeen(b, seenIdsRef.current)
        );
      }
    });
    return () => {
      active = false;
    };
  }, [authUidKey]);

  // Hydrate body if a catalog entry is a compact summary without body text
  const activeBite = deck[currentIndex] ?? null;
  const activeBiteId = getBiteKey(activeBite);
  const activeBiteNeedsBody = Boolean(activeBite && !activeBite.body);

  useEffect(() => {
    if (!activeBiteId || !activeBiteNeedsBody) return;
    let active = true;
    void fetchKnowledgeBiteById(activeBiteId).then((full) => {
      if (!active || !full || !full.body) return;
      setDeck((prev) => {
        const updated = prev.map((item) => (getBiteKey(item) === activeBiteId ? full : item));
        activeDeckRef.current = updated;
        return updated;
      });
      allBitesPoolRef.current = allBitesPoolRef.current.map((item) =>
        getBiteKey(item) === activeBiteId ? full : item
      );
    });
    return () => {
      active = false;
    };
  }, [activeBiteId, activeBiteNeedsBody]);

  // Guarantee activeBite is recorded seen synchronously and background preload stays topped up.
  // Strictly keyed on activeBiteId so curiosityScore updates never reset the card or deck.
  useEffect(() => {
    if (!activeBiteId || !initialDeckReadyRef.current) return;
    const current = activeDeckRef.current[currentIndexRef.current];
    if (current) {
      markBiteSeenSync(current);
    }
    if (
      shouldTriggerBatchPreload({
        activeDeck: activeDeckRef.current,
        currentIndex: currentIndexRef.current,
        currentReelId: activeBiteId,
        blockedIds: getActiveSeenSet(),
      })
    ) {
      void preloadNextUnseenBatch();
    }
  }, [activeBiteId, getActiveSeenSet, markBiteSeenSync, preloadNextUnseenBatch]);

  // Two-stage reveal controller: Phase 1 Type Intro Splash (~1.75s) -> Phase 2 full bite card
  useEffect(() => {
    if (!activeBiteId) return;
    clearRevealTimer();
    setRevealPhase('intro');
    revealTimerRef.current = window.setTimeout(() => {
      setRevealPhase('card');
      revealTimerRef.current = null;
    }, REVEAL_INTRO_DURATION_MS);

    return () => {
      clearRevealTimer();
    };
  }, [activeBiteId, clearRevealTimer]);

  const handleSkipReveal = useCallback(() => {
    clearRevealTimer();
    setRevealPhase('card');
  }, [clearRevealTimer]);

  // Update document title, meta description & canonical dynamically (without pushing history entries)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevTitle = document.title;
    const descMeta = document.querySelector('meta[name="description"]');
    const prevDesc = descMeta?.getAttribute('content') ?? null;
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const prevCanonical = canonicalEl?.getAttribute('href') ?? null;

    if (initialBiteSlug && activeBite) {
      const slug = activeBite.biteSlug || buildBiteSlug(activeBite.reelSlug || activeBite.reelId);
      document.title = `${activeBite.seoTitle || activeBite.headline} | ScholarReel Knowledge Box`;
      if (descMeta) {
        descMeta.setAttribute(
          'content',
          activeBite.seoDescription || activeBite.body || activeBite.headline
        );
      }
      if (canonicalEl) {
        canonicalEl.setAttribute('href', `${CANONICAL_ORIGIN}/knowledge-box/${encodeURIComponent(slug)}`);
      }
    } else {
      document.title = 'Knowledge Box — Bite-Sized Research Facts & Wild Questions | ScholarReel';
      if (descMeta) {
        descMeta.setAttribute(
          'content',
          'Swipe through mind-bending research facts, wild questions, and counter-intuitive discoveries distilled directly from published academic papers.'
        );
      }
      if (canonicalEl) {
        canonicalEl.setAttribute('href', `${CANONICAL_ORIGIN}/knowledge-box`);
      }
    }

    return () => {
      document.title = prevTitle;
      if (descMeta && prevDesc !== null) descMeta.setAttribute('content', prevDesc);
      if (canonicalEl && prevCanonical !== null) canonicalEl.setAttribute('href', prevCanonical);
    };
  }, [activeBite, initialBiteSlug]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (saveRafRef.current) window.cancelAnimationFrame(saveRafRef.current);
      if (swipeResetTimerRef.current) window.clearTimeout(swipeResetTimerRef.current);
      clearRevealTimer();
    };
  }, [clearRevealTimer]);

  // Seamless promotion of the next 10 unseen bites (NO .slice(0, 10) or index-9 clamps!)
  // Returns false ONLY when zero unseen bites exist anywhere in the freshly server-checked catalog.
  const promoteNextUnseenBatch = useCallback(
    async (pickRandom: boolean): Promise<boolean> => {
      if (isPromotingBatchRef.current) return false;
      isPromotingBatchRef.current = true;
      try {
        const liveDeck = activeDeckRef.current;
        const currentBite = liveDeck[currentIndexRef.current] ?? null;
        if (currentBite) {
          markBiteSeenSync(currentBite);
        }

        const filterReady = (): KnowledgeBite[] => {
          const activeSeenNow = getActiveSeenSet();
          const activeDeckKeys = new Set(activeDeckRef.current.map(getBiteKey).filter(Boolean));
          return dedupeBitesByReelId(
            nextBatchBufferRef.current.filter((b) => {
              const k = getBiteKey(b);
              return Boolean(k && !isBiteSeen(b, activeSeenNow) && !activeDeckKeys.has(k));
            })
          );
        };

        nextBatchBufferRef.current = filterReady();
        if (nextBatchBufferRef.current.length === 0) {
          await preloadNextUnseenBatch();
        }

        const freshUnseenBatch = filterReady();
        nextBatchBufferRef.current = [];

        if (freshUnseenBatch.length === 0) {
          return false;
        }

        const prevDeck = activeDeckRef.current;
        const startIdx = prevDeck.length;
        const mergedDeck = dedupeBitesByReelId([...prevDeck, ...freshUnseenBatch]);
        if (startIdx >= mergedDeck.length) return false;

        const appendedCount = mergedDeck.length - startIdx;
        const targetIdx = pickRandom
          ? startIdx + Math.floor(Math.random() * appendedCount)
          : startIdx;
        const targetBite = mergedDeck[targetIdx];

        markBiteSeenSync(targetBite);
        clearRevealTimer();
        activeDeckRef.current = mergedDeck;
        currentIndexRef.current = targetIdx;
        setDirection(1);
        setDeck(mergedDeck);
        setCurrentIndex(targetIdx);

        if (
          shouldTriggerBatchPreload({
            activeDeck: mergedDeck,
            currentIndex: targetIdx,
            currentReelId: getBiteKey(targetBite),
            blockedIds: getActiveSeenSet(),
          })
        ) {
          void preloadNextUnseenBatch();
        }
        return true;
      } finally {
        isPromotingBatchRef.current = false;
      }
    },
    [clearRevealTimer, getActiveSeenSet, markBiteSeenSync, preloadNextUnseenBatch]
  );

  // Recycled round helper — called ONLY when 100% of all bites in Firestore have been seen.
  // Keeps lifetime seenIdsRef, bitesReadIds, and curiosityScore completely untouched.
  const startRecycledBatch = useCallback(
    (pickRandom: boolean): boolean => {
      if (allBitesPoolRef.current.length <= 1) return false;
      const liveDeck = activeDeckRef.current;
      const currentBite = liveDeck[currentIndexRef.current] ?? null;
      const currentKey = getBiteKey(currentBite);

      isRecycledCycleRef.current = true;
      let candidates = allBitesPoolRef.current.filter(
        (b) => getBiteKey(b) !== currentKey && !isBiteSeen(b, cycleSeenRef.current)
      );
      let resetToast = false;

      if (candidates.length === 0) {
        cycleSeenRef.current = currentKey ? new Set([currentKey]) : new Set();
        candidates = allBitesPoolRef.current.filter((b) => getBiteKey(b) !== currentKey);
        resetToast = true;
      }

      const { batch, remainingPool } = takeUnseenBatch(
        shuffleDeck(candidates),
        cycleSeenRef.current,
        KNOWLEDGE_BITE_BATCH_SIZE
      );
      if (batch.length === 0) return false;

      unseenPoolRef.current = remainingPool;
      nextBatchBufferRef.current = [];

      const safePickIdx = pickRandom ? Math.max(0, pickRandomIndex(batch)) : 0;
      const targetBite = batch[safePickIdx];
      cycleSeenRef.current.add(getBiteKey(targetBite));

      clearRevealTimer();
      activeDeckRef.current = batch;
      currentIndexRef.current = safePickIdx;
      setDirection(1);
      setDeck(batch);
      setCurrentIndex(safePickIdx);

      if (resetToast) {
        onNotifyRef.current(
          "You've explored every Knowledge Bite! Starting a fresh shuffled round."
        );
      }
      return true;
    },
    [clearRevealTimer]
  );

  // Swipe Next / Right or Down Arrow: prefers next index in activeDeckRef,
  // or promotes the next 10 unseen bites if at the end / all remaining ahead are already seen.
  const handleSwipeNext = useCallback(async () => {
    if (isAdvancingRef.current) return;
    isAdvancingRef.current = true;
    try {
      const liveDeck = activeDeckRef.current;
      if (liveDeck.length === 0) return;
      clearRevealTimer();
      setHasSwipedOnce(true);

      const liveIndex = currentIndexRef.current;
      const currentBite = liveDeck[liveIndex];
      if (currentBite) {
        markBiteSeenSync(currentBite);
      }

      const activeSeen = getActiveSeenSet();
      const hasUnseenAhead = liveDeck
        .slice(liveIndex + 1)
        .some((b) => !isBiteSeen(b, activeSeen));

      if (liveIndex < liveDeck.length - 1 && hasUnseenAhead) {
        const nextIdx = liveIndex + 1;
        const nextBite = liveDeck[nextIdx];
        if (nextBite) {
          markBiteSeenSync(nextBite);
        }
        currentIndexRef.current = nextIdx;
        setDirection(1);
        setCurrentIndex(nextIdx);
        if (
          nextBite &&
          shouldTriggerBatchPreload({
            activeDeck: liveDeck,
            currentIndex: nextIdx,
            currentReelId: getBiteKey(nextBite),
            blockedIds: getActiveSeenSet(),
          })
        ) {
          void preloadNextUnseenBatch();
        }
        return;
      }

      const promoted = await promoteNextUnseenBatch(false);
      if (!promoted) {
        startRecycledBatch(false);
      }
    } finally {
      isAdvancingRef.current = false;
    }
  }, [
    clearRevealTimer,
    getActiveSeenSet,
    markBiteSeenSync,
    preloadNextUnseenBatch,
    promoteNextUnseenBatch,
    startRecycledBatch,
  ]);

  const stepDeck = useCallback(
    (delta: 1 | -1) => {
      if (delta === 1) {
        void handleSwipeNext();
        return;
      }
      const liveDeck = activeDeckRef.current;
      if (liveDeck.length === 0) return;
      const liveIndex = currentIndexRef.current;
      if (liveIndex <= 0) return;
      clearRevealTimer();
      setHasSwipedOnce(true);
      const prevIdx = liveIndex - 1;
      currentIndexRef.current = prevIdx;
      setDirection(-1);
      setCurrentIndex(prevIdx);
    },
    [clearRevealTimer, handleSwipeNext]
  );

  // Strict unseen-only "Surprise Me" handler (async, guarded by isAdvancingRef cleared in finally)
  const handleSurpriseMe = useCallback(async () => {
    if (isAdvancingRef.current) return;
    isAdvancingRef.current = true;
    try {
      const liveDeck = activeDeckRef.current;
      const liveIndex = currentIndexRef.current;
      const currentBite = liveDeck[liveIndex];
      if (!currentBite) return;

      clearRevealTimer();
      setHasSwipedOnce(true);

      // 1. Synchronously mark the currently displayed bite as seen before picking
      markBiteSeenSync(currentBite);

      // 2. Scan activeDeckRef for ALL unseen candidates excluding current index
      const activeSeen = getActiveSeenSet();
      const unseenInActiveDeck = getUnseenCandidatesInDeck(
        liveDeck,
        getBiteKey(currentBite),
        activeSeen,
        liveIndex
      );

      // 3. Unseen bites exist in the current batch: pick one randomly & preload if <= 3 remain
      if (unseenInActiveDeck.length > 0) {
        const pickedPos = pickRandomIndex(unseenInActiveDeck);
        const picked = unseenInActiveDeck[pickedPos];
        markBiteSeenSync(picked.bite);
        currentIndexRef.current = picked.index;
        setDirection(picked.index > liveIndex ? 1 : -1);
        setCurrentIndex(picked.index);
        if (unseenInActiveDeck.length - 1 <= UNSEEN_PRELOAD_THRESHOLD) {
          void preloadNextUnseenBatch();
        }
        return;
      }

      // 4. Zero unseen left in current batch -> immediately promote next 10 unseen bites
      const promoted = await promoteNextUnseenBatch(true);
      if (promoted) return;

      // 5. Truly 100% of all bites in Firestore have been seen -> start recycled round
      startRecycledBatch(true);
    } finally {
      isAdvancingRef.current = false;
    }
  }, [
    clearRevealTimer,
    getActiveSeenSet,
    markBiteSeenSync,
    preloadNextUnseenBatch,
    promoteNextUnseenBatch,
    startRecycledBatch,
  ]);

  // Unified gesture handlers on the outer swipe stage (works everywhere, both Phase 1 & Phase 2)
  const beginGesture = useCallback(
    (source: 'touch' | 'pointer', clientX: number, clientY: number, pointerId: number | null, target: EventTarget | null) => {
      if (activeDeckRef.current.length <= 1) return;
      const el = target as HTMLElement | null;
      if (el?.closest('button, a, input, textarea, [data-no-swipe]')) return;
      gestureRef.current = {
        active: true,
        source,
        pointerId,
        startX: clientX,
        startY: clientY,
        lastX: clientX,
        lastY: clientY,
        startTime: performance.now(),
        moved: false,
      };
    },
    []
  );

  const updateGesture = useCallback(
    (source: 'touch' | 'pointer', clientX: number, clientY: number, pointerId: number | null) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== source) return;
      if (source === 'pointer' && g.pointerId !== pointerId) return;

      g.lastX = clientX;
      g.lastY = clientY;
      const dx = clientX - g.startX;
      const dy = clientY - g.startY;
      const distance = Math.hypot(dx, dy);

      if (distance > SWIPE_VISUAL_THRESHOLD_PX) {
        g.moved = true;
        dragX.set(dx * 0.85);
        dragY.set(dy * 0.45);
      }
    },
    [dragX, dragY]
  );

  const finishGesture = useCallback(
    (source: 'touch' | 'pointer', clientX: number, clientY: number, pointerId: number | null, cancelled: boolean) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== source) return;
      if (source === 'pointer' && g.pointerId !== pointerId) return;

      const endX = Number.isFinite(clientX) ? clientX : g.lastX;
      const endY = Number.isFinite(clientY) ? clientY : g.lastY;
      const dx = endX - g.startX;
      const dy = endY - g.startY;
      const elapsedMs = performance.now() - g.startTime;
      const exceededTap = isSwipeMovement(dx, dy) || g.moved;

      g.active = false;
      g.source = null;
      g.pointerId = null;

      if (exceededTap) {
        markDidSwipeTemporarily();
      }

      springCardBack();

      if (cancelled) return;

      const swipeAction = resolveSwipeGesture(dx, dy, elapsedMs);
      if (swipeAction === 'next') {
        clearRevealTimer();
        stepDeck(1);
      } else if (swipeAction === 'prev') {
        clearRevealTimer();
        stepDeck(-1);
      }
    },
    [clearRevealTimer, markDidSwipeTemporarily, springCardBack, stepDeck]
  );

  // Non-passive touchmove guard on the swipe stage prevents iOS/Android pull-to-refresh & bounce panning
  useEffect(() => {
    const node = swipeStageRef.current;
    if (!node) return;
    const handleNativeTouchMove = (e: TouchEvent) => {
      if (!gestureRef.current.active || gestureRef.current.source !== 'touch') return;
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    node.addEventListener('touchmove', handleNativeTouchMove, { passive: false });
    return () => {
      node.removeEventListener('touchmove', handleNativeTouchMove);
    };
  }, []);

  // Desktop keyboard navigation (Left/Right/Up/Down arrows)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        stepDeck(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        stepDeck(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepDeck]);

  const handleOpenReel = useCallback(
    async (bite: KnowledgeBite) => {
      unlockSharedAudio();
      const targetSlug = bite.reelSlug || bite.reelId;
      const existing = feedItems.find(
        (item) => matchesReelSlug(item, targetSlug) || matchesReelSlug(item, bite.reelId)
      );
      if (existing) {
        openFullscreenReel(existing, [existing], 0, null);
        return;
      }

      setOpeningReelId(bite.reelId);
      try {
        const fetched =
          (await fetchFeedItemById(targetSlug)) ||
          (targetSlug !== bite.reelId ? await fetchFeedItemById(bite.reelId) : null);
        if (fetched) {
          openFullscreenReel(fetched, [fetched], 0, null);
          return;
        }
        onNavigate({ view: 'reel', paperId: targetSlug });
      } catch {
        onNavigate({ view: 'reel', paperId: targetSlug });
      } finally {
        setOpeningReelId(null);
      }
    },
    [feedItems, openFullscreenReel, onNavigate]
  );

  // Pre-rendered 1080×1350 PNG cache keyed by reelId (capped at 10 entries; evictions revoke Object URLs)
  const pngCacheRef = useRef<Map<string, { card: RenderedKnowledgeBiteCard; bodyLen: number }>>(
    new Map()
  );
  const storeCachedCard = useCallback(
    (reelId: string, bodyLen: number, card: RenderedKnowledgeBiteCard) => {
      const cache = pngCacheRef.current;
      const existing = cache.get(reelId);
      if (existing && existing.card.previewUrl !== card.previewUrl) {
        try {
          URL.revokeObjectURL(existing.card.previewUrl);
        } catch {
          // Ignore revoke error
        }
        cache.delete(reelId);
      }
      cache.set(reelId, { card, bodyLen });
      while (cache.size > MAX_PNG_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        if (!oldestKey) break;
        const evicted = cache.get(oldestKey);
        if (evicted) {
          try {
            URL.revokeObjectURL(evicted.card.previewUrl);
          } catch {
            // Ignore revoke error
          }
        }
        cache.delete(oldestKey);
      }
    },
    []
  );

  useEffect(() => {
    const cache = pngCacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        try {
          URL.revokeObjectURL(entry.card.previewUrl);
        } catch {
          // Ignore revoke error
        }
      }
      cache.clear();
    };
  }, []);

  // Background pre-render whenever activeBite changes (or once its full body finishes loading)
  useEffect(() => {
    if (!activeBite || !activeBite.reelId) return;
    const bodyLen = activeBite.body ? activeBite.body.length : 0;
    const existing = pngCacheRef.current.get(activeBite.reelId);
    if (existing && existing.bodyLen === bodyLen && existing.card.blob.size > 1000) {
      // Refresh LRU insertion order
      pngCacheRef.current.delete(activeBite.reelId);
      pngCacheRef.current.set(activeBite.reelId, existing);
      return;
    }

    let cancelled = false;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : CANONICAL_ORIGIN;
    const { biteUrl } = buildKnowledgeBiteShareData(activeBite, origin);

    void renderKnowledgeBiteCardPng(activeBite, biteUrl).then((card) => {
      if (!card) return;
      if (cancelled) {
        try {
          URL.revokeObjectURL(card.previewUrl);
        } catch {
          // Ignore revoke error
        }
        return;
      }
      storeCachedCard(activeBite.reelId, bodyLen, card);
    });

    return () => {
      cancelled = true;
    };
  }, [activeBite, storeCachedCard]);

  const handleShareCurrentBite = useCallback(
    (bite: KnowledgeBite) => {
      const origin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : CANONICAL_ORIGIN;
      const { biteSlug, biteUrl, shareText, filename } = buildKnowledgeBiteShareData(bite, origin);
      const bodyLen = bite.body ? bite.body.length : 0;
      const cached = pngCacheRef.current.get(bite.reelId);

      // Synchronous path: cached PNG ready -> preserves mobile transient user activation!
      if (cached && cached.card.blob.size > 1000 && cached.bodyLen === bodyLen) {
        onShareBite({
          url: biteUrl,
          title: bite.headline,
          text: shareText,
          kind: 'bite',
          biteSlug,
          downloadFilename: cached.card.filename || filename,
          imageFile: cached.card.file,
          imageBlob: cached.card.blob,
          imagePreviewUrl: cached.card.previewUrl,
        });
        return;
      }

      // Cold-tap fallback (e.g., tapped within ~100ms before background pre-render finished):
      // Render fresh PNG and open <ShareBiteModal /> directly so user triggers a fresh gesture.
      void renderKnowledgeBiteCardPng(bite, biteUrl).then((card) => {
        if (card) {
          storeCachedCard(bite.reelId, bodyLen, card);
        }
        onShareBite({
          url: biteUrl,
          title: bite.headline,
          text: shareText,
          kind: 'bite',
          biteSlug,
          downloadFilename: card?.filename || filename,
          imageFile: card?.file,
          imageBlob: card?.blob,
          imagePreviewUrl: card?.previewUrl,
          forceOpenModal: true,
          promptFreshGesture: true,
        });
      });
    },
    [onShareBite, storeCachedCard]
  );

  return (
    <section
      aria-label="Knowledge Box"
      data-testid="knowledge-box-stage"
      data-reveal-phase={revealPhase}
      data-active-bite-id={activeBite?.reelId ?? ''}
      style={{
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
      className="fixed inset-0 z-40 h-[100dvh] w-screen overflow-hidden overscroll-none flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:relative md:z-auto md:min-h-[calc(100dvh-104px)] md:h-auto md:w-full md:overflow-visible md:pt-0 md:pb-0 kb-cosmic-bg text-white select-none"
    >
      {/* Animated cosmic curiosity backdrop (compositor-only, reduced-motion safe) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#4F46E5]/30 blur-3xl kb-nebula-drift" />
        <div className="pointer-events-none absolute -bottom-28 -right-24 w-96 h-96 rounded-full bg-[#06B6D4]/22 blur-3xl kb-nebula-drift-alt" />
        <div className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 w-[540px] h-[540px] rounded-full bg-[#6366F1]/10 blur-3xl" />
        {COSMIC_STARS.map((star) => (
          <span
            key={star.id}
            style={{
              left: star.left,
              top: star.top,
              width: `${star.size}px`,
              height: `${star.size}px`,
              animationDelay: star.delay,
              animationDuration: star.duration,
            }}
            className="pointer-events-none absolute rounded-full bg-white/80 kb-star-twinkle"
          />
        ))}
      </div>

      {/* Top HUD: transparent wrapper is pointer-events-none; only interactive Exit button receives events */}
      <div className="pointer-events-none relative z-10 px-4 sm:px-6 pt-2.5 pb-1 md:pt-2.5 md:pb-1 flex items-center justify-between gap-3 shrink-0">
        <div className="pointer-events-none flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-no-swipe="true"
            onClick={(e) => {
              e.stopPropagation();
              onExit();
            }}
            aria-label="Exit Knowledge Box"
            data-testid="kb-mobile-exit-btn"
            className="pointer-events-auto md:hidden min-w-[42px] min-h-[42px] rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-md text-white flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="pointer-events-none flex items-center gap-2.5 min-w-0">
            <KnowledgeBiteIcon size={28} animated={true} />
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white leading-none truncate">
              Knowledge Box
            </h1>
          </div>
        </div>

        {/* Curiosity Score HUD (non-interactive, pointer-events-none) */}
        <motion.div
          key={scorePulseKey}
          initial={scorePulseKey > 0 ? { scale: 1.12 } : false}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          data-testid="curiosity-score-hud"
          className="pointer-events-none px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md flex items-center gap-2 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#FCD34D] shrink-0" aria-hidden="true" />
          <div className="text-right leading-none">
            <div className="text-[10px] text-white/75 whitespace-nowrap">Curiosity Score</div>
            <div className="font-mono text-sm font-bold text-white tabular-nums mt-0.5">
              {curiosityScore}
            </div>
          </div>
        </motion.div>
      </div>

      {/* Center Single-Bite Unified Swipe Stage */}
      <div
        ref={swipeStageRef}
        data-testid="kb-swipe-stage"
        style={NO_SELECT_TOUCH_STYLE}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          beginGesture('touch', touch.clientX, touch.clientY, null, e.target);
        }}
        onTouchMove={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          updateGesture('touch', touch.clientX, touch.clientY, null);
        }}
        onTouchEnd={(e) => {
          const touch = e.changedTouches[0];
          finishGesture(
            'touch',
            touch ? touch.clientX : gestureRef.current.lastX,
            touch ? touch.clientY : gestureRef.current.lastY,
            null,
            false
          );
        }}
        onTouchCancel={(e) => {
          const touch = e.changedTouches[0];
          finishGesture(
            'touch',
            touch ? touch.clientX : gestureRef.current.lastX,
            touch ? touch.clientY : gestureRef.current.lastY,
            null,
            true
          );
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch') return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          beginGesture('pointer', e.clientX, e.clientY, e.pointerId, e.target);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          updateGesture('pointer', e.clientX, e.clientY, e.pointerId);
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          finishGesture('pointer', e.clientX, e.clientY, e.pointerId, false);
        }}
        onPointerCancel={(e) => {
          if (e.pointerType === 'touch') return;
          finishGesture('pointer', e.clientX, e.clientY, e.pointerId, true);
        }}
        className="flex-1 min-h-0 flex items-center justify-center px-3.5 sm:px-4 py-1.5 md:py-2 relative z-10 overscroll-none select-none"
      >
        {loading ? (
          <div
            data-testid="kb-loading-card"
            className="w-full max-w-[460px] h-[340px] sm:h-[400px] rounded-[28px] bg-white/[0.06] border border-white/12 p-8 flex flex-col items-center justify-center gap-4"
          >
            <KnowledgeBiteIcon size={56} animated={true} />
            <p className="text-sm text-white/65">Shuffling your curiosity deck...</p>
          </div>
        ) : !activeBite ? (
          <div
            data-testid="kb-empty-state"
            className="w-full max-w-[460px] rounded-[28px] bg-[#141838]/85 border border-white/14 backdrop-blur-md p-8 sm:p-10 text-center flex flex-col items-center gap-4 shadow-2xl"
          >
            <KnowledgeBiteIcon size={64} animated={true} />
            <h2 className="font-display text-2xl font-bold text-white [text-wrap:balance]">
              Knowledge Bites are warming up
            </h2>
            <p className="text-sm text-white/70 max-w-sm leading-relaxed">
              Every newly published research reel automatically drops a bite-sized discovery here through our automated bot.
            </p>
            <a
              href="/feed"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'feed' });
                }
              }}
              className="mt-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-2xl bg-white text-[#10142C] text-sm font-bold hover:bg-[#F7F4ED] transition-colors"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>Watch Research Reels</span>
            </a>
          </div>
        ) : (
          <div className="w-full max-w-[480px] md:max-w-3xl lg:max-w-4xl h-full md:h-auto flex items-center justify-center gap-3 md:gap-5 relative">
            {/* Desktop Previous button */}
            {deck.length > 1 && (
              <button
                type="button"
                data-no-swipe="true"
                onClick={(e) => {
                  e.stopPropagation();
                  stepDeck(-1);
                }}
                aria-label="Previous Knowledge Bite"
                className="hidden md:flex min-w-[46px] min-h-[46px] rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white/90 hover:text-white items-center justify-center transition-colors shrink-0"
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            <div className="flex-1 min-w-0 h-full md:h-auto flex items-center justify-center relative">
              <AnimatePresence mode="wait" custom={direction} initial={false}>
                <motion.div
                  key={activeBite.reelId}
                  custom={direction}
                  variants={revealCardVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  style={{ x: dragX, y: dragY, rotate: dragRotate }}
                  className="w-full max-w-[480px] md:max-w-xl lg:max-w-2xl max-h-full md:max-h-none flex flex-col justify-center"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {revealPhase === 'intro' ? (
                      <BiteTypeRevealCard
                        key="phase-intro"
                        bite={activeBite}
                        shouldBlockClick={shouldBlockClick}
                        onSkip={handleSkipReveal}
                      />
                    ) : (
                      <SwipeableBiteCard
                        key="phase-card"
                        bite={activeBite}
                        openingReel={openingReelId === activeBite.reelId}
                        shouldBlockClick={shouldBlockClick}
                        onOpenReel={(b) => void handleOpenReel(b)}
                        onShare={handleShareCurrentBite}
                      />
                    )}
                  </AnimatePresence>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Desktop Next button */}
            {deck.length > 1 && (
              <button
                type="button"
                data-no-swipe="true"
                onClick={(e) => {
                  e.stopPropagation();
                  stepDeck(1);
                }}
                aria-label="Next Knowledge Bite"
                className="hidden md:flex min-w-[46px] min-h-[46px] rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white/90 hover:text-white items-center justify-center transition-colors shrink-0"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Deck Bar: pointer-events-none wrapper, only Surprise Me button is interactive */}
      <div className="pointer-events-none relative z-10 px-4 pt-1 pb-3 sm:pb-4 md:pt-2 md:pb-3.5 flex flex-col items-center justify-center gap-1 shrink-0">
        <AnimatePresence>
          {activeBite && deck.length > 1 && !hasSwipedOnce && (
            <motion.p
              key="swipe-hint"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24 }}
              data-testid="kb-swipe-hint"
              className="pointer-events-none text-[11px] text-white/55 tracking-wide"
            >
              Swipe in any direction for another bite
            </motion.p>
          )}
        </AnimatePresence>
        <button
          type="button"
          data-no-swipe="true"
          onClick={(e) => {
            e.stopPropagation();
            void handleSurpriseMe();
          }}
          disabled={deck.length <= 1}
          data-testid="kb-surprise-me-btn"
          className="pointer-events-auto inline-flex items-center justify-center gap-2.5 min-h-[46px] sm:min-h-[50px] px-7 rounded-2xl bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#0891B2] text-white text-sm sm:text-base font-bold shadow-[0_0_28px_rgba(99,102,241,0.52)] hover:brightness-110 active:scale-[0.97] transition-all disabled:opacity-45 disabled:shadow-none whitespace-nowrap"
        >
          <Sparkles className="w-4.5 h-4.5 text-[#FEF08A] kb-spark-pulse shrink-0" aria-hidden="true" />
          <span>Surprise Me</span>
        </button>
      </div>
    </section>
  );
};
