import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Compass,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { RESEARCH_FIELDS, type FeedItem } from '../types/scholar';
import { filterAndRankFeed, formatDuration } from '../lib/reelLogic';
import { getDomainTheme } from '../lib/domainThemes';

interface CatalogViewProps {
  mode: 'explore' | 'library';
  feedItems: FeedItem[];
  interests: string[];
  savedIds: string[];
  onToggleSave: (paperId: string) => void;
  onOpenReel: (paperId: string) => void;
  onExploreAll: () => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  mode,
  feedItems,
  interests,
  savedIds,
  onToggleSave,
  onOpenReel,
  onExploreAll,
}) => {
  const [domainFilter, setDomainFilter] = useState<string>('All');
  const [preprintFilter, setPreprintFilter] = useState<'all' | 'peer_reviewed' | 'preprint'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [matchInterestsOnly, setMatchInterestsOnly] = useState(false);

  const visibleItems = useMemo(() => {
    const base = filterAndRankFeed(feedItems, {
      tab: mode === 'library' ? 'saved' : matchInterestsOnly ? 'for_you' : 'explore',
      domainFilter,
      searchQuery,
      preprintFilter,
      interests,
      savedIds,
    });

    if (mode === 'explore' && matchInterestsOnly && interests.length > 0) {
      const lowered = interests.map((i) => i.toLowerCase());
      return base.filter((entry) => {
        const hay = [
          entry.paper.domain,
          entry.paper.title,
          ...entry.paper.topics,
          entry.reel.hookLine,
        ]
          .join(' ')
          .toLowerCase();
        return lowered.some((term) => hay.includes(term));
      });
    }
    return base;
  }, [feedItems, mode, matchInterestsOnly, domainFilter, searchQuery, preprintFilter, interests, savedIds]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#181C3A]/12 pb-5">
        <div>
          <span className="text-xs font-mono font-semibold text-[#4F46E5]">
            {mode === 'library' ? 'Personal Saved Shelf' : 'Research Discovery Index'}
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#181C3A] mt-0.5">
            {mode === 'library'
              ? `Saved Research Library (${visibleItems.length})`
              : 'Explore Published Research Reels'}
          </h1>
          <p className="text-xs text-[#181C3A]/70 mt-1">
            {mode === 'library'
              ? 'Revisit bookmarked breakthroughs, compare findings, or jump into the 16:9 workspace.'
              : 'Filter by discipline, author, keyword, DOI, or peer-reviewed status.'}
          </p>
        </div>

        {mode === 'explore' && (
          <button
            type="button"
            onClick={() => setMatchInterestsOnly((v) => !v)}
            aria-pressed={matchInterestsOnly}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors shrink-0 ${
              matchInterestsOnly
                ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                : 'bg-white text-[#181C3A] border-[#181C3A]/15 hover:border-[#4F46E5]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {matchInterestsOnly ? 'Showing Interest Matches' : 'Filter by My Interests'}
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {['All', ...RESEARCH_FIELDS].map((domain) => {
            const active = domainFilter === domain;
            const t = domain === 'All' ? null : getDomainTheme(domain);
            return (
              <button
                key={domain}
                type="button"
                onClick={() => setDomainFilter(domain)}
                style={active ? { backgroundColor: t?.primary ?? '#181C3A', color: '#FFFFFF' } : undefined}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'shadow-xs'
                    : 'bg-white text-[#181C3A]/75 hover:text-[#181C3A] border border-[#181C3A]/15'
                }`}
              >
                {domain}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-64">
            <Search className="w-3.5 h-3.5 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="catalog-search" className="sr-only">
              Search by keyword, DOI, or author
            </label>
            <input
              id="catalog-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search keyword, DOI, author..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>

          <label htmlFor="catalog-preprint-filter" className="sr-only">
            Filter by review status
          </label>
          <select
            id="catalog-preprint-filter"
            value={preprintFilter}
            onChange={(e) =>
              setPreprintFilter(e.target.value as 'all' | 'peer_reviewed' | 'preprint')
            }
            className="px-2.5 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-medium text-[#181C3A]"
          >
            <option value="all">All Venues</option>
            <option value="peer_reviewed">Peer-Reviewed</option>
            <option value="preprint">Preprints</option>
          </select>
        </div>
      </div>

      {/* Results Grid or Empty State */}
      {visibleItems.length === 0 ? (
        <div className="max-w-lg mx-auto my-12 bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#4F46E5]/10 text-[#4F46E5] mx-auto flex items-center justify-center">
            {mode === 'library' ? <Compass className="w-6 h-6" /> : <Sparkles className="w-6 h-6" />}
          </div>
          <h2 className="font-display text-2xl font-bold text-[#181C3A]">
            {mode === 'library' ? 'No Saved Papers Yet' : 'No Matching Papers Found'}
          </h2>
          <p className="text-xs text-[#181C3A]/70 leading-relaxed">
            {mode === 'library'
              ? 'Bookmark reels from the Feed or Explore view to build your personal research collection.'
              : 'Try clearing your search query, switching review status, or viewing all disciplines.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setDomainFilter('All');
              setPreprintFilter('all');
              setSearchQuery('');
              setMatchInterestsOnly(false);
              if (mode === 'library') onExploreAll();
            }}
            className="px-5 py-2.5 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold hover:bg-[#4338CA]"
          >
            {mode === 'library' ? 'Browse Explore Feed' : 'Reset Filters'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleItems.map((entry) => {
            const { paper, reel } = entry;
            const theme = getDomainTheme(paper.domain);
            const isSaved = savedIds.includes(paper.id);
            return (
              <article
                key={paper.id}
                className="bg-white border border-[#181C3A]/15 rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-xs hover:shadow-md transition-shadow"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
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
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#181C3A]/65">
                      <BookOpen className="w-3 h-3" style={{ color: theme.primary }} aria-hidden="true" />
                      {formatDuration(reel.totalDurationSec)}
                    </span>
                  </div>

                  <div className="text-xs font-semibold" style={{ color: theme.primary }}>
                    {paper.domain} · {paper.venue} ({paper.year})
                  </div>

                  <h2 className="font-display text-lg font-bold text-[#181C3A] leading-snug line-clamp-2">
                    {paper.title}
                  </h2>

                  <p className="text-xs text-[#181C3A]/75 line-clamp-3 leading-relaxed">
                    {reel.hookLine}
                  </p>

                  <div className="text-[11px] text-[#181C3A]/60 truncate">
                    {paper.authors.join(', ')}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#181C3A]/10 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenReel(paper.id)}
                    style={{ backgroundColor: theme.primary }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-semibold hover:opacity-95 shadow-xs"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Watch Reel
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleSave(paper.id)}
                    aria-label={isSaved ? `Remove ${paper.title} from library` : `Save ${paper.title} to library`}
                    aria-pressed={isSaved}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
                  >
                    <Bookmark
                      className="w-3.5 h-3.5"
                      style={{
                        color: isSaved ? theme.primary : '#181C3A',
                        fill: isSaved ? theme.primary : 'none',
                      }}
                    />
                    {isSaved ? 'Saved' : 'Save'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
