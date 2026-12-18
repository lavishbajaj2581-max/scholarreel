import React, { useEffect, useMemo, useState } from 'react';
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import {
  CheckCircle2,
  Compass,
  Database,
  LogIn,
  LogOut,
  RefreshCw,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import {
  RESEARCH_FIELDS,
  type AgentConfig,
  type FeedItem,
  type UserProfile,
} from '../types/scholar';
import {
  DEFAULT_AGENT_CONFIG,
  loadAgentConfig,
  publishPaperAndReelToFirestore,
  saveAgentConfig,
} from '../lib/firebase';
import { buildCuriosityRadarData } from '../lib/domainThemes';
import { toDoiSlug } from '../lib/reelLogic';
import { formatFriendlyAiError, isQuotaMessage } from '../lib/aiErrors';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  userProfile: UserProfile | null;
  adminClaimStatus: { claimed: boolean; adminUid: string | null };
  feedItems: FeedItem[];
  watchedIds: string[];
  likedIds: string[];
  savedIds: string[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onClaimAdmin: () => Promise<void>;
  onSeedDemoReels: () => Promise<number>;
  onRefreshFeed: () => Promise<void>;
  onInjectLocalDemoReels: () => void;
  onOpenOnboarding: () => void;
  onOpenAdminStudio?: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  userProfile,
  adminClaimStatus,
  feedItems,
  watchedIds,
  likedIds,
  savedIds,
  onSignIn,
  onSignOut,
  onClaimAdmin,
  onSeedDemoReels,
  onRefreshFeed,
  onInjectLocalDemoReels,
  onOpenOnboarding,
  onOpenAdminStudio,
}) => {
  const [seeding, setSeeding] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [agentConfig, setAgentConfig] = useState<AgentConfig>(DEFAULT_AGENT_CONFIG);
  const [savingAgent, setSavingAgent] = useState(false);
  const [scouting, setScouting] = useState(false);
  const [generatingSlug, setGeneratingSlug] = useState<string | null>(null);
  const [synthDomain, setSynthDomain] = useState<string>('AI & ML');
  const [synthKeyword, setSynthKeyword] = useState<string>('mixture of experts');
  const [scoutResults, setScoutResults] = useState<{
    shortlist: Array<{
      doiSlug: string;
      rank: number;
      audienceHook: string;
      rationale: string;
    }>;
    shortlistedPapers: Array<{
      doi: string;
      doiSlug: string;
      title: string;
      abstract: string;
      authors: string[];
      year: number;
      publishedAt: string;
      venue: string;
      isPreprint: boolean;
      openAccessLicense: string;
      domain: string;
      field: string;
      topics: string[];
      citations: number;
      trendScore: number;
      sourceUrl: string;
      pdfUrl: string;
      sourceProvider: 'OpenAlex' | 'arXiv';
    }>;
    stats?: {
      fetchedCount: number;
      openAlexCount: number;
      arxivCount: number;
      filteredOutCount: number;
    };
  } | null>(null);

  const radarData = useMemo(
    () => buildCuriosityRadarData(feedItems, watchedIds, likedIds, savedIds),
    [feedItems, watchedIds, likedIds, savedIds]
  );

  useEffect(() => {
    if (!open || !userProfile?.isAdmin) return;
    let active = true;
    loadAgentConfig()
      .then((cfg) => {
        if (active && cfg) setAgentConfig(cfg);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, userProfile?.isAdmin]);

  if (!open) return null;

  const handleSeedClick = async () => {
    setErrorBanner(null);
    setStatusBanner(null);
    setSeeding(true);
    try {
      if (!userProfile) {
        onInjectLocalDemoReels();
        setStatusBanner(
          'Loaded all 5 demo reels into your live session feed. Sign in as workspace admin to persist them to Cloud Firestore.'
        );
        return;
      }
      if (!userProfile.isAdmin) {
        onInjectLocalDemoReels();
        setErrorBanner(
          'Writing to Firestore requires workspace admin permission. Claim Admin above first if no admin exists yet; loaded demo reels locally for preview.'
        );
        return;
      }
      const count = await onSeedDemoReels();
      await onRefreshFeed();
      setStatusBanner(`Seeded ${count} rich multi-scene research reels into Cloud Firestore.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to seed demo reels.');
    } finally {
      setSeeding(false);
    }
  };

  const handleClaimAdmin = async () => {
    setErrorBanner(null);
    setStatusBanner(null);
    setClaiming(true);
    try {
      await onClaimAdmin();
      setStatusBanner('Workspace Admin privileges claimed and verified in Firestore.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to claim admin role.');
    } finally {
      setClaiming(false);
    }
  };

  const handleSaveAgentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      await saveAgentConfig(agentConfig);
      setStatusBanner('Agent discovery schedule saved to Firestore (agent_config/global).');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save agent configuration.');
    } finally {
      setSavingAgent(false);
    }
  };

  const handleScoutShortlist = async () => {
    setScouting(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const existingDoiSlugs = feedItems.map((entry) => entry.paper.id);
      const res = await fetch('/api/agents/scout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetDomains: [synthDomain],
          customKeywords: synthKeyword.trim() ? [synthKeyword.trim()] : [],
          existingDoiSlugs,
          maxCandidates: 12,
        }),
      });
      const data = (await res.json()) as {
        shortlist?: Array<{
          doiSlug: string;
          rank: number;
          audienceHook: string;
          rationale: string;
        }>;
        shortlistedPapers?: NonNullable<typeof scoutResults>['shortlistedPapers'];
        stats?: NonNullable<typeof scoutResults>['stats'];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Scout & Curator agents failed.');
      }
      const papers = data.shortlistedPapers ?? [];
      setScoutResults({
        shortlist: data.shortlist ?? [],
        shortlistedPapers: papers,
        stats: data.stats,
      });
      setStatusBanner(
        papers.length > 0
          ? `Scout & Curator screened ${data.stats?.fetchedCount ?? papers.length} open-access works and shortlisted ${papers.length} standout papers.`
          : 'No net-new papers found matching those criteria.'
      );
    } catch (err) {
      setErrorBanner(formatFriendlyAiError(err, 'Scout failed.'));
    } finally {
      setScouting(false);
    }
  };

  const handleGenerateAndPublish = async (
    paper: NonNullable<typeof scoutResults>['shortlistedPapers'][number]
  ) => {
    setGeneratingSlug(paper.doiSlug);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const genRes = await fetch('/api/agents/generate-reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paper }),
      });
      const genData = (await genRes.json()) as {
        paper?: FeedItem['paper'];
        reel?: FeedItem['reel'];
        factCheckScore?: number;
        warnings?: string[];
        correctionsApplied?: number;
        error?: string;
      };
      if (!genRes.ok || !genData.reel) {
        throw new Error(genData.error ?? 'Multi-agent reel generation failed.');
      }

      const slug = toDoiSlug(paper.doi);
      const item: FeedItem = {
        paper: {
          ...paper,
          ...(genData.paper ?? {}),
          id: slug,
          status: agentConfig.autoPublish ? 'published' : 'draft',
        },
        reel: {
          ...genData.reel,
          id: slug,
          paperId: slug,
          title: paper.title,
          flaggedCount: 0,
          viewCount: 1,
          publishedAt: paper.publishedAt,
        },
      };

      await publishPaperAndReelToFirestore(item);
      await saveAgentConfig({
        ...agentConfig,
        lastCrawlAt: new Date().toISOString(),
      });
      await onRefreshFeed();
      setStatusBanner(
        `Generated 10-scene reel for "${paper.title}" (Critic Score: ${genData.factCheckScore ?? item.reel.factCheckScore}%, Corrections: ${genData.correctionsApplied ?? 0}).`
      );
    } catch (err) {
      setErrorBanner(formatFriendlyAiError(err, 'Reel generation & publish failed.'));
    } finally {
      setGeneratingSlug(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-drawer-title"
      className="fixed inset-0 z-50 bg-[#181C3A]/55 flex justify-end"
    >
      <div className="w-full max-w-lg bg-[#F7F4ED] border-l border-[#181C3A]/15 h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#181C3A]/12 pb-4">
          <div>
            <h2 id="settings-drawer-title" className="font-display text-xl font-bold text-[#181C3A]">
              Workspace & Curiosity Radar
            </h2>
            <p className="text-xs text-[#181C3A]/65 mt-0.5">
              Reading profile, demo dataset seeding, and autonomous paper curation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings drawer"
            className="p-2 rounded-xl text-[#181C3A]/65 hover:text-[#181C3A] hover:bg-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {statusBanner && (
          <div
            role="status"
            className="p-3.5 rounded-2xl bg-[#ECFDF5] border border-[#10B981]/40 text-xs font-medium text-[#065F46] flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusBanner}</span>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className={`p-3.5 rounded-2xl text-xs font-medium ${
              isQuotaMessage(errorBanner)
                ? 'bg-[#FFF7ED] border border-[#F97316]/40 text-[#9A3412]'
                : 'bg-[#FFF1F2] border border-[#F43F5E]/40 text-[#BE123C]'
            }`}
          >
            {errorBanner}
          </div>
        )}

        {/* Curiosity Radar (Recharts RadarChart) */}
        <section className="space-y-3 bg-white border border-[#181C3A]/15 rounded-3xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#181C3A]/75 flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-[#4F46E5]" />
              Curiosity Radar
            </h3>
            <span className="text-[11px] font-mono text-[#181C3A]/65 tabular-nums">
              {watchedIds.length} watched · {savedIds.length} saved
            </span>
          </div>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} cx="50%" cy="52%" outerRadius="70%">
                <PolarGrid stroke="rgba(24,28,58,0.14)" />
                <PolarAngleAxis dataKey="axis" tick={{ fill: '#181C3A', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(24,28,58,0.18)',
                    borderRadius: '12px',
                    fontSize: '11px',
                    color: '#181C3A',
                  }}
                />
                <Radar
                  name="Curiosity Score"
                  dataKey="score"
                  stroke="#4F46E5"
                  fill="#06B6D4"
                  fillOpacity={0.34}
                  strokeWidth={2}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Account & Personalization */}
        <section className="space-y-3 bg-white border border-[#181C3A]/15 rounded-3xl p-4 shadow-xs">
          <h3 className="text-xs font-semibold text-[#181C3A]/75">
            Researcher Account
          </h3>
          {userProfile ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#181C3A]">{userProfile.displayName}</div>
                  <div className="text-xs text-[#181C3A]/65">{userProfile.email}</div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    userProfile.isAdmin
                      ? 'bg-[#4F46E5]/10 border-[#4F46E5]/40 text-[#3730A3]'
                      : 'bg-[#F7F4ED] border-[#181C3A]/15 text-[#181C3A]/75'
                  }`}
                >
                  {userProfile.isAdmin ? 'Admin' : 'Member'}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOnboarding();
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
                >
                  Edit Interests & Brain Mode
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#181C3A]/40 text-xs font-semibold text-[#181C3A]/80"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[#181C3A]/75 leading-relaxed">
                Sign in with Google to save reels, claim workspace admin if none exists yet, and sync your preferences to Cloud Firestore.
              </p>
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#181C3A] text-white hover:bg-[#2A305E] text-xs font-semibold"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign in with Google
              </button>
            </div>
          )}
        </section>

        {/* Automatic First-Admin Bootstrap */}
        <section className="space-y-3 bg-white border border-[#181C3A]/15 rounded-3xl p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#181C3A]/75 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[#7C3AED]" />
              First-Admin Bootstrap
            </h3>
            <span className="text-[11px] font-mono text-[#181C3A]/60">
              {adminClaimStatus.claimed ? 'Claimed' : 'Unclaimed'}
            </span>
          </div>

          {!adminClaimStatus.claimed ? (
            <div className="space-y-2.5">
              <p className="text-xs text-[#181C3A]/75 leading-relaxed">
                No workspace admin has been claimed yet. The first signed-in researcher can bootstrap admin privileges atomically.
              </p>
              {userProfile ? (
                <button
                  type="button"
                  onClick={() => void handleClaimAdmin()}
                  disabled={claiming}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7C3AED] text-white hover:bg-[#6D28D9] text-xs font-semibold disabled:opacity-60"
                >
                  <Shield className="w-3.5 h-3.5" />
                  {claiming ? 'Claiming Admin...' : 'Claim Workspace Admin'}
                </button>
              ) : (
                <p className="text-xs font-medium text-[#4F46E5]">
                  Sign in with Google above to claim admin access.
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#181C3A]/70">
              {userProfile?.isAdmin
                ? 'You hold workspace administrator privileges for seeding and paper synthesis.'
                : 'Workspace administration has already been claimed by the founding curator.'}
            </p>
          )}
        </section>

        {/* Seed 5 Demo Reels */}
        <section className="space-y-3 bg-white border border-[#181C3A]/15 rounded-3xl p-4 shadow-xs">
          <h3 className="text-xs font-semibold text-[#181C3A]/75 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-[#10B981]" />
            Demo Research Library
          </h3>
          <p className="text-xs text-[#181C3A]/75 leading-relaxed">
            Populate 5 multi-scene animated research reels covering AI & ML, Solid-State Batteries, CRISPR Bridge Recombinases, Boreal Climate Permafrost, and Neutral-Atom Quantum Memory.
          </p>
          <button
            type="button"
            onClick={() => void handleSeedClick()}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#10B981] text-white hover:bg-[#059669] text-xs font-semibold transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
            {seeding ? 'Seeding 5 Demo Reels...' : 'Seed 5 Demo Reels'}
          </button>
        </section>

        {/* Admin Agent Config & Live Paper Synthesis */}
        {userProfile?.isAdmin && (
          <section className="space-y-4 bg-white border border-[#181C3A]/15 rounded-3xl p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#181C3A]/75 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#4F46E5]" />
                Live Paper Discovery &amp; Gemini Reel Synthesis
              </h3>
              {onOpenAdminStudio && (
                <button
                  type="button"
                  onClick={onOpenAdminStudio}
                  className="px-2.5 py-1 rounded-lg bg-[#181C3A] text-white hover:bg-[#2A305E] text-[11px] font-semibold whitespace-nowrap"
                >
                  Open Admin Studio
                </button>
              )}
            </div>

            <div className="space-y-2.5 p-3.5 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="synth-domain" className="block text-[11px] font-medium text-[#181C3A]/70 mb-1">
                    Domain
                  </label>
                  <select
                    id="synth-domain"
                    value={synthDomain}
                    onChange={(e) => setSynthDomain(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs text-[#181C3A]"
                  >
                    {RESEARCH_FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="synth-keyword" className="block text-[11px] font-medium text-[#181C3A]/70 mb-1">
                    Focus Keyword
                  </label>
                  <input
                    id="synth-keyword"
                    type="text"
                    value={synthKeyword}
                    onChange={(e) => setSynthKeyword(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs text-[#181C3A]"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleScoutShortlist()}
                disabled={scouting || Boolean(generatingSlug)}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] text-xs font-semibold disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {scouting
                  ? 'Agent 1 & 2: Scouting OpenAlex/arXiv...'
                  : 'Scout & Curate Top Papers'}
              </button>

              {scoutResults && scoutResults.shortlistedPapers.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-[11px] font-mono text-[#181C3A]/65">
                    Curator Shortlist ({scoutResults.shortlistedPapers.length})
                  </div>
                  {scoutResults.shortlistedPapers.map((cand) => {
                    const pick = scoutResults.shortlist.find((s) => s.doiSlug === cand.doiSlug);
                    const isGenerating = generatingSlug === cand.doiSlug;
                    return (
                      <div
                        key={cand.doiSlug}
                        className="bg-white border border-[#181C3A]/15 rounded-xl p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                          <span className="text-[#4F46E5] font-semibold">
                            {cand.sourceProvider} · Trend {cand.trendScore}
                          </span>
                          <span className="text-[#181C3A]/60">{cand.publishedAt}</span>
                        </div>
                        <div className="text-xs font-bold text-[#181C3A] leading-snug">
                          {cand.title}
                        </div>
                        {pick?.rationale && (
                          <p className="text-[11px] text-[#181C3A]/70 leading-snug">
                            {pick.rationale}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleGenerateAndPublish(cand)}
                          disabled={Boolean(generatingSlug)}
                          className="w-full mt-1 px-3 py-1.5 rounded-lg bg-[#181C3A] text-white hover:bg-[#2A305E] text-[11px] font-semibold disabled:opacity-55"
                        >
                          {isGenerating
                            ? 'Agent 3 & 4: Scripting + Critic Audit (~15s)...'
                            : 'Generate & Fact-Check Reel'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form onSubmit={handleSaveAgentConfig} className="space-y-3 pt-2 border-t border-[#181C3A]/10">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="agent-refresh-hrs" className="block text-[11px] font-medium text-[#181C3A]/70 mb-1">
                    Refresh Interval (hrs)
                  </label>
                  <input
                    id="agent-refresh-hrs"
                    type="number"
                    min={1}
                    max={168}
                    value={agentConfig.autoRefreshHours}
                    onChange={(e) =>
                      setAgentConfig((prev) => ({
                        ...prev,
                        autoRefreshHours: Number(e.target.value) || 6,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-mono text-[#181C3A]"
                  />
                </div>
                <div>
                  <label htmlFor="agent-batch-size" className="block text-[11px] font-medium text-[#181C3A]/70 mb-1">
                    Papers Per Batch
                  </label>
                  <input
                    id="agent-batch-size"
                    type="number"
                    min={1}
                    max={20}
                    value={agentConfig.papersPerBatch}
                    onChange={(e) =>
                      setAgentConfig((prev) => ({
                        ...prev,
                        papersPerBatch: Number(e.target.value) || 2,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-mono text-[#181C3A]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#181C3A]/85">
                <input
                  type="checkbox"
                  checked={agentConfig.autoPublish}
                  onChange={(e) =>
                    setAgentConfig((prev) => ({ ...prev, autoPublish: e.target.checked }))
                  }
                  className="rounded border-[#181C3A]/30 accent-[#4F46E5]"
                />
                Auto-publish synthesized reels immediately
              </label>

              <button
                type="submit"
                disabled={savingAgent}
                className="px-3.5 py-1.5 rounded-xl bg-[#181C3A] text-white hover:bg-[#2A305E] text-xs font-semibold"
              >
                {savingAgent ? 'Saving...' : 'Save Agent Schedule'}
              </button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
};
