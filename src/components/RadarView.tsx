import React, { useMemo } from 'react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { Bookmark, Compass, Eye, LogIn, Sparkles } from 'lucide-react';
import type { FeedItem } from '../types/scholar';
import { useAuth } from '../contexts/AuthContext';
import {
  buildCuriosityRadarData,
  buildCuriosityRadarSummary,
} from '../lib/domainThemes';

interface RadarViewProps {
  feedItems: FeedItem[];
  watchedIds: string[];
  likedIds: string[];
  savedIds: string[];
  generatedIds: string[];
  onSignIn: () => void;
  onBrowseFeed: () => void;
  onBrowseExplore: () => void;
}

export const RadarView: React.FC<RadarViewProps> = ({
  feedItems,
  watchedIds,
  likedIds,
  savedIds,
  generatedIds,
  onSignIn,
  onBrowseFeed,
  onBrowseExplore,
}) => {
  const { currentUser, authActionBusy } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);

  const radarData = useMemo(
    () =>
      buildCuriosityRadarData(
        feedItems,
        watchedIds,
        likedIds,
        savedIds,
        generatedIds,
        currentUser?.uid ?? null
      ),
    [feedItems, watchedIds, likedIds, savedIds, generatedIds, currentUser?.uid]
  );

  const summary = useMemo(
    () =>
      buildCuriosityRadarSummary(
        feedItems,
        watchedIds,
        savedIds,
        generatedIds,
        currentUser?.uid ?? null
      ),
    [feedItems, watchedIds, savedIds, generatedIds, currentUser?.uid]
  );

  const hasActivity =
    summary.viewedCount > 0 || summary.savedCount > 0 || summary.generatedCount > 0;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="text-center space-y-1.5">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#181C3A]">
          Curiosity Radar
        </h1>
        <p className="text-xs sm:text-sm text-[#181C3A]/70 max-w-lg mx-auto">
          Your live research footprint mapped across every reel you watch, save, and generate.
        </p>
      </div>

      {!isSignedIn ? (
        <div className="max-w-lg mx-auto bg-white border border-[#181C3A]/15 rounded-3xl p-8 sm:p-10 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] mx-auto flex items-center justify-center">
            <Compass className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold text-[#181C3A]">
              Sign In to View Your Radar
            </h2>
            <p className="text-sm text-[#181C3A]/70 leading-relaxed">
              Sign in with Google to track every reel you watch, save, and generate and see your personal Curiosity Radar.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            disabled={authActionBusy}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#181C3A] hover:bg-[#2A305E] text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-60"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            <span>{authActionBusy ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      ) : !hasActivity ? (
        <div className="max-w-lg mx-auto bg-white border border-[#181C3A]/15 rounded-3xl p-8 sm:p-10 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] mx-auto flex items-center justify-center">
            <Sparkles className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold text-[#181C3A]">
              Your Curiosity Radar Is Waiting
            </h2>
            <p className="text-sm text-[#181C3A]/70 leading-relaxed">
              Watch, save, or generate your first research reel and your personal Curiosity Radar will map the fields you explore automatically.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onBrowseFeed}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs sm:text-sm font-semibold transition-colors"
            >
              Watch Reels in Feed
            </button>
            <button
              type="button"
              onClick={onBrowseExplore}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-[#181C3A] text-xs sm:text-sm font-semibold transition-colors"
            >
              Personalize Explore
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#181C3A]/15 rounded-3xl p-5 sm:p-8 shadow-sm space-y-6">
          <div className="h-[300px] sm:h-[360px] w-full" data-testid="curiosity-radar-chart">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="72%">
                <PolarGrid stroke="rgba(24,28,58,0.14)" />
                <PolarAngleAxis
                  dataKey="axis"
                  tick={{ fill: '#181C3A', fontSize: 12, fontWeight: 600 }}
                />
                <PolarRadiusAxis
                  angle={30}
                  domain={[0, 100]}
                  tick={false}
                  axisLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [`${String(value ?? 0)}%`, 'Curiosity Score']}
                  contentStyle={{
                    borderRadius: '14px',
                    border: '1px solid rgba(24,28,58,0.15)',
                    fontSize: '12px',
                  }}
                />
                <Radar
                  name="Curiosity"
                  dataKey="score"
                  stroke="#4F46E5"
                  strokeWidth={2.5}
                  fill="#6366F1"
                  fillOpacity={0.32}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>

          {/* Summary Pills: Viewed, Saved, Generated */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4 max-w-xl mx-auto">
            <div className="rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12 px-3 py-3 text-center space-y-0.5">
              <div className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-[#181C3A]/65">
                <Eye className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>Viewed</span>
              </div>
              <div className="font-mono text-xl sm:text-2xl font-bold text-[#181C3A]">
                {summary.viewedCount}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12 px-3 py-3 text-center space-y-0.5">
              <div className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-[#181C3A]/65">
                <Bookmark className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>Saved</span>
              </div>
              <div className="font-mono text-xl sm:text-2xl font-bold text-[#181C3A]">
                {summary.savedCount}
              </div>
            </div>

            <div className="rounded-2xl bg-[#EEF2FF] border border-[#4F46E5]/20 px-3 py-3 text-center space-y-0.5">
              <div className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-[#3730A3]">
                <Sparkles className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>Generated</span>
              </div>
              <div className="font-mono text-xl sm:text-2xl font-bold text-[#4F46E5]">
                {summary.generatedCount}
              </div>
            </div>
          </div>

          {/* Top Fields Explored */}
          {summary.topFields.length > 0 && (
            <div className="pt-2 border-t border-[#181C3A]/10 space-y-2.5 text-center">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wide text-[#181C3A]/55">
                Top Fields Explored
              </h2>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {summary.topFields.map((entry) => (
                  <span
                    key={entry.field}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F7F4ED] border border-[#181C3A]/12 text-xs font-semibold text-[#181C3A]"
                  >
                    <span>{entry.field}</span>
                    <span className="font-mono text-[11px] text-[#4F46E5]">{entry.count}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
