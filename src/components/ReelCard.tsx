import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Bookmark, BookOpen, Check, Copy, Heart, MessageCircle, Play, Quote, ShieldCheck, Share2 } from 'lucide-react';
import type { FeedItem } from '../types/scholar';
import { getDomainTheme } from '../lib/domainThemes';
import { formatApaCitation, formatDuration } from '../lib/reelLogic';
import { getReelSeoSlug, isPlainLeftClick } from '../lib/seo';
import { unlockSharedAudio } from '../lib/ttsEngine';
import { warmAudio } from '../utils/audioCache';
import { getDisplayEngagementCounts, resolveReelDocId } from '../lib/engagement';
import { useAuth } from '../contexts/AuthContext';
import { useReelPlayer } from './ReelPlayerContext';

interface ReelCardProps {
  item: FeedItem;
  contextList?: FeedItem[];
  index?: number;
  variant?: 'compact' | 'grid' | 'feed';
  isLiked: boolean;
  isSaved: boolean;
  onToggleLike: (paperId: string) => void;
  onToggleSave: (paperId: string) => void;
  onShareLink: (item: FeedItem) => void;
  onNotify: (msg: string) => void;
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

export const ReelCard: React.FC<ReelCardProps> = ({
  item,
  contextList = [item],
  index = 0,
  isLiked,
  isSaved,
  onToggleLike,
  onToggleSave,
  onShareLink,
  onNotify,
}) => {
  const { openFullscreenReel, engagementOverrides } = useReelPlayer();
  const { currentUser, openSignInModal } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);
  const { paper, reel } = item;
  const reelDocId = resolveReelDocId(item);
  const theme = getDomainTheme(paper.field || paper.domain);
  const { likeCount, saveCount, commentCount } = getDisplayEngagementCounts(
    reel,
    engagementOverrides,
    reelDocId
  );

  const [citeOpen, setCiteOpen] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ like: number; save: number }>({ like: 0, save: 0 });
  const lastTapRef = useRef<number>(0);
  const hoverWarmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverWarmTimerRef.current !== null) {
        window.clearTimeout(hoverWarmTimerRef.current);
        hoverWarmTimerRef.current = null;
      }
    };
  }, []);

  const reelSlug = getReelSeoSlug(paper, reel);
  const reelHref = `/reel/${encodeURIComponent(reelSlug)}`;

  const handlePointerStart = () => {
    // Synchronously unlock the singleton audio element (silent; safe if tap turns into double-tap Like)
    unlockSharedAudio();
    // Free 150-350ms head-start while the user's finger lifts / tap timer runs
    if (reel.audioUrl) {
      void warmAudio(reel.audioUrl, { force: true });
    }
  };

  const handleMouseEnter = () => {
    if (!reel.audioUrl) return;
    if (hoverWarmTimerRef.current !== null) {
      window.clearTimeout(hoverWarmTimerRef.current);
    }
    hoverWarmTimerRef.current = window.setTimeout(() => {
      hoverWarmTimerRef.current = null;
      void warmAudio(reel.audioUrl);
    }, 180);
  };

  const handleMouseLeave = () => {
    if (hoverWarmTimerRef.current !== null) {
      window.clearTimeout(hoverWarmTimerRef.current);
      hoverWarmTimerRef.current = null;
    }
  };

  const handleVisualClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLeftClick(e)) {
      return;
    }
    e.preventDefault();
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      lastTapRef.current = 0;
      if (!isSignedIn) {
        openSignInModal('like');
        return;
      }
      setBursts((b) => ({ ...b, like: b.like + 1 }));
      onToggleLike(reelDocId);
    } else {
      lastTapRef.current = now;
      setTimeout(() => {
        if (lastTapRef.current === now) {
          openFullscreenReel(item, contextList, index);
        }
      }, 270);
    }
  };

  const handleCopyCitation = async (kind: 'bibtex' | 'apa', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // fallback
    }
    setCopiedLabel(kind);
    onNotify(`${kind === 'bibtex' ? 'BibTeX' : 'APA'} citation copied.`);
    setTimeout(() => setCopiedLabel(null), 1600);
  };

  const domainDisplay =
    paper.field && paper.field.toLowerCase() !== paper.domain.toLowerCase()
      ? `${paper.domain} · ${paper.field}`
      : paper.domain;

  return (
    <article
      data-testid="unified-reel-card"
      className="bg-white border border-[#181C3A]/15 rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-3 shadow-xs hover:shadow-md transition-shadow"
    >
      <a
        href={reelHref}
        aria-label={`Play reel for ${paper.title}`}
        onClick={handleVisualClick}
        onPointerDown={handlePointerStart}
        onTouchStart={handlePointerStart}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{ backgroundImage: theme.gradientCss }}
        className="relative group cursor-pointer w-full rounded-2xl p-4 sm:p-5 border border-[#181C3A]/15 flex flex-col justify-between min-h-[170px] overflow-hidden transition-transform active:scale-[0.99] text-left no-underline"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap z-10">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase tracking-wider border-2 -rotate-1 ${
              paper.isPreprint
                ? 'bg-[#FFF1EB] text-[#C2410C] border-[#F97316]/60'
                : 'bg-[#ECFDF5] text-[#065F46] border-[#10B981]/60'
            }`}
          >
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            {paper.isPreprint ? 'Preprint' : 'Peer-Reviewed'}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#181C3A]/75 bg-white/80 px-2 py-0.5 rounded-md">
            <BookOpen className="w-3 h-3" style={{ color: theme.primary }} aria-hidden="true" />
            {formatDuration(reel.totalDurationSec)}
          </span>
        </div>

        <div className="space-y-1.5 z-10 my-2">
          <div className="text-[11px] font-semibold" style={{ color: theme.primary }}>
            {domainDisplay}
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#181C3A] leading-snug line-clamp-2 group-hover:text-[#4F46E5] transition-colors">
            {paper.title}
          </h2>
          <p className="text-xs text-[#181C3A]/80 line-clamp-2 leading-relaxed">
            {reel.hookLine}
          </p>
        </div>

        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/5 transition-colors flex items-center justify-center pointer-events-none">
          <span className="opacity-0 group-hover:opacity-100 transition-opacity px-3 py-1.5 rounded-xl bg-[#181C3A] text-white text-xs font-semibold shadow-lg flex items-center gap-1.5">
            <Play className="w-3.5 h-3.5 fill-white" />
            Tap to Watch Reel
          </span>
        </div>
      </a>

      <div
        role="toolbar"
        aria-label="Card actions"
        className="relative w-full bg-[#F7F4ED]/80 border border-[#181C3A]/12 rounded-2xl px-2 py-1 flex items-center justify-between gap-1 text-[#181C3A]"
        onClick={(e) => e.stopPropagation()}
      >
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={() => {
            if (!isSignedIn) {
              openSignInModal('like');
              return;
            }
            setBursts((b) => ({ ...b, like: b.like + 1 }));
            onToggleLike(reelDocId);
          }}
          aria-label={isLiked ? 'Unlike' : 'Like'}
          className="relative min-h-[38px] px-2 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white transition-colors"
        >
          <MicroBurst activeKey={bursts.like} color="#F43F5E" />
          <Heart className={`w-4 h-4 shrink-0 ${isLiked ? 'fill-[#F43F5E] text-[#F43F5E]' : 'text-[#181C3A]'}`} />
          <span className="font-mono tabular-nums text-[11px]">{likeCount}</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={() => {
            if (!isSignedIn) {
              openSignInModal('save');
              return;
            }
            setBursts((b) => ({ ...b, save: b.save + 1 }));
            onToggleSave(reelDocId);
          }}
          aria-label={isSaved ? 'Unsave' : 'Save'}
          className="relative min-h-[38px] px-2 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white transition-colors"
        >
          <MicroBurst activeKey={bursts.save} color={theme.primary} />
          <Bookmark
            className="w-4 h-4 shrink-0"
            style={{
              color: isSaved ? theme.primary : '#181C3A',
              fill: isSaved ? theme.primary : 'none',
            }}
          />
          <span className="font-mono tabular-nums text-[11px]">{saveCount}</span>
        </motion.button>

        <button
          type="button"
          onClick={() => openFullscreenReel(item, contextList, index, 'chat')}
          aria-label={`Comments (${commentCount})`}
          className="min-h-[38px] px-2 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white transition-colors"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span className="font-mono tabular-nums text-[11px]">{commentCount}</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setCiteOpen((v) => !v)}
            className="min-h-[38px] px-2 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white transition-colors"
          >
            <Quote className="w-4 h-4 shrink-0" />
            <span className="text-[11px]">Cite</span>
          </button>

          {citeOpen && (
            <div
              role="dialog"
              aria-label="Citations"
              className="absolute right-0 bottom-11 z-30 w-44 bg-white border border-[#181C3A]/20 rounded-2xl p-2 shadow-xl space-y-1"
            >
              <button
                type="button"
                onClick={() => {
                  void handleCopyCitation('bibtex', reel.bibtex);
                  setCiteOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold hover:bg-[#F7F4ED] flex items-center justify-between"
              >
                <span>Copy BibTeX</span>
                {copiedLabel === 'bibtex' ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5 opacity-50" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleCopyCitation('apa', formatApaCitation(paper));
                  setCiteOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-xl text-left text-xs font-semibold hover:bg-[#F7F4ED] flex items-center justify-between"
              >
                <span>Copy APA</span>
                {copiedLabel === 'apa' ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5 opacity-50" />}
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onShareLink(item);
          }}
          aria-label="Share reel"
          className="min-h-[38px] px-2 rounded-xl flex items-center gap-1 text-xs font-semibold hover:bg-white transition-colors"
        >
          <Share2 className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </article>
  );
};
