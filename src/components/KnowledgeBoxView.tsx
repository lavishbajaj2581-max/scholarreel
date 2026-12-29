import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  Copy,
  Download,
  Play,
  RefreshCw,
  Search,
  Share2,
  Shuffle,
  X,
} from 'lucide-react';
import type {
  AppRoute,
  FeedItem,
  KnowledgeBite,
  KnowledgeBiteType,
} from '../types/scholar';
import { fetchKnowledgeBites } from '../lib/firebase';
import {
  BITE_THEME_PALETTES,
  BITE_TYPE_LABELS,
  buildKnowledgeBiteShareText,
  filterKnowledgeBites,
  renderKnowledgeBiteCanvasDataUrl,
} from '../lib/knowledgeBites';
import { isPlainLeftClick } from '../lib/seo';
import { KnowledgeBiteIcon } from './KnowledgeBiteIcon';

interface KnowledgeBoxViewProps {
  feedItems: FeedItem[];
  onNavigate: (route: AppRoute) => void;
  onShareBite: (payload: { url: string; title: string; text: string }) => void;
  onNotify: (msg: string) => void;
}

const BITE_TYPE_FILTERS: ReadonlyArray<{ key: KnowledgeBiteType | 'all'; label: string }> = [
  { key: 'all', label: 'All Bites' },
  { key: 'mind-blown-fact', label: 'Mind-Blown Fact' },
  { key: 'wild-question', label: 'Wild Question' },
  { key: 'hidden-detail', label: 'Hidden Detail' },
  { key: 'counter-intuitive', label: 'Counter-Intuitive' },
];

export const KnowledgeBoxView: React.FC<KnowledgeBoxViewProps> = ({
  onNavigate,
  onShareBite,
  onNotify,
}) => {
  const [bites, setBites] = useState<KnowledgeBite[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<KnowledgeBiteType | 'all'>('all');
  const [fieldFilter, setFieldFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeBite, setActiveBite] = useState<KnowledgeBite | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadBites = useCallback(async (skipCache = false) => {
    setLoading(true);
    try {
      const rows = await fetchKnowledgeBites({ maxItems: 100, skipCache });
      setBites(rows);
    } catch {
      onNotify('Could not load Knowledge Bites right now.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadBites(false);
  }, [loadBites]);

  useEffect(() => {
    if (!activeBite) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveBite(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeBite]);

  const availableFields = useMemo(() => {
    const set = new Set<string>();
    for (const bite of bites) {
      if (bite.field) set.add(bite.field);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [bites]);

  const filteredBites = useMemo(
    () =>
      filterKnowledgeBites(bites, {
        biteType: typeFilter,
        field: fieldFilter,
        search: searchQuery,
      }),
    [bites, typeFilter, fieldFilter, searchQuery]
  );

  const handleSurpriseMe = () => {
    const pool = filteredBites.length > 0 ? filteredBites : bites;
    if (pool.length === 0) return;
    const random = pool[Math.floor(Math.random() * pool.length)];
    setActiveBite(random);
  };

  const handleCopyBite = async (bite: KnowledgeBite) => {
    const payload = buildKnowledgeBiteShareText(bite, window.location.origin);
    const copyText = `${payload.text}\n${payload.url}`;
    try {
      await navigator.clipboard.writeText(copyText);
    } catch {
      // Fallback ignored if restricted
    }
    setCopiedId(bite.reelId);
    onNotify('Knowledge Bite copied.');
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === bite.reelId ? null : cur));
    }, 1800);
  };

  const handleDownloadCard = (bite: KnowledgeBite) => {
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
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      {/* Hero Banner */}
      <section className="rounded-3xl bg-[#12152E] text-white p-6 sm:p-10 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-16 w-72 h-72 rounded-full bg-[#4F46E5]/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-16 w-64 h-64 rounded-full bg-[#06B6D4]/20 blur-3xl"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4 max-w-2xl">
            <KnowledgeBiteIcon size={54} animated={true} />
            <div className="space-y-2">
              <div className="text-xs font-semibold tracking-wide text-[#67E8F9]">
                Knowledge Box · 1 Bite Per Research Reel
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
                Bite-sized breakthroughs that spark instant curiosity.
              </h1>
              <p className="text-sm sm:text-base text-white/75 leading-relaxed">
                Every paper published on ScholarReel gets one crisp, jargon-free Knowledge Bite. Save shareable cards, filter by curiosity type, or jump straight into the animated reel.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleSurpriseMe}
              disabled={bites.length === 0}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#0891B2] text-white text-sm font-bold hover:brightness-110 transition-all disabled:opacity-50"
            >
              <Shuffle className="w-4 h-4" aria-hidden="true" />
              <span>Surprise Me</span>
            </button>
            <button
              type="button"
              onClick={() => void loadBites(true)}
              disabled={loading}
              aria-label="Refresh Knowledge Bites"
              className="inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-white/10 border border-white/20 text-white text-sm font-semibold hover:bg-white/15 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section aria-label="Filter Knowledge Bites" className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 p-1 bg-white border border-[#181C3A]/15 rounded-2xl overflow-x-auto no-scrollbar">
            {BITE_TYPE_FILTERS.map((opt) => {
              const active = typeFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTypeFilter(opt.key)}
                  aria-pressed={active}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#181C3A] text-white'
                      : 'text-[#181C3A]/70 hover:text-[#181C3A] hover:bg-[#F7F4ED]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            {availableFields.length > 0 && (
              <select
                value={fieldFilter}
                onChange={(e) => setFieldFilter(e.target.value)}
                aria-label="Filter by research field"
                className="px-3 py-2.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
              >
                <option value="all">All Fields</option>
                {availableFields.map((field) => (
                  <option key={field} value={field}>
                    {field}
                  </option>
                ))}
              </select>
            )}

            <div className="relative flex-1 sm:w-56">
              <Search
                className="w-4 h-4 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search bites..."
                aria-label="Search Knowledge Bites"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#181C3A]/15 text-xs sm:text-sm text-[#181C3A] placeholder:text-[#181C3A]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Grid of Knowledge Bites */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-64 rounded-3xl bg-white border border-[#181C3A]/10 animate-pulse p-6"
            />
          ))}
        </div>
      ) : filteredBites.length === 0 ? (
        <div className="rounded-3xl bg-white border border-[#181C3A]/15 p-10 sm:p-14 text-center space-y-4">
          <div className="mx-auto w-fit">
            <KnowledgeBiteIcon size={56} animated={true} />
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#181C3A]">
            {bites.length === 0 ? 'Knowledge Bites are warming up' : 'No bites match your filters'}
          </h2>
          <p className="text-sm text-[#181C3A]/70 max-w-md mx-auto leading-relaxed">
            {bites.length === 0
              ? 'Each newly published reel automatically generates a 1:1 Knowledge Bite through the bot, and existing reels are backfilled automatically.'
              : 'Try clearing your search or choosing a different curiosity type to explore more insights.'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-1 flex-wrap">
            {bites.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setFieldFilter('all');
                  setSearchQuery('');
                }}
                className="px-5 py-2.5 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E]"
              >
                Reset Filters
              </button>
            ) : (
              <a
                href="/feed"
                onClick={(e) => {
                  if (isPlainLeftClick(e)) {
                    e.preventDefault();
                    onNavigate({ view: 'feed' });
                  }
                }}
                className="px-5 py-2.5 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold hover:bg-[#4338CA]"
              >
                Watch Research Reels
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredBites.map((bite) => {
            const palette =
              BITE_THEME_PALETTES[bite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];
            const reelHref = `/reel/${encodeURIComponent(bite.reelSlug || bite.reelId)}`;

            return (
              <article
                key={bite.reelId}
                onClick={() => setActiveBite(bite)}
                style={{ backgroundColor: palette.surface, borderColor: palette.border }}
                className="cursor-pointer rounded-3xl border p-6 flex flex-col justify-between gap-4 transition-all hover:-translate-y-0.5 hover:shadow-lg"
              >
                <div className="space-y-3">
                  {/* Quiet unboxed kicker metadata */}
                  <div className="flex items-center justify-between gap-2 text-xs text-[#181C3A]/65">
                    <span className="font-bold" style={{ color: palette.accent }}>
                      {bite.badgeLabel}
                    </span>
                    <span className="truncate">
                      {[bite.field, bite.year ? String(bite.year) : ''].filter(Boolean).join(' · ')}
                    </span>
                  </div>

                  <h2 className="font-display text-lg font-extrabold text-[#181C3A] leading-snug">
                    {bite.headline}
                  </h2>

                  {bite.statHighlight && (
                    <div
                      className="font-mono text-sm font-bold tabular-nums"
                      style={{ color: palette.accent }}
                    >
                      {bite.statHighlight}
                    </div>
                  )}

                  <p className="text-sm text-[#181C3A]/80 leading-relaxed line-clamp-4">
                    {bite.body}
                  </p>
                </div>

                <div
                  className="flex items-center justify-between gap-2 pt-3 border-t"
                  style={{ borderColor: palette.border }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <a
                    href={reelHref}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        onNavigate({ view: 'reel', paperId: bite.reelSlug || bite.reelId });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold hover:underline"
                    style={{ color: palette.accent }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                    <span className="truncate max-w-[160px]">{bite.curiosityPrompt}</span>
                  </a>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyBite(bite)}
                      aria-label={`Copy ${bite.headline}`}
                      className="p-2 rounded-xl text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-white/80 transition-colors"
                    >
                      {copiedId === bite.reelId ? (
                        <Check className="w-3.5 h-3.5 text-[#059669]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadCard(bite)}
                      aria-label={`Download PNG card for ${bite.headline}`}
                      className="p-2 rounded-xl text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-white/80 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onShareBite(buildKnowledgeBiteShareText(bite, window.location.origin))
                      }
                      aria-label={`Share ${bite.headline}`}
                      className="p-2 rounded-xl text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-white/80 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Focused Bite Reader Modal */}
      <AnimatePresence>
        {activeBite && (() => {
          const palette =
            BITE_THEME_PALETTES[activeBite.accentTheme] || BITE_THEME_PALETTES['electric-violet'];
          const reelHref = `/reel/${encodeURIComponent(activeBite.reelSlug || activeBite.reelId)}`;

          return (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setActiveBite(null)}
              className="fixed inset-0 z-50 bg-[#12152E]/70 backdrop-blur-[2px] flex items-center justify-center p-4"
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-labelledby="active-bite-title"
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 12 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-3xl bg-[#12152E] text-white border border-white/15 p-6 sm:p-8 shadow-2xl space-y-5 relative overflow-hidden"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-16 -right-16 w-52 h-52 rounded-full blur-3xl opacity-35"
                  style={{ background: palette.gradientFrom }}
                />

                <div className="relative flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <KnowledgeBiteIcon size={32} animated={true} />
                    <div className="text-xs text-white/70">
                      <span className="font-bold" style={{ color: palette.gradientTo }}>
                        {activeBite.badgeLabel}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{BITE_TYPE_LABELS[activeBite.biteType]}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveBite(null)}
                    aria-label="Close Knowledge Bite"
                    className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative space-y-3">
                  <h2
                    id="active-bite-title"
                    className="font-display text-2xl sm:text-3xl font-extrabold leading-tight text-white"
                  >
                    {activeBite.headline}
                  </h2>

                  {activeBite.statHighlight && (
                    <div className="font-mono text-lg font-bold text-[#FCD34D] tabular-nums">
                      {activeBite.statHighlight}
                    </div>
                  )}

                  <p className="text-sm sm:text-base text-white/85 leading-relaxed">
                    {activeBite.body}
                  </p>

                  {activeBite.paperTitle && (
                    <p className="text-xs text-white/55 pt-2 border-t border-white/10">
                      Source: {activeBite.paperTitle}
                      {activeBite.year ? ` (${activeBite.year})` : ''}
                      {activeBite.field ? ` · ${activeBite.field}` : ''}
                    </p>
                  )}
                </div>

                <div className="relative flex flex-wrap items-center gap-2.5 pt-2">
                  <a
                    href={reelHref}
                    onClick={(e) => {
                      if (isPlainLeftClick(e)) {
                        e.preventDefault();
                        setActiveBite(null);
                        onNavigate({ view: 'reel', paperId: activeBite.reelSlug || activeBite.reelId });
                      }
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-[#12152E] text-xs sm:text-sm font-bold hover:bg-[#F7F4ED] transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Watch Full Reel</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => handleDownloadCard(activeBite)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-xs sm:text-sm font-semibold hover:bg-white/15"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Save Card</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onShareBite(buildKnowledgeBiteShareText(activeBite, window.location.origin))
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-xs sm:text-sm font-semibold hover:bg-white/15"
                  >
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    <span>Share</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>
    </div>
  );
};
