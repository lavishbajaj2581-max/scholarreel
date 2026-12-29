import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Compass,
  Filter,
  Layers,
  Play,
  Share2,
  Shuffle,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import { OPENALEX_TAXONOMY, type OpenAlexDomainName } from '../data/openalexTaxonomy';
import { HOW_IT_WORKS_STEPS, isPlainLeftClick, toFieldSlug } from '../lib/seo';
import type { AppRoute } from '../types/scholar';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

interface HowItWorksViewProps {
  onNavigate: (route: AppRoute) => void;
  onOpenLatestFeed: () => void;
  onOpenAllFeed: () => void;
}

const STEP_ICONS = [Layers, Filter, Play, Sparkles, Bookmark, Compass] as const;

const domainBadgeColors: Record<OpenAlexDomainName, { bg: string; text: string; border: string }> = {
  'Physical Sciences': {
    bg: 'bg-[#EEF2FF]',
    text: 'text-[#3730A3]',
    border: 'border-[#4F46E5]/25',
  },
  'Life Sciences': {
    bg: 'bg-[#ECFDF5]',
    text: 'text-[#065F46]',
    border: 'border-[#059669]/25',
  },
  'Health Sciences': {
    bg: 'bg-[#FEF2F2]',
    text: 'text-[#991B1B]',
    border: 'border-[#DC2626]/25',
  },
  'Social Sciences': {
    bg: 'bg-[#FFFBEB]',
    text: 'text-[#92400E]',
    border: 'border-[#D97706]/25',
  },
};

export const HowItWorksView: React.FC<HowItWorksViewProps> = ({
  onNavigate,
  onOpenLatestFeed,
  onOpenAllFeed,
}) => {
  return (
    <div className="min-h-screen bg-[#F7F4ED] text-[#181C3A] px-4 sm:px-6 py-8 sm:py-12">
      <div className="max-w-4xl mx-auto space-y-10">
        {/* Breadcrumb & Back */}
        <nav aria-label="Breadcrumb" className="flex items-center justify-between gap-3 flex-wrap">
          <a
            href="/"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigate({ view: 'home' });
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#4F46E5] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Home</span>
          </a>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F172A] text-[#67E8F9] text-[11px] font-mono font-bold tracking-wide">
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            60-sec guide
          </span>
        </nav>

        {/* Hero Header */}
        <header className="rounded-3xl bg-[#0F172A] text-white p-6 sm:p-10 relative overflow-hidden shadow-xl">
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-25 bg-[radial-gradient(circle_at_top_right,#06B6D4,transparent_55%),radial-gradient(circle_at_bottom_left,#4F46E5,transparent_55%)]"
          />
          <div className="relative space-y-4 max-w-2xl">
            <p className="text-xs font-mono font-bold uppercase tracking-widest text-[#67E8F9]">
              60-Second Guide
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
              How ScholarReel Works
            </h1>
            <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
              Turn dense academic PDFs into 3–5 minute animated research reels across all 26 OpenAlex fields — with Latest (today), All (25-reel pagination), domain and field filters, Search, Explore, on-demand generation, Library, and Curiosity Radar.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <a
                href="/feed"
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onOpenLatestFeed();
                  }
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-bold shadow-md transition-colors"
              >
                <Play className="w-4 h-4 fill-white" aria-hidden="true" />
                <span>Watch Today&apos;s Latest Reels</span>
              </a>
              <button
                type="button"
                onClick={onOpenAllFeed}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-sm font-bold transition-colors"
              >
                <span>Browse All 26 Fields</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* 6 Steps matching JSON-LD HowTo verbatim */}
        <section aria-label="Step-by-step guide" className="space-y-4">
          <ol className="space-y-4 list-none p-0 m-0">
            {HOW_IT_WORKS_STEPS.map((step, idx) => {
              const Icon = STEP_ICONS[idx] ?? Compass;
              return (
                <li
                  key={step.name}
                  id={`step-${idx + 1}`}
                  className="rounded-3xl bg-white border border-[#181C3A]/12 p-5 sm:p-6 shadow-xs flex items-start gap-4"
                >
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#4F46E5] to-[#0891B2] text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#4F46E5]">
                      Step {idx + 1} of {HOW_IT_WORKS_STEPS.length}
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-[#181C3A]">
                      {step.name}
                    </h2>
                    <p className="text-sm text-[#181C3A]/78 leading-relaxed">{step.text}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Knowledge Box & Knowledge Bites Feature Section */}
        <section
          id="knowledge-box"
          aria-label="Introducing Knowledge Box and Knowledge Bites"
          className="rounded-3xl bg-gradient-to-br from-[#0B0F26] via-[#141838] to-[#1E1B4B] text-white p-6 sm:p-10 relative overflow-hidden shadow-xl border border-indigo-400/20 space-y-8"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-violet-500/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-cyan-500/20 blur-3xl"
          />

          <div className="relative flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0 shadow-lg">
              <KnowledgeBiteIcon size={46} animated={true} />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#C4B5FD]">
                Bite-Sized Discovery
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
                Introducing Knowledge Box &amp; Knowledge Bites
              </h2>
              <p className="text-sm text-indigo-100/80 leading-relaxed max-w-2xl">
                Short on time? Open Knowledge Box for a distraction-free, swipeable stream of astonishing insights distilled 1-to-1 from real peer-reviewed reels — zero fluff, zero clickbait.
              </p>
            </div>
          </div>

          <div className="relative grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-[#FCD34D] text-xs font-mono font-bold uppercase tracking-wider">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>What Knowledge Bites Are</span>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">
                Each Bite captures one standout hook from a published research reel across four curiosity formats:
              </p>
              <ul className="space-y-1.5 text-xs sm:text-sm text-indigo-100/90 pl-0 list-none">
                <li><strong className="text-white">Mind-Blown Fact</strong> — surprising verified numbers and breakthroughs.</li>
                <li><strong className="text-white">Wild Question</strong> — thought-provoking puzzles raised by new research.</li>
                <li><strong className="text-white">Hidden Detail</strong> — overlooked mechanisms tucked inside the study.</li>
                <li><strong className="text-white">Counter-Intuitive Twist</strong> — results that flip common assumptions.</li>
              </ul>
            </div>

            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-[#67E8F9] text-xs font-mono font-bold uppercase tracking-wider">
                <Zap className="w-4 h-4" aria-hidden="true" />
                <span>Autonomous AI Pipeline</span>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">
                Every time a new research reel is published on ScholarReel, our automated background pipeline distills one high-curiosity snapshot strictly grounded in that paper&apos;s verified metadata and plain-English summary — keeping every Bite accurate, concise, and permanently linked to its full reel.
              </p>
            </div>
          </div>

          <div className="relative space-y-3">
            <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#C4B5FD]">
              How to Explore Knowledge Box
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Sparkles className="w-4 h-4 text-[#C4B5FD]" aria-hidden="true" />
                  <span>Two-Stage Curiosity Reveal</span>
                </div>
                <p className="text-xs text-indigo-100/80 leading-relaxed">
                  Each card first introduces the Bite Type and research field so anticipation builds before unveiling the full insight — or tap anytime to reveal early.
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Shuffle className="w-4 h-4 text-[#67E8F9]" aria-hidden="true" />
                  <span>Swipe &amp; Surprise Me</span>
                </div>
                <p className="text-xs text-indigo-100/80 leading-relaxed">
                  Swipe smoothly across a focused single-card canvas or tap Surprise Me. Bites load in fast batches of 10 with seamless background prefetching.
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Trophy className="w-4 h-4 text-[#FCD34D]" aria-hidden="true" />
                  <span>Curiosity Score &amp; Ranks</span>
                </div>
                <p className="text-xs text-indigo-100/80 leading-relaxed">
                  Earn <strong className="text-white">+5 points</strong> per unique bite read and <strong className="text-white">+20 points</strong> when diving into its full reel. Climb through <em>Spark</em> → <em>Seeker</em> → <em>Explorer</em> → <em>Polymath</em> → <em>Visionary</em>.
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Play className="w-4 h-4 text-[#6EE7B7]" aria-hidden="true" />
                  <span>Direct Tap-to-Reel Dive</span>
                </div>
                <p className="text-xs text-indigo-100/80 leading-relaxed">
                  Tap any Bite to launch its full narrated research reel in fullscreen. Press Back when you finish to resume right where you left off.
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-1.5 sm:col-span-2 lg:col-span-2">
                <div className="flex items-center gap-2 font-semibold text-sm text-white">
                  <Share2 className="w-4 h-4 text-[#FDA4AF]" aria-hidden="true" />
                  <span>One-Tap Image Sharing</span>
                </div>
                <p className="text-xs text-indigo-100/80 leading-relaxed">
                  Share any discovery as a crisp 1080×1350 visual card directly to WhatsApp, Instagram, X, Reddit, LinkedIn, or Email — complete with its source paper link.
                </p>
              </div>
            </div>
          </div>

          <div className="relative pt-1 flex flex-col sm:flex-row sm:items-center gap-3">
            <a
              href="/knowledge-box"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'knowledge-box' });
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-white hover:bg-[#F7F4ED] text-[#10142C] text-sm font-extrabold shadow-lg transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <span>Open Knowledge Box</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </section>

        {/* All 26 Research Fields Directory */}
        <section aria-label="All 26 OpenAlex research fields" className="rounded-3xl bg-white border border-[#181C3A]/12 p-6 sm:p-8 space-y-5 shadow-xs">
          <div className="space-y-1">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#181C3A]">
              All 26 Research Fields Covered
            </h2>
            <p className="text-xs sm:text-sm text-[#181C3A]/70">
              Open any discipline directly to browse published reels with verified citations.
            </p>
          </div>
          <div className="space-y-4">
            {OPENALEX_TAXONOMY.map((group) => {
              const style = domainBadgeColors[group.domain] ?? domainBadgeColors['Physical Sciences'];
              return (
                <div key={group.domain} className="space-y-2">
                  <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#181C3A]/60">
                    {group.domain}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {group.fields.map((field) => {
                      const slug = toFieldSlug(field);
                      return (
                        <a
                          key={field}
                          href={`/field/${encodeURIComponent(slug)}`}
                          onClick={(e) => {
                            if (isPlainLeftClick(e)) {
                              e.preventDefault();
                              onNavigate({ view: 'field', fieldSlug: slug });
                            }
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-transform hover:scale-[1.03] ${style.bg} ${style.text} ${style.border}`}
                        >
                          {field}
                        </a>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
