import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, ArrowRight, Compass, Flame, ShieldAlert, Layers, Play, ChevronDown } from 'lucide-react';
import { OPENALEX_TAXONOMY, type OpenAlexDomainName } from '../data/openalexTaxonomy';
import type { AppRoute } from '../types/scholar';
import { isPlainLeftClick, toFieldSlug } from '../lib/seo';
import { PlatformWalkthroughModal } from './PlatformWalkthroughModal';
import { HomeFeedbackSection } from './HomeFeedbackSection';
import { HomeFooter } from './HomeFooter';
import { HomeKnowledgeBoxSpotlight } from './HomeKnowledgeBoxSpotlight';

interface HomeViewProps {
  onNavigate: (route: AppRoute) => void;
  totalReelsCount: number;
  publishedTotalCount?: number | null;
  onOpenLatestFeed?: () => void;
  onOpenAllFeed?: () => void;
  onShareSite?: () => void;
  onShareBite?: (payload: { url: string; title: string; text: string }) => void;
  onNotify?: (msg: string) => void;
}

const domainBadgeColors: Record<OpenAlexDomainName, { bg: string; text: string; border: string }> = {
  'Physical Sciences': {
    bg: 'bg-[#EEF2FF]',
    text: 'text-[#4F46E5]',
    border: 'border-[#4F46E5]/30',
  },
  'Life Sciences': {
    bg: 'bg-[#ECFDF5]',
    text: 'text-[#059669]',
    border: 'border-[#059669]/30',
  },
  'Health Sciences': {
    bg: 'bg-[#FEF2F2]',
    text: 'text-[#DC2626]',
    border: 'border-[#DC2626]/30',
  },
  'Social Sciences': {
    bg: 'bg-[#FFFBEB]',
    text: 'text-[#D97706]',
    border: 'border-[#D97706]/30',
  },
};

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  totalReelsCount,
  publishedTotalCount = null,
  onOpenLatestFeed,
  onOpenAllFeed,
  onShareSite,
  onNotify,
}) => {
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);

  const openWalkthrough = useCallback(() => {
    setWalkthroughOpen(true);
    if (typeof window !== 'undefined' && window.location.pathname !== '/how-it-works') {
      window.history.pushState({ walkthroughModal: true }, '', '/how-it-works');
    }
  }, []);

  const closeWalkthrough = useCallback((fromPopState = false) => {
    setWalkthroughOpen(false);
    if (!fromPopState && typeof window !== 'undefined' && window.location.pathname === '/how-it-works') {
      window.history.pushState({}, '', '/');
    }
  }, []);

  useEffect(() => {
    if (!walkthroughOpen || typeof window === 'undefined') return;
    const onPopState = () => {
      if (window.location.pathname === '/') {
        setWalkthroughOpen(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [walkthroughOpen]);

  const displayReelsCount =
    typeof publishedTotalCount === 'number' && publishedTotalCount > 0
      ? publishedTotalCount
      : totalReelsCount > 0
        ? totalReelsCount
        : null;
  const allFieldsWithDomain = OPENALEX_TAXONOMY.flatMap((group) =>
    group.fields.map((field) => ({ field, domain: group.domain }))
  );

  const midPoint = Math.ceil(allFieldsWithDomain.length / 2);
  const rowOne = allFieldsWithDomain.slice(0, midPoint);
  const rowTwo = allFieldsWithDomain.slice(midPoint);

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4ED] text-[#181C3A] overflow-x-hidden selection:bg-[#4F46E5] selection:text-white">
      {/* 1. Hero Section */}
      <section className="relative px-4 sm:px-6 pt-12 pb-16 sm:py-24 max-w-5xl mx-auto text-center flex flex-col items-center">
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#181C3A]/15 shadow-sm text-xs sm:text-sm font-medium text-[#181C3A] mb-6"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>
            {displayReelsCount !== null ? (
              <>
                <strong>{displayReelsCount}+</strong> published research reels across <strong>26 Fields</strong>
              </>
            ) : (
              <>
                Live published research reels across <strong>26 Fields</strong>
              </>
            )}
          </span>
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="font-display text-4xl sm:text-6xl md:text-7xl font-extrabold tracking-tight text-[#181C3A] max-w-3xl leading-[1.15]"
        >
          Complex research papers, turned into <span className="text-[#4F46E5] underline decoration-indigo-200 decoration-wavy">3–5 minute</span> animated reels.
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2 }}
          className="mt-5 text-base sm:text-lg md:text-xl text-[#181C3A]/75 max-w-2xl font-normal leading-relaxed"
        >
          Discover breakthrough discoveries without wading through 30-page academic PDFs. Every swipe teaches you something real with synced audio narration and animated visual storyboards.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="mt-8 flex flex-col sm:flex-row items-center gap-3.5 w-full sm:w-auto"
        >
          <a
            href="/feed"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigate({ view: 'feed' });
              }
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-3 px-8 py-4 rounded-2xl bg-[#4F46E5] text-white font-bold text-base sm:text-lg shadow-xl shadow-[#4F46E5]/25 hover:bg-[#4338CA] hover:scale-[1.02] active:scale-[0.98] transition-all"
          >
            <span>Dive In to Feed</span>
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </a>
          <a
            href="/explore"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigate({ view: 'explore' });
              }
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-4 rounded-2xl bg-white border border-[#181C3A]/15 text-[#181C3A] font-semibold text-base hover:border-[#4F46E5] transition-all"
          >
            <Compass className="w-5 h-5 text-[#4F46E5]" aria-hidden="true" />
            <span>Explore 26 Fields</span>
          </a>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.8, duration: 1 }}
          className="mt-16 flex flex-col items-center gap-2 text-[#181C3A]/45 text-xs font-medium"
        >
          <span>Scroll to see how it works</span>
          <ChevronDown className="w-4 h-4 animate-bounce" aria-hidden="true" />
        </motion.div>
      </section>

      {/* 2. Knowledge Box Spotlight Section (directly above Why We Created ScholarReel) */}
      <HomeKnowledgeBoxSpotlight onNavigate={onNavigate} />

      {/* 3. "Why We Created ScholarReel" Story Section */}
      <section className="px-4 sm:px-6 py-16 bg-white border-y border-[#181C3A]/10">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16">
            <h2 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-[#181C3A]">
              Why We Created ScholarReel
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#181C3A]/70">
              Science is moving faster than ever, but groundbreaking knowledge remains trapped behind paywalls and impenetrable jargon.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            <div className="p-6 sm:p-8 rounded-3xl bg-[#F7F4ED] border border-[#181C3A]/10 flex flex-col">
              <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-5 shrink-0 shadow-xs">
                <ShieldAlert className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-[#181C3A]">The Problem</h3>
              <p className="mt-3 text-sm text-[#181C3A]/75 leading-relaxed">
                Breakthrough discoveries stay locked inside dense, 30-page academic PDFs full of complex notation, jargon, and dry formatting that take hours to decode.
              </p>
            </div>

            <div className="p-6 sm:p-8 rounded-3xl bg-[#EEF2FF] border border-[#4F46E5]/20 flex flex-col shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-[#4F46E5] text-white flex items-center justify-center mb-5 shrink-0 shadow-md">
                <Sparkles className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-[#181C3A]">Our Mission</h3>
              <p className="mt-3 text-sm text-[#181C3A]/75 leading-relaxed">
                Make cutting-edge scientific and academic knowledge effortlessly accessible in a <strong>fun, visual, short-form learning way</strong>—like scrolling Instagram Reels, but every swipe teaches you something real.
              </p>
            </div>

            <div className="p-6 sm:p-8 rounded-3xl bg-[#F7F4ED] border border-[#181C3A]/10 flex flex-col">
              <div className="w-12 h-12 rounded-2xl bg-[#ECFDF5] text-[#059669] flex items-center justify-center mb-5 shrink-0 shadow-xs">
                <Layers className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-[#181C3A]">How It Works</h3>
              <p className="mt-3 text-sm text-[#181C3A]/75 leading-relaxed">
                3 compact visual steps: Discover across 26 fields → Watch 3–5 min animated storyboards with synced narration → Deep-dive with ELI5/Scholarly notes & citations.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Moving 26-Field Showcase (Pauses on Hover) */}
      <section aria-label="26 Research Fields" className="py-20 bg-[#F7F4ED] overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 mb-10 text-center">
          <span className="text-xs font-bold uppercase tracking-wider text-[#4F46E5] bg-[#EEF2FF] px-3 py-1 rounded-full border border-[#4F46E5]/20">
            OpenAlex Taxonomy
          </span>
          <h2 className="mt-4 font-display text-2xl sm:text-4xl font-extrabold text-[#181C3A]">
            All 26 Research Fields Covered Live
          </h2>
          <p className="mt-2 text-sm sm:text-base text-[#181C3A]/70 max-w-xl mx-auto">
            Hover over any tile to pause. Click a field to explore its latest reels.
          </p>
        </div>

        <div className="marquee-tracks space-y-4">
          {/* Row 1 (Left) */}
          <div className="relative w-full overflow-hidden py-1">
            <div className="animate-marquee-slow gap-4 pr-4">
              {[...rowOne, ...rowOne].map((item, idx) => {
                const style = domainBadgeColors[item.domain] || domainBadgeColors['Physical Sciences'];
                const fieldSlug = toFieldSlug(item.field);
                return (
                  <a
                    key={`r1-${idx}-${item.field}`}
                    href={`/field/${encodeURIComponent(fieldSlug)}`}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onNavigate({ view: 'field', fieldSlug });
                      }
                    }}
                    className={`inline-flex items-center gap-2.5 px-5 py-3 rounded-2xl ${style.bg} ${style.border} border shadow-xs hover:scale-105 active:scale-95 transition-transform text-xs sm:text-sm font-semibold ${style.text} cursor-pointer shrink-0`}
                  >
                    <Sparkles className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                    <span>{item.field}</span>
                    <span className="text-[10px] opacity-60 font-normal">({item.domain})</span>
                  </a>
                );
              })}
            </div>
          </div>

          {/* Row 2 (Right) */}
          <div className="relative w-full overflow-hidden py-1">
            <div className="animate-marquee-reverse-slow gap-4 pr-4">
              {[...rowTwo, ...rowTwo].map((item, idx) => {
                const style = domainBadgeColors[item.domain] || domainBadgeColors['Physical Sciences'];
                const fieldSlug = toFieldSlug(item.field);
                return (
                  <a
                    key={`r2-${idx}-${item.field}`}
                    href={`/field/${encodeURIComponent(fieldSlug)}`}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onNavigate({ view: 'field', fieldSlug });
                      }
                    }}
                    className={`inline-flex items-center gap-2.5 px-5 py-3 rounded-2xl ${style.bg} ${style.border} border shadow-xs hover:scale-105 active:scale-95 transition-transform text-xs sm:text-sm font-semibold ${style.text} cursor-pointer shrink-0`}
                  >
                    <Flame className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                    <span>{item.field}</span>
                    <span className="text-[10px] opacity-60 font-normal">({item.domain})</span>
                  </a>
                );
              })}
            </div>
          </div>
        </div>

        {/* High-contrast spotlight CTA linking to SSR /how-it-works */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-12 flex flex-col items-center">
          <a
            href="/how-it-works"
            aria-label="See How ScholarReel Works — 60-sec guide to all 26 research fields, filters, and study tools"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                openWalkthrough();
              }
            }}
            data-testid="home-see-how-it-works-btn"
            className="group relative w-full sm:w-auto max-w-xl rounded-3xl p-[2px] bg-gradient-to-r from-[#4F46E5] via-[#0EA5E9] to-[#06B6D4] shadow-[0_14px_38px_-10px_rgba(79,70,229,0.55)] hover:shadow-[0_18px_46px_-8px_rgba(6,182,212,0.65)] transition-all duration-300 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4F46E5]"
          >
            <div className="relative overflow-hidden rounded-[22px] bg-[#0F172A] px-5 sm:px-6 py-4 min-h-[64px] flex items-center justify-between gap-4">
              {/* Subtle shimmer sweep on hover */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/15 to-transparent skew-x-[-22deg] transition-transform duration-700 ease-out group-hover:translate-x-[340%]"
              />
              <div className="relative flex items-center gap-3.5 min-w-0 text-left">
                <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#4F46E5] to-[#06B6D4] text-white flex items-center justify-center shrink-0 shadow-lg shadow-[#06B6D4]/25">
                  <Compass className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight">
                      See How ScholarReel Works
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#06B6D4]/20 border border-[#67E8F9]/50 text-[11px] font-mono font-bold text-[#67E8F9] whitespace-nowrap">
                      60-sec guide
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Interactive walkthrough of all 26 fields, filters &amp; study tools
                  </p>
                </div>
              </div>
              <span className="relative w-9 h-9 rounded-xl bg-white/10 border border-white/20 text-white flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:translate-x-1 group-hover:bg-white/20">
                <ArrowRight className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
            </div>
          </a>
        </div>
      </section>

      {/* 4. "Dive In" Call-to-Action */}
      <section className="py-16 sm:py-24 px-4 sm:px-6 bg-[#181C3A] text-white relative overflow-hidden text-center">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#4F46E5_1px,transparent_1px)] [background-size:16px_16px]" />

        <div className="relative max-w-3xl mx-auto flex flex-col items-center">
          <div className="w-16 h-16 rounded-3xl bg-[#4F46E5] text-white flex items-center justify-center mb-6 shadow-xl shadow-[#4F46E5]/40">
            <Play className="w-8 h-8 fill-white ml-1" aria-hidden="true" />
          </div>

          <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight">
            Ready to explore smarter?
          </h2>
          <p className="mt-4 text-base sm:text-lg text-white/75 max-w-xl">
            Join students, researchers, and curious minds streaming bite-sized academic breakthroughs right now.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row items-center gap-3.5">
            <a
              href="/feed"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'feed' });
                }
              }}
              className="inline-flex items-center gap-3 px-9 py-4 rounded-2xl bg-white text-[#181C3A] font-extrabold text-lg shadow-2xl hover:bg-[#F7F4ED] hover:scale-105 active:scale-95 transition-all"
            >
              <span>Dive In</span>
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </a>
            <a
              href="/explore"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'explore' });
                }
              }}
              className="inline-flex items-center gap-2 px-7 py-4 rounded-2xl border border-white/25 text-white font-semibold text-base hover:bg-white/10 transition-all"
            >
              <Compass className="w-5 h-5" aria-hidden="true" />
              <span>Explore Fields</span>
            </a>
          </div>
        </div>
      </section>

      {/* 5. Public Feedback & Suggestions Section */}
      <HomeFeedbackSection onNotify={onNotify} />

      {/* 6. Complete Website Footer */}
      <HomeFooter
        onNavigate={onNavigate}
        onShareSite={() => onShareSite?.()}
        onOpenHowItWorks={openWalkthrough}
      />

      <PlatformWalkthroughModal
        open={walkthroughOpen}
        onClose={() => closeWalkthrough(false)}
        onWatchLatest={() => {
          setWalkthroughOpen(false);
          if (onOpenLatestFeed) {
            onOpenLatestFeed();
          } else {
            onNavigate({ view: 'feed' });
          }
        }}
        onBrowseAll={() => {
          setWalkthroughOpen(false);
          if (onOpenAllFeed) {
            onOpenAllFeed();
          } else {
            onNavigate({ view: 'feed' });
          }
        }}
      />
    </div>
  );
};
