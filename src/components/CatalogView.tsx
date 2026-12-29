import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bookmark, Compass, Loader2, LogIn, Search, Sparkles, X } from 'lucide-react';
import type { FeedItem } from '../types/scholar';
import { useAuth } from '../contexts/AuthContext';
import {
  buildLibraryPartitions,
  extractExploreTopicsAndFields,
  matchesSavedInterests,
  searchReelsAcrossFields,
} from '../lib/reelLogic';
import { resolveReelDocId } from '../lib/engagement';
import { InterestsBar } from './InterestsBar';
import { InterestsPickerModal } from './InterestsPickerModal';
import { ReelCard } from './ReelCard';

interface CatalogViewProps {
  mode: 'explore' | 'library';
  feedItems: FeedItem[];
  savedInterests: string[];
  onSaveInterests: (nextInterests: string[]) => Promise<void> | void;
  savedIds: string[];
  likedIds: string[];
  generatedIds?: string[];
  hasMoreReels?: boolean;
  loadingMoreReels?: boolean;
  onLoadMoreReels?: () => void;
  exploreItems?: FeedItem[];
  exploreLoading?: boolean;
  exploreHasMore?: boolean;
  exploreLoadingMore?: boolean;
  onLoadMoreExplore?: () => void;
  librarySavedItems?: FeedItem[];
  librarySavedTotalCount?: number;
  librarySavedHasMore?: boolean;
  librarySavedLoading?: boolean;
  librarySavedLoadingMore?: boolean;
  onLoadMoreLibrarySaved?: () => void;
  libraryGeneratedItems?: FeedItem[];
  libraryGeneratedTotalCount?: number;
  libraryGeneratedHasMore?: boolean;
  libraryGeneratedLoading?: boolean;
  libraryGeneratedLoadingMore?: boolean;
  onLoadMoreLibraryGenerated?: () => void;
  onToggleSave: (paperId: string) => void;
  onToggleLike: (paperId: string) => void;
  onShareLink: (item: FeedItem) => void;
  onNotify: (msg: string) => void;
  onOpenReel: (paperId: string) => void;
  onExploreAll: () => void;
  onGenerateTopicReel: (topic: string, opts?: { openFullscreenOnSuccess?: boolean }) => Promise<boolean | void>;
  generatingTopic: string | null;
  generationStep?: string | null;
  generationError?: string | null;
  onSignIn: () => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  mode,
  feedItems,
  savedInterests,
  onSaveInterests,
  savedIds,
  likedIds,
  generatedIds,
  hasMoreReels = false,
  loadingMoreReels = false,
  onLoadMoreReels,
  exploreItems,
  exploreLoading = false,
  exploreHasMore,
  exploreLoadingMore,
  onLoadMoreExplore,
  librarySavedItems,
  librarySavedTotalCount,
  librarySavedHasMore = false,
  librarySavedLoading = false,
  librarySavedLoadingMore = false,
  onLoadMoreLibrarySaved,
  libraryGeneratedItems,
  libraryGeneratedTotalCount,
  libraryGeneratedHasMore = false,
  libraryGeneratedLoading = false,
  libraryGeneratedLoadingMore = false,
  onLoadMoreLibraryGenerated,
  onToggleSave,
  onToggleLike,
  onShareLink,
  onNotify,
  onExploreAll,
  onGenerateTopicReel,
  generatingTopic,
  generationStep = null,
  generationError = null,
  onSignIn,
}) => {
  const { currentUser, userProfile, openSignInModal } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);
  const [libraryTab, setLibraryTab] = useState<'saved' | 'generated'>('saved');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [librarySortMode, setLibrarySortMode] = useState<'newest' | 'trend'>('newest');
  const [interestsModalOpen, setInterestsModalOpen] = useState(false);
  const [prefillTopic, setPrefillTopic] = useState<{ text: string; nonce: number } | null>(null);

  useEffect(() => {
    if (!isSignedIn) {
      setInterestsModalOpen(false);
    }
  }, [isSignedIn]);

  const handleOpenInterestsModal = useCallback(() => {
    if (!isSignedIn) {
      openSignInModal('interests');
      return;
    }
    setInterestsModalOpen(true);
  }, [isSignedIn, openSignInModal]);

  useEffect(() => {
    if (!searchInput.trim()) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const consumePrefillTopic = useCallback(() => setPrefillTopic(null), []);

  const effectiveGeneratedIds = useMemo(
    () => generatedIds ?? userProfile?.generatedIds ?? [],
    [generatedIds, userProfile?.generatedIds]
  );

  const libraryPartitions = useMemo(
    () =>
      buildLibraryPartitions({
        items: feedItems,
        savedIds,
        generatedIds: effectiveGeneratedIds,
        currentUid: currentUser?.uid ?? userProfile?.uid ?? null,
      }),
    [feedItems, savedIds, effectiveGeneratedIds, currentUser?.uid, userProfile?.uid]
  );

  const { fields: allOpenAlexFields, topics: allLiveTopics } = useMemo(
    () => extractExploreTopicsAndFields(feedItems),
    [feedItems]
  );

  // Strict curated reels for Explore: EMPTY until savedInterests.length > 0
  const curatedExploreItems = useMemo(() => {
    if (savedInterests.length === 0) return [];
    if (exploreItems) return exploreItems;
    return feedItems.filter((entry) => matchesSavedInterests(entry, savedInterests));
  }, [feedItems, savedInterests, exploreItems]);

  const visibleExploreItems = useMemo(() => {
    if (savedInterests.length === 0) return [];
    const q = debouncedSearch.trim();
    if (!q) return curatedExploreItems;
    return searchReelsAcrossFields(curatedExploreItems, q);
  }, [savedInterests.length, debouncedSearch, curatedExploreItems]);

  const effectiveSavedLibraryItems = librarySavedItems ?? libraryPartitions.savedItems;
  const effectiveGeneratedLibraryItems =
    libraryGeneratedItems ?? libraryPartitions.generatedItems;
  const savedTabCount =
    typeof librarySavedTotalCount === 'number'
      ? librarySavedTotalCount
      : libraryPartitions.savedItems.length;
  const generatedTabCount =
    typeof libraryGeneratedTotalCount === 'number'
      ? libraryGeneratedTotalCount
      : libraryPartitions.generatedItems.length;

  const visibleLibraryItems = useMemo(() => {
    const partition =
      libraryTab === 'saved' ? effectiveSavedLibraryItems : effectiveGeneratedLibraryItems;
    const q = debouncedSearch.trim();
    const filtered = q ? searchReelsAcrossFields(partition, q) : partition;
    if (librarySortMode === 'trend') {
      return [...filtered].sort((a, b) => (b.paper.trendScore ?? 0) - (a.paper.trendScore ?? 0));
    }
    return filtered;
  }, [
    libraryTab,
    effectiveSavedLibraryItems,
    effectiveGeneratedLibraryItems,
    debouncedSearch,
    librarySortMode,
  ]);

  const handleSaveInterestsFromModal = async (nextInterests: string[]) => {
    await onSaveInterests(nextInterests);
    setInterestsModalOpen(false);
  };

  if (mode === 'library' && !currentUser) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-12">
        <div className="max-w-lg mx-auto bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] mx-auto flex items-center justify-center">
            <Bookmark className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <span className="text-xs font-mono font-semibold text-[#4F46E5]">
              Personal Research Library
            </span>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#181C3A]">
              Sign In to Access Your Library
            </h1>
            <p className="text-xs sm:text-sm text-[#181C3A]/70 leading-relaxed">
              Sign in with Google to permanently sync your bookmarked reels and every research reel you generate across all your devices.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onSignIn}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold shadow-xs transition-colors"
            >
              <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sign in with Google</span>
            </button>
            <button
              type="button"
              onClick={onExploreAll}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A] transition-colors"
            >
              Browse Explore
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'explore') {
    const interestCount = savedInterests.length;
    const isSearching = debouncedSearch.trim().length > 0;
    const defaultGenTopic = debouncedSearch.trim() || savedInterests[0] || 'LLM Agents';

    return (
      <div className="flex flex-col w-full">
        {/* Identical Search + Generate Reel Top Bar as Feed + Filter by My Interests Button */}
        <InterestsBar
          onGenerateTopicReel={async (topic) => {
            await onGenerateTopicReel(topic);
          }}
          generatingTopic={generatingTopic}
          generationStep={generationStep}
          generationError={generationError}
          searchQuery={searchInput}
          onSearchChange={setSearchInput}
          searchPlaceholder="Search your curated reels..."
          defaultGenerateTopic={defaultGenTopic}
          prefillTopic={prefillTopic}
          onConsumePrefillTopic={consumePrefillTopic}
          rightSlot={
            <button
              type="button"
              onClick={handleOpenInterestsModal}
              data-testid="explore-filter-interests-btn"
              className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#181C3A] hover:bg-[#2A305E] text-white text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#A5B4FC] shrink-0" aria-hidden="true" />
              <span>
                Filter by My Interests{interestCount > 0 ? ` (${interestCount})` : ''}
              </span>
            </button>
          }
        />

        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
          {interestCount === 0 ? (
            /* Strict Empty State Before Any Interests Are Selected */
            <div className="max-w-lg mx-auto my-12 bg-white border border-[#181C3A]/15 rounded-3xl p-8 sm:p-10 text-center space-y-5 shadow-sm">
              <div className="w-14 h-14 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] mx-auto flex items-center justify-center">
                <Sparkles className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#181C3A]">
                  Personalize Your Explore Feed
                </h1>
                <p className="text-sm text-[#181C3A]/75 leading-relaxed">
                  Tell us your interests so we can curate reels you&apos;re interested in.
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenInterestsModal}
                data-testid="explore-select-interests-btn"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-semibold shadow-sm transition-colors"
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Select My Interests</span>
              </button>
            </div>
          ) : (
            <>
              {/* Compact Curated Header (NO old Fields/Live Topics sections) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#181C3A]/12 pb-4">
                <div className="space-y-1 min-w-0">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#181C3A]">
                    Curated For Your Interests
                  </h1>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EEF2FF] border border-[#4F46E5]/25 text-xs font-semibold text-[#3730A3]">
                      Showing {visibleExploreItems.length} curated{' '}
                      {visibleExploreItems.length === 1 ? 'reel' : 'reels'}
                    </span>
                    {isSearching && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput('');
                          setDebouncedSearch('');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                        Clear search
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap max-w-xl">
                  {savedInterests.slice(0, 6).map((label) => (
                    <span
                      key={label}
                      className="px-2.5 py-1 rounded-full bg-white border border-[#181C3A]/15 text-[11px] font-medium text-[#181C3A]"
                    >
                      {label}
                    </span>
                  ))}
                  {savedInterests.length > 6 && (
                    <button
                      type="button"
                      onClick={handleOpenInterestsModal}
                      className="px-2.5 py-1 rounded-full bg-[#F7F4ED] border border-[#4F46E5]/30 text-[11px] font-semibold text-[#4F46E5] hover:bg-[#EEF2FF]"
                    >
                      +{savedInterests.length - 6} more
                    </button>
                  )}
                </div>
              </div>

              {exploreLoading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#181C3A]/65">
                  <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" aria-hidden="true" />
                  <p className="text-xs font-medium">Loading reels for your interests...</p>
                </div>
              ) : visibleExploreItems.length === 0 ? (
                <div className="max-w-lg mx-auto my-10 bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-4 shadow-sm">
                  <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] mx-auto flex items-center justify-center">
                    <Search className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="font-display text-xl font-bold text-[#181C3A]">
                      {isSearching
                        ? 'No Curated Reels Match Your Search'
                        : 'No Reels Match Your Selected Interests Yet'}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#181C3A]/70 leading-relaxed">
                      {isSearching
                        ? `Nothing in your selected interests matched "${debouncedSearch.trim()}". Edit your interests or generate a fresh reel.`
                        : 'Try adding a few more fields or generate a brand-new research reel on one of your interests.'}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleOpenInterestsModal}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
                    >
                      Edit My Interests
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = debouncedSearch.trim() || savedInterests[0] || 'LLM Agents';
                        setPrefillTopic({ text: target, nonce: Date.now() });
                        void onGenerateTopicReel(target);
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Generate Reel for &lsquo;{defaultGenTopic}&rsquo;</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {visibleExploreItems.map((entry, idx) => {
                    const entryDocId = resolveReelDocId(entry);
                    return (
                      <ReelCard
                        key={entry.paper.id}
                        item={entry}
                        contextList={visibleExploreItems}
                        index={idx}
                        variant="compact"
                        isLiked={likedIds.includes(entryDocId) || likedIds.includes(entry.paper.id)}
                        isSaved={savedIds.includes(entryDocId) || savedIds.includes(entry.paper.id)}
                        onToggleLike={onToggleLike}
                        onToggleSave={onToggleSave}
                        onShareLink={onShareLink}
                        onNotify={onNotify}
                      />
                    );
                  })}
                </div>
              )}

              {(exploreHasMore ?? hasMoreReels) && (onLoadMoreExplore ?? onLoadMoreReels) && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={onLoadMoreExplore ?? onLoadMoreReels}
                    disabled={exploreLoadingMore ?? loadingMoreReels}
                    data-testid="explore-load-more-btn"
                    className="px-5 py-2.5 rounded-2xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#4F46E5] shadow-xs disabled:opacity-55 inline-flex items-center gap-2"
                  >
                    {(exploreLoadingMore ?? loadingMoreReels) && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {(exploreLoadingMore ?? loadingMoreReels)
                        ? 'Loading more reels...'
                        : 'Load More Reels'}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <InterestsPickerModal
          open={interestsModalOpen}
          initialInterests={savedInterests}
          allFields={allOpenAlexFields}
          allTopics={allLiveTopics}
          allReels={feedItems}
          onCancel={() => setInterestsModalOpen(false)}
          onSave={handleSaveInterestsFromModal}
          onGenerateReelForKeyword={async (exactKeyword) => {
            try {
              const result = await onGenerateTopicReel(exactKeyword, {
                openFullscreenOnSuccess: true,
              });
              return result !== false;
            } catch {
              return false;
            }
          }}
          generatingTopic={generatingTopic}
          generationStep={generationStep}
          generationError={generationError}
        />
      </div>
    );
  }

  /* Library Mode (Signed-In User) */
  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#181C3A]/12 pb-5">
        <div>
          <span className="text-xs font-mono font-semibold text-[#4F46E5]">
            Synced to Your Account
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#181C3A] mt-0.5">
            My Research Library
          </h1>
          <p className="text-xs text-[#181C3A]/70 mt-1">
            Revisit permanently bookmarked breakthroughs and every reel you have generated.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Library sections"
          className="inline-flex items-center p-1 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12 shrink-0 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === 'saved'}
            onClick={() => setLibraryTab('saved')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
              libraryTab === 'saved'
                ? 'bg-[#181C3A] text-white shadow-xs'
                : 'text-[#181C3A]/75 hover:text-[#181C3A]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Saved Reels</span>
            <span
              className={`font-mono text-[11px] px-1.5 py-0.5 rounded-full ${
                libraryTab === 'saved' ? 'bg-white/20 text-white' : 'bg-[#181C3A]/8 text-[#181C3A]/75'
              }`}
            >
              {savedTabCount}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={libraryTab === 'generated'}
            onClick={() => setLibraryTab('generated')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
              libraryTab === 'generated'
                ? 'bg-[#4F46E5] text-white shadow-xs'
                : 'text-[#181C3A]/75 hover:text-[#181C3A]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>My Generated Reels</span>
            <span
              className={`font-mono text-[11px] px-1.5 py-0.5 rounded-full ${
                libraryTab === 'generated' ? 'bg-white/20 text-white' : 'bg-[#181C3A]/8 text-[#181C3A]/75'
              }`}
            >
              {generatedTabCount}
            </span>
          </button>
        </div>
      </div>

      {/* Compact Library Search & Sort */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search
            className="w-3.5 h-3.5 text-[#181C3A]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="library-search" className="sr-only">
            Search your library
          </label>
          <input
            id="library-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search saved or generated reels..."
            className="w-full pl-8 pr-8 py-2 rounded-xl bg-white border border-[#181C3A]/15 text-xs text-[#181C3A] placeholder:text-[#181C3A]/45 focus:outline-none focus:border-[#4F46E5] [&::-webkit-search-cancel-button]:hidden"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedSearch('');
              }}
              aria-label="Clear library search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#181C3A]/50 hover:text-[#181C3A]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <label htmlFor="library-sort-mode" className="sr-only">
          Sort library
        </label>
        <select
          id="library-sort-mode"
          value={librarySortMode}
          onChange={(e) => setLibrarySortMode(e.target.value as 'newest' | 'trend')}
          className="px-3 py-2 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-medium text-[#181C3A]"
        >
          <option value="newest">Newest First</option>
          <option value="trend">Top Trending</option>
        </select>
      </div>

      {(libraryTab === 'saved' ? librarySavedLoading : libraryGeneratedLoading) ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#181C3A]/65">
          <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" aria-hidden="true" />
          <p className="text-xs font-medium">
            Loading {libraryTab === 'saved' ? 'saved' : 'generated'} reels...
          </p>
        </div>
      ) : visibleLibraryItems.length === 0 ? (
        <div className="max-w-lg mx-auto my-12 bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#4F46E5]/10 text-[#4F46E5] mx-auto flex items-center justify-center">
            {libraryTab === 'generated' ? (
              <Sparkles className="w-6 h-6" />
            ) : (
              <Compass className="w-6 h-6" />
            )}
          </div>
          <h2 className="font-display text-2xl font-bold text-[#181C3A]">
            {libraryTab === 'generated' ? 'No Generated Reels Yet' : 'No Saved Reels Yet'}
          </h2>
          <p className="text-xs text-[#181C3A]/70 leading-relaxed">
            {libraryTab === 'generated'
              ? 'Generate a research reel on any topic from Feed or Explore and it will automatically appear here.'
              : 'Bookmark reels from the Feed or Explore view to build your permanently synced research collection.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setDebouncedSearch('');
              onExploreAll();
            }}
            className="px-5 py-2.5 rounded-xl bg-[#4F46E5] text-white text-xs font-semibold hover:bg-[#4338CA]"
          >
            Browse Explore
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {visibleLibraryItems.map((entry, idx) => {
              const entryDocId = resolveReelDocId(entry);
              return (
                <ReelCard
                  key={entry.paper.id}
                  item={entry}
                  contextList={visibleLibraryItems}
                  index={idx}
                  variant="compact"
                  isLiked={likedIds.includes(entryDocId) || likedIds.includes(entry.paper.id)}
                  isSaved={savedIds.includes(entryDocId) || savedIds.includes(entry.paper.id)}
                  onToggleLike={onToggleLike}
                  onToggleSave={onToggleSave}
                  onShareLink={onShareLink}
                  onNotify={onNotify}
                />
              );
            })}
          </div>

          {(libraryTab === 'saved' ? librarySavedHasMore : libraryGeneratedHasMore) &&
            (libraryTab === 'saved' ? onLoadMoreLibrarySaved : onLoadMoreLibraryGenerated) && (
              <div className="pt-2 flex justify-center">
                <button
                  type="button"
                  onClick={
                    libraryTab === 'saved'
                      ? onLoadMoreLibrarySaved
                      : onLoadMoreLibraryGenerated
                  }
                  disabled={
                    libraryTab === 'saved'
                      ? librarySavedLoadingMore
                      : libraryGeneratedLoadingMore
                  }
                  data-testid="library-load-more-btn"
                  className="px-5 py-2.5 rounded-2xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#4F46E5] shadow-xs disabled:opacity-55 inline-flex items-center gap-2"
                >
                  {(libraryTab === 'saved'
                    ? librarySavedLoadingMore
                    : libraryGeneratedLoadingMore) && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {(
                      libraryTab === 'saved'
                        ? librarySavedLoadingMore
                        : libraryGeneratedLoadingMore
                    )
                      ? 'Loading more reels...'
                      : 'Load More Reels'}
                  </span>
                </button>
              </div>
            )}
        </>
      )}
    </div>
  );
};
