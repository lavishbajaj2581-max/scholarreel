import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Play,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import type { AppRoute, FeedItem, KnowledgeBite } from '../types/scholar';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchFeedItemById,
  fetchKnowledgeBiteById,
  fetchKnowledgeBitesInitialBatch,
  fetchKnowledgeBitesNextBatchCursor,
  fetchUserCuriosityState,
  saveUserCuriosityState,
} from '../lib/firebase';
import {
  BITE_THEME_PALETTES,
  BITE_TYPE_LABELS,
  buildBiteSlug,
  buildKnowledgeBiteShareText,
  buildNextBatchFromPool,
  formatBiteTypeAnnouncement,
  KNOWLEDGE_BITE_BATCH_SIZE,
  pickSurpriseBiteIndex,
  prioritizeUnseenAndShuffle,
  readLocalCuriosityState,
  renderKnowledgeBiteCanvasDataUrl,
  resolveBiteBySlug,
  shouldPreloadNextBatch,
  shuffleDeck,
  writeLocalCuriosityState,
} from '../lib/knowledgeBites';
import { CANONICAL_ORIGIN, isPlainLeftClick, matchesReelSlug } from '../lib/seo';
import { unlockSharedAudio } from '../lib/ttsEngine';
import { useReelPlayer } from './ReelPlayerContext';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

const REVEAL_INTRO_DURATION_MS = 1750;

interface KnowledgeBoxViewProps {
  feedItems: FeedItem[];
  initialBiteSlug?: string;
  onNavigate: (route: AppRoute) => void;
  onExit: () => void;
  onShareBite: (payload: { url: string; title: string; text: string }) => void;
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

const SWIPE_OFFSET_THRESHOLD = 90;
const SWIPE_VELOCITY_THRESHOLD = 460;

const revealCardVariants = {
  enter: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? 72 : -72,
    opacity: 0,
    scale: 0.96,
    rotateY: direction >= 0 ? -8 : 8,
  }),
  center: {
    x: 0,
    opacity: 1,
    scale: 1,
    rotateY: 0,
    transition: {
      duration: 0.6,
      ease: [0.22, 1, 0.36, 1] as const,
    },
  },
  exit: (direction: number) => ({
    x: direction === 0 ? 0 : direction > 0 ? -240 : 240,
    opacity: 0,
    scale: 0.94,
    rotate: direction === 0 ? 0 : direction > 0 ? -6 : 6,
    transition: {
      duration: 0.32,
      ease: [0.32, 0.72, 0, 1] as const,
    },
  }),
};

interface BiteTypeRevealCardProps {
  bite: KnowledgeBite;
  direction: number;
  onSkip: () => void;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
}

const BiteTypeRevealCard: React.FC<BiteTypeRevealCardProps> = ({
  bite,
  direction,
  onSkip,
  onSwipeNext,
  onSwipePrev,
}) => {
  const dragX = useMotionValue(0);
  const didDragRef = useRef(false);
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
      key={`intro-${bite.reelId}`}
      custom={direction}
      initial={{ opacity: 0, scale: 0.92, x: direction === 0 ? 0 : direction > 0 ? 64 : -64 }}
      animate={{
        opacity: 1,
        scale: 1,
        x: 0,
        transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] },
      }}
      exit={{
        opacity: 0,
        scale: 1.04,
        transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
      }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.85}
      onDragStart={() => {
        didDragRef.current = true;
      }}
      onDragEnd={(_e, info) => {
        if (info.offset.x < -SWIPE_OFFSET_THRESHOLD || info.velocity.x < -SWIPE_VELOCITY_THRESHOLD) {
          onSwipeNext();
        } else if (info.offset.x > SWIPE_OFFSET_THRESHOLD || info.velocity.x > SWIPE_VELOCITY_THRESHOLD) {
          onSwipePrev();
        }
        window.setTimeout(() => {
          didDragRef.current = false;
        }, 80);
      }}
      onClick={() => {
        if (didDragRef.current) return;
        onSkip();
      }}
      style={{ x: dragX, touchAction: 'none' }}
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
      className="w-full max-w-[460px] sm:max-w-[500px] min-h-[340px] sm:min-h-[390px] rounded-[28px] bg-[#141838]/95 backdrop-blur-xl border border-white/20 shadow-[0_32px_84px_-16px_rgba(4,6,20,0.9)] p-8 flex flex-col items-center justify-center text-center gap-5 relative overflow-hidden cursor-pointer select-none"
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
      <div className="relative flex items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute w-24 h-24 rounded-full border-2 kb-reveal-ripple"
          style={{ borderColor: accentText }}
        />
        <span
          aria-hidden="true"
          className="absolute w-20 h-20 rounded-full kb-reveal-ripple"
          style={{
            background: `radial-gradient(circle, ${palette.gradientFrom}55 0%, transparent 70%)`,
            animationDelay: '0.16s',
          }}
        />
        <motion.div
          initial={{ scale: 0.72, rotate: -10, opacity: 0 }}
          animate={{ scale: [0.72, 1.06, 1], rotate: [-10, 4, 0], opacity: 1 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="relative"
        >
          <KnowledgeBiteIcon size={72} animated={true} />
        </motion.div>
      </div>

      {/* Kinetic Bite Type Announcement (zero headline/body spoiler) */}
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.12, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative space-y-2.5"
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
        className="relative text-[11px] font-medium tracking-wide text-white/60"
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
  direction: number;
  copied: boolean;
  openingReel: boolean;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
  onOpenReel: (bite: KnowledgeBite) => void;
  onCopy: (bite: KnowledgeBite) => void;
  onDownload: (bite: KnowledgeBite) => void;
  onShare: (bite: KnowledgeBite) => void;
}

const SwipeableBiteCard: React.FC<SwipeableBiteCardProps> = ({
  bite,
  direction,
  copied,
  openingReel,
  onSwipeNext,
  onSwipePrev,
  onOpenReel,
  onCopy,
  onDownload,
  onShare,
}) => {
  const dragX = useMotionValue(0);
  const dragRotate = useTransform(dragX, [-260, 0, 260], [-10, 0, 10]);
  const didDragRef = useRef(false);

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
            : '#A5B4FC';

  const handleDragStart = () => {
    didDragRef.current = true;
  };

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    const { offset, velocity } = info;
    if (offset.x < -SWIPE_OFFSET_THRESHOLD || velocity.x < -SWIPE_VELOCITY_THRESHOLD) {
      onSwipeNext();
    } else if (offset.x > SWIPE_OFFSET_THRESHOLD || velocity.x > SWIPE_VELOCITY_THRESHOLD) {
      onSwipePrev();
    }
    window.setTimeout(() => {
      didDragRef.current = false;
    }, 80);
  };

  return (
    <motion.article
      key={bite.reelId}
      custom={direction}
      variants={revealCardVariants}
      initial="enter"
      animate="center"
      exit="exit"
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.85}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      style={{ x: dragX, rotate: dragRotate, touchAction: 'none', transformPerspective: 1100 }}
      whileDrag={{ cursor: 'grabbing', scale: 1.015 }}
      onClick={() => {
        if (didDragRef.current) return;
        onOpenReel(bite);
      }}
      data-testid="active-knowledge-bite-card"
      data-bite-id={bite.reelId}
      aria-label={`Knowledge Bite: ${bite.headline}`}
      className="w-full max-w-[460px] sm:max-w-[500px] max-h-full rounded-[28px] bg-[#141838]/92 backdrop-blur-md border border-white/15 shadow-[0_28px_72px_-16px_rgba(4,6,20,0.85)] p-6 sm:p-8 flex flex-col justify-between gap-5 relative overflow-hidden cursor-grab active:cursor-grabbing select-none"
    >
      {/* Accent ambient inner wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -right-20 w-60 h-60 rounded-full blur-3xl opacity-35"
        style={{ background: palette.gradientFrom }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-16 w-52 h-52 rounded-full blur-3xl opacity-20"
        style={{ background: palette.gradientTo }}
      />

      {/* Top kicker metadata (clean unboxed text with safe truncation so icon never collides) */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex flex-col gap-1.5 text-xs text-white/65 min-w-0"
      >
        <div className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <KnowledgeBiteIcon size={24} animated={false} />
            <span
              className="font-semibold tracking-wide whitespace-nowrap"
              style={{ color: darkLabelColor }}
            >
              {bite.badgeLabel || BITE_TYPE_LABELS[bite.biteType]}
            </span>
          </div>
          {bite.year && (
            <span className="shrink-0 text-white/55 font-mono tabular-nums">
              {bite.year}
            </span>
          )}
        </div>
        {bite.field && (
          <div className="text-[11px] text-white/55 truncate pl-8">
            {bite.field}
          </div>
        )}
      </motion.div>

      {/* Main content */}
      <div className="relative flex-1 min-h-0 flex flex-col justify-center gap-3.5 overflow-y-auto no-scrollbar">
        <motion.h2
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="font-display text-2xl sm:text-[1.95rem] font-bold leading-[1.18] tracking-tight text-white [text-wrap:balance]"
        >
          {bite.headline}
        </motion.h2>

        {bite.statHighlight && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.22, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="font-mono text-lg sm:text-xl font-bold text-[#FCD34D] tabular-nums tracking-tight"
          >
            {bite.statHighlight}
          </motion.div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.32, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3"
        >
          <p className="text-sm sm:text-[15px] text-white/82 leading-relaxed">
            {bite.body || 'Tap to open the full animated research reel and explore how this finding works.'}
          </p>

          {bite.paperTitle && (
            <p className="text-xs text-white/50 pt-1 line-clamp-2">
              Source: {bite.paperTitle}
            </p>
          )}
        </motion.div>
      </div>

      {/* Bottom card actions */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.42, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex items-center justify-between gap-2 pt-3 border-t border-white/12 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onOpenReel(bite)}
          disabled={openingReel}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 sm:px-5 rounded-2xl bg-white text-[#10142C] text-xs sm:text-sm font-bold hover:bg-[#F7F4ED] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-70"
        >
          {openingReel ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="w-4 h-4 fill-current shrink-0" aria-hidden="true" />
          )}
          <span>{openingReel ? 'Opening...' : 'Watch Full Reel'}</span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onCopy(bite)}
            aria-label={`Copy ${bite.headline}`}
            className="min-w-[44px] min-h-[44px] rounded-xl text-white/70 hover:text-white hover:bg-white/12 flex items-center justify-center transition-colors"
          >
            {copied ? (
              <Check className="w-4 h-4 text-[#34D399]" aria-hidden="true" />
            ) : (
              <Copy className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onDownload(bite)}
            aria-label={`Save PNG card for ${bite.headline}`}
            className="min-w-[44px] min-h-[44px] rounded-xl text-white/70 hover:text-white hover:bg-white/12 flex items-center justify-center transition-colors"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onShare(bite)}
            aria-label={`Share ${bite.headline}`}
            className="min-w-[44px] min-h-[44px] rounded-xl text-white/70 hover:text-white hover:bg-white/12 flex items-center justify-center transition-colors"
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </motion.div>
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
  const { currentUser } = useAuth();
  const { openFullscreenReel } = useReelPlayer();

  const [deck, setDeck] = useState<KnowledgeBite[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const [revealPhase, setRevealPhase] = useState<'intro' | 'card'>('intro');
  const [hasSwipedOnce, setHasSwipedOnce] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openingReelId, setOpeningReelId] = useState<string | null>(null);
  const [scorePulseKey, setScorePulseKey] = useState(0);
  const revealTimerRef = useRef<number | null>(null);

  const [curiosityScore, setCuriosityScore] = useState<number>(
    () => readLocalCuriosityState().score
  );
  const [seenIds, setSeenIds] = useState<string[]>(
    () => readLocalCuriosityState().seenIds
  );

  const seenSet = useMemo(() => new Set(seenIds), [seenIds]);
  const seenIdsRef = useRef<string[]>(seenIds);
  seenIdsRef.current = seenIds;
  const saveTimerRef = useRef<number | null>(null);
  const hydratedUidRef = useRef<string | null>(null);

  // 10-bite batching & background preload refs (lightweight, zero extra re-renders)
  const sourceRef = useRef<'catalog' | 'firestore'>('firestore');
  const fullPoolRef = useRef<KnowledgeBite[]>([]);
  const remainingCatalogPoolRef = useRef<KnowledgeBite[]>([]);
  const preloadedBatchRef = useRef<KnowledgeBite[]>([]);
  const lastCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasMoreFirestoreRef = useRef<boolean>(false);
  const orderedByCreatedAtRef = useRef<boolean>(true);
  const isFetchingNextBatchRef = useRef<boolean>(false);
  const seenInBatchRef = useRef<Set<string>>(new Set());
  const deckRef = useRef<KnowledgeBite[]>(deck);
  deckRef.current = deck;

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

  // Helper: silently preload the next 10 bites in the background (with concurrency guard + endless loop safety)
  const preloadNextBatch = useCallback(async (currentBatchIds: ReadonlySet<string>) => {
    if (isFetchingNextBatchRef.current || preloadedBatchRef.current.length > 0) return;
    isFetchingNextBatchRef.current = true;
    try {
      const globalSeen = new Set(seenIdsRef.current);

      if (sourceRef.current === 'catalog') {
        const { batch, nextRemainingPool } = buildNextBatchFromPool(
          remainingCatalogPoolRef.current,
          fullPoolRef.current,
          currentBatchIds,
          KNOWLEDGE_BITE_BATCH_SIZE
        );
        remainingCatalogPoolRef.current = nextRemainingPool;
        preloadedBatchRef.current = prioritizeUnseenAndShuffle(batch, globalSeen);
        return;
      }

      // Firestore cursor fallback path (strict limit(10) + startAfter(lastVisible))
      if (hasMoreFirestoreRef.current && lastCursorRef.current) {
        const nextPage = await fetchKnowledgeBitesNextBatchCursor(
          lastCursorRef.current,
          KNOWLEDGE_BITE_BATCH_SIZE,
          orderedByCreatedAtRef.current
        );
        lastCursorRef.current = nextPage.lastCursor;
        hasMoreFirestoreRef.current = nextPage.hasMore;

        if (nextPage.items.length > 0) {
          const byId = new Map(fullPoolRef.current.map((b) => [b.reelId, b]));
          for (const item of nextPage.items) byId.set(item.reelId, item);
          fullPoolRef.current = Array.from(byId.values());

          const fresh = prioritizeUnseenAndShuffle(
            nextPage.items.filter((b) => !currentBatchIds.has(b.reelId)),
            globalSeen
          );
          if (fresh.length > 0) {
            preloadedBatchRef.current = fresh.slice(0, KNOWLEDGE_BITE_BATCH_SIZE);
            return;
          }
        }
      }

      // Endless loop safety: reshuffle full collected pool when DB cursor finishes
      if (fullPoolRef.current.length > 0) {
        const { batch } = buildNextBatchFromPool(
          [],
          fullPoolRef.current,
          currentBatchIds,
          KNOWLEDGE_BITE_BATCH_SIZE
        );
        preloadedBatchRef.current = prioritizeUnseenAndShuffle(batch, globalSeen);
      }
    } finally {
      isFetchingNextBatchRef.current = false;
    }
  }, []);

  const startRevealIntro = useCallback(() => {
    if (revealTimerRef.current) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    setRevealPhase('intro');
    revealTimerRef.current = window.setTimeout(() => {
      setRevealPhase('card');
      revealTimerRef.current = null;
    }, REVEAL_INTRO_DURATION_MS);
  }, []);

  // Load ONLY the first 10 bites initially (putting direct permalink bite FIRST when present)
  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchKnowledgeBitesInitialBatch(KNOWLEDGE_BITE_BATCH_SIZE)
      .then(async (res) => {
        if (!active) return;
        const globalSeen = new Set(seenIdsRef.current);
        sourceRef.current = res.source;
        fullPoolRef.current = res.items;
        lastCursorRef.current = res.lastCursor;
        hasMoreFirestoreRef.current = res.hasMore;
        orderedByCreatedAtRef.current = res.orderedByCreatedAt;
        preloadedBatchRef.current = [];
        seenInBatchRef.current = new Set();

        let targetBite: KnowledgeBite | null = initialBiteSlug
          ? resolveBiteBySlug(res.items, initialBiteSlug)
          : null;

        // If permalink wasn't in the initial 10-bite slice, try a single doc GET by ID
        if (initialBiteSlug && !targetBite) {
          targetBite = await fetchKnowledgeBiteById(initialBiteSlug);
          if (!active) return;
          if (targetBite && !fullPoolRef.current.some((b) => b.reelId === targetBite!.reelId)) {
            fullPoolRef.current = [targetBite, ...fullPoolRef.current];
          }
        }

        const poolWithoutTarget = targetBite
          ? res.items.filter((b) => b.reelId !== targetBite!.reelId)
          : res.items;
        const prioritizedOthers = prioritizeUnseenAndShuffle(poolWithoutTarget, globalSeen);
        const ordered = targetBite ? [targetBite, ...prioritizedOthers] : prioritizedOthers;
        const firstBatch = ordered.slice(0, KNOWLEDGE_BITE_BATCH_SIZE);
        remainingCatalogPoolRef.current =
          res.source === 'catalog' ? ordered.slice(KNOWLEDGE_BITE_BATCH_SIZE) : [];

        if (firstBatch.length > 0) {
          startRevealIntro();
        }
        setDeck(firstBatch);
        setCurrentIndex(0);
        setDirection(0);
      })
      .catch(() => {
        if (active) onNotify('Could not load Knowledge Bites right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialBiteSlug, onNotify, startRevealIntro]);

  // Hydrate Curiosity Score from signed-in user profile (users/{uid}) once
  const signedInUid = currentUser && !currentUser.isAnonymous ? currentUser.uid : null;
  useEffect(() => {
    if (!signedInUid || hydratedUidRef.current === signedInUid) return;
    hydratedUidRef.current = signedInUid;
    let active = true;
    void fetchUserCuriosityState(signedInUid).then((remote) => {
      if (!active || !remote) return;
      setCuriosityScore((localScore) => {
        const merged = Math.max(localScore, remote.score);
        setSeenIds((localSeen) => {
          const mergedSeen = Array.from(new Set([...localSeen, ...remote.seenIds])).slice(-500);
          writeLocalCuriosityState({ score: merged, seenIds: mergedSeen });
          return mergedSeen;
        });
        return merged;
      });
    });
    return () => {
      active = false;
    };
  }, [signedInUid]);

  // Hydrate body if a catalog entry is a compact summary without body text
  const activeBite = deck[currentIndex] ?? null;
  const activeBiteId = activeBite?.reelId ?? '';
  const activeBiteNeedsBody = Boolean(activeBite && !activeBite.body);

  useEffect(() => {
    if (!activeBiteId || !activeBiteNeedsBody) return;
    let active = true;
    void fetchKnowledgeBiteById(activeBiteId).then((full) => {
      if (!active || !full || !full.body) return;
      setDeck((prev) =>
        prev.map((item) => (item.reelId === activeBiteId ? full : item))
      );
      fullPoolRef.current = fullPoolRef.current.map((item) =>
        item.reelId === activeBiteId ? full : item
      );
    });
    return () => {
      active = false;
    };
  }, [activeBiteId, activeBiteNeedsBody]);

  // Track unique bites seen in current 10-bite batch + Curiosity Score + silent background preload at bite 8
  useEffect(() => {
    if (!activeBiteId) return;

    seenInBatchRef.current.add(activeBiteId);
    const currentBatchIds = new Set(deckRef.current.map((b) => b.reelId));
    if (shouldPreloadNextBatch(seenInBatchRef.current.size, deckRef.current.length)) {
      void preloadNextBatch(currentBatchIds);
    }

    if (seenSet.has(activeBiteId)) return;

    const nextSeen = Array.from(new Set([...seenIds, activeBiteId])).slice(-500);
    const nextScore = curiosityScore + 1;
    setSeenIds(nextSeen);
    setCuriosityScore(nextScore);
    setScorePulseKey((k) => k + 1);
    writeLocalCuriosityState({ score: nextScore, seenIds: nextSeen });

    if (signedInUid) {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void saveUserCuriosityState(signedInUid, nextScore, nextSeen);
      }, 1500);
    }
  }, [activeBiteId, curiosityScore, preloadNextBatch, seenIds, seenSet, signedInUid]);

  // Two-stage reveal controller: Phase 1 Type Intro Splash (~600ms) -> Phase 2 full bite card
  useEffect(() => {
    if (!activeBiteId) return;
    if (revealTimerRef.current) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    setRevealPhase('intro');
    revealTimerRef.current = window.setTimeout(() => {
      setRevealPhase('card');
      revealTimerRef.current = null;
    }, REVEAL_INTRO_DURATION_MS);

    return () => {
      if (revealTimerRef.current) {
        window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }
    };
  }, [activeBiteId]);

  const handleSkipReveal = useCallback(() => {
    if (revealTimerRef.current) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    setRevealPhase('card');
  }, []);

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
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    };
  }, []);

  // Seamless swap into the preloaded next 10-bite batch (or instant reshuffle fallback)
  const swapToNextBatch = useCallback(
    (delta: 1 | -1) => {
      const currentBatchIds = new Set(deckRef.current.map((b) => b.reelId));
      let nextBatch = preloadedBatchRef.current;
      preloadedBatchRef.current = [];

      if (nextBatch.length === 0) {
        if (fullPoolRef.current.length === 0) return false;
        const { batch, nextRemainingPool } = buildNextBatchFromPool(
          sourceRef.current === 'catalog' ? remainingCatalogPoolRef.current : [],
          fullPoolRef.current,
          currentBatchIds,
          KNOWLEDGE_BITE_BATCH_SIZE
        );
        if (sourceRef.current === 'catalog') {
          remainingCatalogPoolRef.current = nextRemainingPool;
        }
        nextBatch = prioritizeUnseenAndShuffle(batch, new Set(seenIdsRef.current));
      }

      if (nextBatch.length === 0) return false;

      // Avoid landing on the exact same bite right away when possible
      const currentId = deckRef.current[currentIndex]?.reelId;
      if (nextBatch.length > 1 && currentId && nextBatch[0].reelId === currentId) {
        nextBatch = [...nextBatch.slice(1), nextBatch[0]];
      }

      seenInBatchRef.current = new Set([nextBatch[0].reelId]);
      startRevealIntro();
      setDirection(delta);
      setDeck(nextBatch);
      setCurrentIndex(0);
      return true;
    },
    [currentIndex, startRevealIntro]
  );

  const stepDeck = useCallback(
    (delta: 1 | -1) => {
      if (deck.length <= 1) return;
      setHasSwipedOnce(true);

      if (delta === 1 && seenInBatchRef.current.size >= deck.length) {
        if (preloadedBatchRef.current.length > 0 || fullPoolRef.current.length > deck.length) {
          if (swapToNextBatch(1)) return;
        } else {
          // Reshuffle the existing pool seamlessly for endless looping
          const reshuffled = shuffleDeck(deck);
          const curId = deck[currentIndex]?.reelId;
          const ordered =
            reshuffled.length > 1 && curId && reshuffled[0].reelId === curId
              ? [...reshuffled.slice(1), reshuffled[0]]
              : reshuffled;
          seenInBatchRef.current = new Set([ordered[0].reelId]);
          startRevealIntro();
          setDirection(1);
          setDeck(ordered);
          setCurrentIndex(0);
          return;
        }
      }

      startRevealIntro();
      setDirection(delta);
      setCurrentIndex((prev) => (prev + delta + deck.length) % deck.length);
    },
    [currentIndex, deck, startRevealIntro, swapToNextBatch]
  );

  const handleSurpriseMe = useCallback(() => {
    if (deck.length === 0) return;
    setHasSwipedOnce(true);

    const unseenInCurrent = deck.some(
      (b, idx) => idx !== currentIndex && !seenInBatchRef.current.has(b.reelId)
    );
    if (!unseenInCurrent) {
      if (preloadedBatchRef.current.length > 0 || fullPoolRef.current.length > deck.length) {
        if (swapToNextBatch(1)) return;
      }
      // Endless loop fallback when pool === current batch size
      if (deck.length > 1) {
        const nextIdx = pickSurpriseBiteIndex(deck, currentIndex, new Set());
        seenInBatchRef.current = new Set([deck[nextIdx].reelId]);
        startRevealIntro();
        setDirection(nextIdx > currentIndex ? 1 : -1);
        setCurrentIndex(nextIdx);
      }
      return;
    }

    const nextIdx = pickSurpriseBiteIndex(deck, currentIndex, seenInBatchRef.current);
    if (nextIdx === -1 || nextIdx === currentIndex) return;
    startRevealIntro();
    setDirection(nextIdx > currentIndex ? 1 : -1);
    setCurrentIndex(nextIdx);
  }, [currentIndex, deck, startRevealIntro, swapToNextBatch]);

  // Desktop keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight') {
        stepDeck(1);
      } else if (e.key === 'ArrowLeft') {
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

  const handleCopyBite = useCallback(
    async (bite: KnowledgeBite) => {
      const payload = buildKnowledgeBiteShareText(bite, window.location.origin);
      const copyText = `${payload.text}\n${payload.url}`;
      try {
        await navigator.clipboard.writeText(copyText);
      } catch {
        // Ignore clipboard errors in restricted sandboxes
      }
      setCopiedId(bite.reelId);
      onNotify('Knowledge Bite copied.');
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === bite.reelId ? null : cur));
      }, 1800);
    },
    [onNotify]
  );

  const handleDownloadCard = useCallback(
    (bite: KnowledgeBite) => {
      const dataUrl = renderKnowledgeBiteCanvasDataUrl(bite);
      if (!dataUrl) {
        onNotify('Image export is not available in this browser.');
        return;
      }
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `scholarreel-bite-${bite.reelSlug || bite.reelId}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      onNotify('Saved Knowledge Bite image.');
    },
    [onNotify]
  );

  const handleShareCurrentBite = useCallback(
    (bite: KnowledgeBite) => {
      onShareBite(buildKnowledgeBiteShareText(bite, window.location.origin));
    },
    [onShareBite]
  );

  return (
    <section
      aria-label="Knowledge Box"
      data-testid="knowledge-box-stage"
      className="fixed inset-0 z-40 h-[100dvh] w-screen overflow-hidden overscroll-none flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:static md:z-auto md:h-[calc(100dvh-104px)] md:w-full md:pt-0 md:pb-0 kb-cosmic-bg text-white select-none"
    >
      {/* Animated cosmic curiosity backdrop (compositor-only, reduced-motion safe) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#4F46E5]/30 blur-3xl kb-nebula-drift" />
        <div className="absolute -bottom-28 -right-24 w-96 h-96 rounded-full bg-[#06B6D4]/22 blur-3xl kb-nebula-drift-alt" />
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[540px] h-[540px] rounded-full bg-[#6366F1]/10 blur-3xl" />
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
            className="absolute rounded-full bg-white/80 kb-star-twinkle"
          />
        ))}
      </div>

      {/* Top HUD: Mobile Exit (←) + Knowledge Box Identity + Curiosity Score */}
      <div className="relative z-10 px-4 sm:px-6 pt-3 pb-2 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit Knowledge Box"
            data-testid="kb-mobile-exit-btn"
            className="md:hidden min-w-[44px] min-h-[44px] rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-md text-white flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <KnowledgeBiteIcon size={30} animated={true} />
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white leading-none truncate">
              Knowledge Box
            </h1>
          </div>
        </div>

        {/* Curiosity Score HUD */}
        <motion.div
          key={scorePulseKey}
          initial={scorePulseKey > 0 ? { scale: 1.12 } : false}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          data-testid="curiosity-score-hud"
          className="px-3.5 py-2 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md flex items-center gap-2 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#FCD34D] shrink-0" aria-hidden="true" />
          <div className="text-right leading-none">
            <div className="text-[10px] text-white/60 whitespace-nowrap">Curiosity Score</div>
            <div className="font-mono text-sm font-bold text-white tabular-nums mt-0.5">
              {curiosityScore}
            </div>
          </div>
        </motion.div>
      </div>

      {/* Center Single-Bite Swipe Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-4 py-2 relative z-10">
        {loading ? (
          <div
            data-testid="kb-loading-card"
            className="w-full max-w-[460px] h-[380px] sm:h-[420px] rounded-[28px] bg-white/[0.06] border border-white/12 p-8 flex flex-col items-center justify-center gap-4"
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
          <div className="w-full max-w-[660px] h-full flex items-center justify-center gap-4 relative">
            {/* Desktop Previous button */}
            {deck.length > 1 && (
              <button
                type="button"
                onClick={() => stepDeck(-1)}
                aria-label="Previous Knowledge Bite"
                className="hidden md:flex min-w-[46px] min-h-[46px] rounded-full bg-white/8 hover:bg-white/18 border border-white/15 text-white/80 hover:text-white items-center justify-center transition-colors shrink-0"
              >
                <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            <div className="flex-1 min-w-0 h-full flex items-center justify-center relative">
              <AnimatePresence mode="wait" custom={direction} initial={false}>
                {revealPhase === 'intro' ? (
                  <BiteTypeRevealCard
                    key={`intro-${activeBite.reelId}`}
                    bite={activeBite}
                    direction={direction}
                    onSkip={handleSkipReveal}
                    onSwipeNext={() => stepDeck(1)}
                    onSwipePrev={() => stepDeck(-1)}
                  />
                ) : (
                  <SwipeableBiteCard
                    key={`card-${activeBite.reelId}`}
                    bite={activeBite}
                    direction={direction}
                    copied={copiedId === activeBite.reelId}
                    openingReel={openingReelId === activeBite.reelId}
                    onSwipeNext={() => stepDeck(1)}
                    onSwipePrev={() => stepDeck(-1)}
                    onOpenReel={(b) => void handleOpenReel(b)}
                    onCopy={(b) => void handleCopyBite(b)}
                    onDownload={handleDownloadCard}
                    onShare={handleShareCurrentBite}
                  />
                )}
              </AnimatePresence>
            </div>

            {/* Desktop Next button */}
            {deck.length > 1 && (
              <button
                type="button"
                onClick={() => stepDeck(1)}
                aria-label="Next Knowledge Bite"
                className="hidden md:flex min-w-[46px] min-h-[46px] rounded-full bg-white/8 hover:bg-white/18 border border-white/15 text-white/80 hover:text-white items-center justify-center transition-colors shrink-0"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Deck Bar: Strictly ONE deck-action button ("Surprise Me") + temporary first-time swipe hint */}
      <div className="relative z-10 px-4 pt-2 pb-5 sm:pb-6 flex flex-col items-center justify-center gap-2 shrink-0">
        <AnimatePresence>
          {activeBite && deck.length > 1 && !hasSwipedOnce && (
            <motion.p
              key="swipe-hint"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24 }}
              data-testid="kb-swipe-hint"
              className="text-[11px] text-white/55 tracking-wide"
            >
              Swipe left or right for another bite
            </motion.p>
          )}
        </AnimatePresence>
        <button
          type="button"
          onClick={handleSurpriseMe}
          disabled={deck.length <= 1}
          data-testid="kb-surprise-me-btn"
          className="inline-flex items-center justify-center gap-2.5 min-h-[50px] px-7 rounded-2xl bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#0891B2] text-white text-sm sm:text-base font-bold shadow-[0_0_28px_rgba(99,102,241,0.52)] hover:brightness-110 active:scale-[0.97] transition-all disabled:opacity-45 disabled:shadow-none whitespace-nowrap"
        >
          <Sparkles className="w-4.5 h-4.5 text-[#FEF08A] kb-spark-pulse shrink-0" aria-hidden="true" />
          <span>Surprise Me</span>
        </button>
      </div>
    </section>
  );
};
