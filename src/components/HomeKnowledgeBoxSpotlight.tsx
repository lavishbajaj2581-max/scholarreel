import React, { useEffect, useState } from 'react';
import { ArrowRight, Play, Share2 } from 'lucide-react';
import type { AppRoute, KnowledgeBite } from '../types/scholar';
import { fetchKnowledgeBites } from '../lib/firebase';
import { BITE_THEME_PALETTES, buildKnowledgeBiteShareText } from '../lib/knowledgeBites';
import { isPlainLeftClick } from '../lib/seo';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

interface HomeKnowledgeBoxSpotlightProps {
  onNavigate: (route: AppRoute) => void;
  onShareBite?: (payload: { url: string; title: string; text: string }) => void;
}

export const HomeKnowledgeBoxSpotlight: React.FC<HomeKnowledgeBoxSpotlightProps> = ({
  onNavigate,
  onShareBite,
}) => {
  const [bites, setBites] = useState<KnowledgeBite[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void fetchKnowledgeBites({ maxItems: 6 })
      .then((rows) => {
        if (active) setBites(rows.slice(0, 3));
      })
      .catch(() => {
        // Leave empty gracefully
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section
      aria-labelledby="home-kb-heading"
      className="px-4 sm:px-6 py-16 sm:py-20 bg-[#12152E] text-white relative overflow-hidden"
    >
      {/* Subtle electric-indigo / cyan ambient background wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#4F46E5]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-24 w-80 h-80 rounded-full bg-[#06B6D4]/15 blur-3xl"
      />

      <div className="relative max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2.5">
              <KnowledgeBiteIcon size={34} animated={true} />
              <span className="text-xs sm:text-sm font-semibold tracking-wide text-[#67E8F9]">
                Knowledge Box
              </span>
            </div>
            <h2
              id="home-kb-heading"
              className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]"
            >
              One astonishing insight from every research reel.
            </h2>
            <p className="text-sm sm:text-base text-white/75 leading-relaxed">
              Short on time? Open the Knowledge Box for bite-sized discoveries, counter-intuitive results, and wild questions distilled directly from published papers.
            </p>
          </div>

          <a
            href="/knowledge-box"
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigate({ view: 'knowledge-box' });
              }
            }}
            data-testid="home-open-knowledge-box-btn"
            className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#0891B2] text-white font-bold text-sm sm:text-base shadow-[0_12px_32px_-8px_rgba(6,182,212,0.55)] hover:brightness-110 transition-all shrink-0 self-start md:self-auto"
          >
            <KnowledgeBiteIcon size={20} animated={false} />
            <span>Open Knowledge Box</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </a>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-56 rounded-3xl bg-white/5 border border-white/10 animate-pulse p-6"
              />
            ))}
          </div>
        ) : bites.length === 0 ? (
          <div className="rounded-3xl bg-white/5 border border-white/12 p-8 sm:p-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-start gap-4 max-w-xl">
              <KnowledgeBiteIcon size={44} animated={true} />
              <div className="space-y-1.5">
                <h3 className="font-display text-lg font-bold text-white">
                  Fresh Knowledge Bites arrive with every published reel
                </h3>
                <p className="text-sm text-white/70 leading-relaxed">
                  Our automated research bot pairs each paper with one sharp, jargon-free curiosity card linking straight back to its full animated reel.
                </p>
              </div>
            </div>
            <a
              href="/knowledge-box"
              onClick={(e) => {
                if (isPlainLeftClick(e)) {
                  e.preventDefault();
                  onNavigate({ view: 'knowledge-box' });
                }
              }}
              className="px-5 py-2.5 rounded-xl bg-white text-[#12152E] text-sm font-bold hover:bg-[#F7F4ED] transition-colors shrink-0"
            >
              Visit Knowledge Box
            </a>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {bites.map((bite) => {
              const palette = BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];
              const reelHref = `/reel/${encodeURIComponent(bite.reelSlug || bite.reelId)}`;
              return (
                <article
                  key={bite.reelId}
                  className="group rounded-3xl bg-white/[0.06] border border-white/12 hover:border-white/30 p-6 flex flex-col justify-between gap-4 transition-all hover:-translate-y-0.5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-white/65">
                      <span className="font-semibold" style={{ color: palette.gradientTo }}>
                        {bite.badgeLabel}
                      </span>
                      <span className="truncate">{bite.field}</span>
                    </div>

                    <h3 className="font-display text-lg font-bold text-white leading-snug">
                      {bite.headline}
                    </h3>

                    {bite.statHighlight && (
                      <div className="font-mono text-sm font-bold text-[#FCD34D] tabular-nums">
                        {bite.statHighlight}
                      </div>
                    )}

                    <p className="text-sm text-white/75 leading-relaxed line-clamp-3">
                      {bite.body}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/10">
                    <a
                      href={reelHref}
                      onClick={(e) => {
                        if (isPlainLeftClick(e)) {
                          e.preventDefault();
                          onNavigate({ view: 'reel', paperId: bite.reelSlug || bite.reelId });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A5B4FC] hover:text-white transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      <span>{bite.curiosityPrompt}</span>
                    </a>

                    {onShareBite && (
                      <button
                        type="button"
                        onClick={() => onShareBite(buildKnowledgeBiteShareText(bite, window.location.origin))}
                        aria-label={`Share ${bite.headline}`}
                        className="p-2 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                      >
                        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
