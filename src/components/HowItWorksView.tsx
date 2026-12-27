import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Compass,
  Filter,
  Layers,
  Play,
  Sparkles,
} from 'lucide-react';
import { OPENALEX_TAXONOMY, type OpenAlexDomainName } from '../data/openalexTaxonomy';
import { HOW_IT_WORKS_STEPS, isPlainLeftClick, toFieldSlug } from '../lib/seo';
import type { AppRoute } from '../types/scholar';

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
