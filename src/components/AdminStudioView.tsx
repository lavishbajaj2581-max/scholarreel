import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Lock,
  Mail,
  MessageSquareText,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { OPENALEX_TAXONOMY } from '../data/openalexTaxonomy';
import type {
  AgentConfig,
  ExplanationDepth,
  FeedbackEntry,
  FeedbackStatus,
  FeedItem,
  PlaybackSpeed,
  ReelFlag,
  UserProfile,
} from '../types/scholar';
import { isAutoFreshnessDue } from '../lib/agentPipeline';
import { getDomainTheme } from '../lib/domainThemes';
import { formatDuration, getSceneStartSecond, resolveTimelineAtSecond } from '../lib/reelLogic';
import {
  deleteFeedbackEntry,
  fetchFeedbackInboxForAdmin,
  updateFeedbackStatus,
} from '../lib/firebase';
import { AnimatedReelPlayer } from './AnimatedReelPlayer';
import { ErrorBoundary } from './ErrorBoundary';
import { AdminQueueSkeleton } from './LoadingSkeletons';

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  step: 'dedup' | 'scout' | 'generate' | 'cooldown' | 'publish' | 'done' | 'error';
  message: string;
}

interface AdminStudioViewProps {
  userProfile: UserProfile | null;
  onSignIn: () => Promise<void>;
  onBackToFeed: () => void;
  agentConfig: AgentConfig;
  onSaveConfig: (next: AgentConfig) => Promise<void>;
  autoRunOnStale: boolean;
  onToggleAutoRunOnStale: (enabled: boolean) => void;
  cycleRunning: boolean;
  cooldownRemainingSec: number;
  cycleLogs: AgentLogEntry[];
  onRunCycleNow: () => Promise<void>;
  adminItems: FeedItem[];
  adminLoading: boolean;
  onRefreshAdminQueue: () => Promise<void>;
  onApproveDraft: (paperId: string) => Promise<void>;
  onDeleteItem: (paperId: string) => Promise<void>;
  openFlags: ReelFlag[];
  onResolveFlag: (reelId: string, flagId: string) => Promise<void>;
  criticWarningsById: Record<string, string[]>;
  onNotify: (msg: string) => void;
}

export const AdminStudioView: React.FC<AdminStudioViewProps> = ({
  userProfile,
  onSignIn,
  onBackToFeed,
  agentConfig,
  onSaveConfig,
  autoRunOnStale,
  onToggleAutoRunOnStale,
  cycleRunning,
  cooldownRemainingSec,
  cycleLogs,
  onRunCycleNow,
  adminItems,
  adminLoading,
  onRefreshAdminQueue,
  onApproveDraft,
  onDeleteItem,
  openFlags,
  onResolveFlag,
  criticWarningsById,
  onNotify,
}) => {
  const [draftConfig, setDraftConfig] = useState<AgentConfig>(agentConfig);
  const [newKeyword, setNewKeyword] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [queueTab, setQueueTab] = useState<'drafts' | 'flagged' | 'published' | 'feedback'>('drafts');
  const [previewItem, setPreviewItem] = useState<FeedItem | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const isAdminUser = Boolean(
    userProfile && (userProfile.isAdmin === true || userProfile.role === 'admin')
  );

  // Admin-only User Feedback Inbox state (never fetched for non-admins)
  const [feedbackItems, setFeedbackItems] = useState<FeedbackEntry[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackFilter, setFeedbackFilter] = useState<'all' | 'new' | 'reviewed'>('all');
  const [feedbackBusyId, setFeedbackBusyId] = useState<string | null>(null);
  const [copiedEmailId, setCopiedEmailId] = useState<string | null>(null);

  const loadFeedbackInbox = useCallback(
    async (skipCache = false) => {
      if (!isAdminUser) return;
      setFeedbackLoading(true);
      setFeedbackError(null);
      try {
        const rows = await fetchFeedbackInboxForAdmin({ maxItems: 100, skipCache });
        setFeedbackItems(rows);
      } catch (err) {
        setFeedbackError(
          err instanceof Error ? err.message : 'Unable to load user feedback right now.'
        );
      } finally {
        setFeedbackLoading(false);
      }
    },
    [isAdminUser]
  );

  useEffect(() => {
    if (!isAdminUser) return;
    void loadFeedbackInbox(false);
  }, [isAdminUser, loadFeedbackInbox]);

  // Preview player local playback state
  const [previewElapsedSec, setPreviewElapsedSec] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewSpeed, setPreviewSpeed] = useState<PlaybackSpeed>(1);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [previewDepth, setPreviewDepth] = useState<ExplanationDepth>('practitioner');

  React.useEffect(() => {
    setDraftConfig(agentConfig);
  }, [agentConfig]);

  React.useEffect(() => {
    if (!previewPlaying || !previewItem) return;
    const total = previewItem.reel.scenes.reduce((sum, s) => sum + s.durationSec, 0);
    const id = window.setInterval(() => {
      setPreviewElapsedSec((cur) => {
        if (cur + 1 >= total) {
          setPreviewPlaying(false);
          return total;
        }
        return cur + 1;
      });
    }, Math.max(250, Math.round(1000 / previewSpeed)));
    return () => window.clearInterval(id);
  }, [previewPlaying, previewItem, previewSpeed]);

  const flagsByReelId = useMemo(() => {
    const map: Record<string, ReelFlag[]> = {};
    for (const flag of openFlags) {
      if (!map[flag.reelId]) map[flag.reelId] = [];
      map[flag.reelId].push(flag);
    }
    return map;
  }, [openFlags]);

  const draftItems = useMemo(
    () => adminItems.filter((item) => item.paper.status === 'draft'),
    [adminItems]
  );
  const flaggedItems = useMemo(
    () =>
      adminItems.filter(
        (item) => item.reel.flaggedCount > 0 || (flagsByReelId[item.paper.id]?.length ?? 0) > 0
      ),
    [adminItems, flagsByReelId]
  );
  const publishedItems = useMemo(
    () => adminItems.filter((item) => item.paper.status === 'published'),
    [adminItems]
  );

  const newFeedbackCount = useMemo(
    () => feedbackItems.filter((entry) => entry.status === 'new').length,
    [feedbackItems]
  );

  const filteredFeedbackItems = useMemo(() => {
    if (feedbackFilter === 'new') return feedbackItems.filter((e) => e.status === 'new');
    if (feedbackFilter === 'reviewed') return feedbackItems.filter((e) => e.status === 'reviewed');
    return feedbackItems;
  }, [feedbackItems, feedbackFilter]);

  if (!isAdminUser) {
    return (
      <div className="max-w-lg mx-auto my-14 px-4">
        <section className="bg-white border border-[#181C3A]/15 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#181C3A]/8 text-[#181C3A] mx-auto flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#181C3A]">
            Admin Access Required
          </h1>
          <p className="text-xs text-[#181C3A]/70 leading-relaxed">
            The Autonomous Agent Studio is restricted to verified workspace administrators
            (users with <code className="font-mono">isAdmin == true</code>).
          </p>
          <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
            {!userProfile && (
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="px-4 py-2 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E]"
              >
                Sign in with Google
              </button>
            )}
            <button
              type="button"
              onClick={onBackToFeed}
              className="px-4 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#4F46E5]"
            >
              Return to Feed
            </button>
          </div>
        </section>
      </div>
    );
  }

  const freshness = isAutoFreshnessDue(draftConfig.lastCrawlAt, draftConfig.autoRefreshHours);

  const toggleDomain = (domain: string) => {
    setDraftConfig((prev) => {
      const exists = prev.targetDomains.includes(domain);
      if (exists && prev.targetDomains.length <= 1) {
        onNotify('Keep at least one target domain enabled.');
        return prev;
      }
      const next = exists
        ? prev.targetDomains.filter((d) => d !== domain)
        : [...prev.targetDomains, domain];
      return { ...prev, targetDomains: next };
    });
  };

  const handleAddKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newKeyword.trim().slice(0, 40);
    if (!cleaned) return;
    setDraftConfig((prev) => ({
      ...prev,
      customKeywords: prev.customKeywords.includes(cleaned)
        ? prev.customKeywords
        : [...prev.customKeywords, cleaned].slice(0, 20),
    }));
    setNewKeyword('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await onSaveConfig(draftConfig);
      onNotify('Autonomous pipeline config saved to agent_config/global.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save agent config.');
    } finally {
      setSavingConfig(false);
    }
  };

  const activeQueue =
    queueTab === 'drafts'
      ? draftItems
      : queueTab === 'flagged'
        ? flaggedItems
        : publishedItems;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header Ribbon */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#181C3A]/12 pb-5">
        <div>
          <div className="text-xs font-mono font-semibold text-[#4F46E5] flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            Admin Control Room · Free-Tier Orchestrator
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#181C3A] mt-0.5">
            Autonomous Agent Studio
          </h1>
          <p className="text-xs text-[#181C3A]/70 mt-1">
            Configure multi-agent scouting schedules, run sequential synthesis cycles with 15s RPM cooldowns, and audit drafts before publishing.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void onRefreshAdminQueue()}
            disabled={adminLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#4F46E5] whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
            Sync Queues
          </button>
          <button
            type="button"
            onClick={() => void onRunCycleNow()}
            disabled={cycleRunning}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:opacity-60 text-xs font-semibold shadow-xs whitespace-nowrap shrink-0"
          >
            <Bot className={`w-4 h-4 ${cycleRunning ? 'animate-pulse' : ''}`} />
            {cycleRunning
              ? cooldownRemainingSec > 0
                ? `Cooldown (${cooldownRemainingSec}s)...`
                : 'Agent Cycle Running...'
              : 'Run Autonomous Agent Cycle Now'}
          </button>
        </div>
      </div>

      {/* Status Overview Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#181C3A]/60">Last Crawl</div>
          <div className="text-sm font-mono font-bold text-[#181C3A] mt-1 tabular-nums">
            {freshness.hoursSinceLastCrawl === null
              ? 'Never'
              : `${freshness.hoursSinceLastCrawl}h ago`}
          </div>
          <div className="text-[11px] text-[#181C3A]/65 mt-0.5">
            {freshness.due ? 'Fresh batch due' : `Every ${draftConfig.autoRefreshHours}h`}
          </div>
        </div>
        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#181C3A]/60">Draft Review Queue</div>
          <div className="text-2xl font-mono font-bold text-[#4F46E5] mt-1 tabular-nums">
            {draftItems.length}
          </div>
          <div className="text-[11px] text-[#181C3A]/65">Awaiting approval</div>
        </div>
        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#181C3A]/60">Flagged Reels</div>
          <div className="text-2xl font-mono font-bold text-[#F97316] mt-1 tabular-nums">
            {flaggedItems.length}
          </div>
          <div className="text-[11px] text-[#181C3A]/65">Community accuracy checks</div>
        </div>
        <div className="bg-white border border-[#181C3A]/15 rounded-2xl p-4">
          <div className="text-[11px] font-mono text-[#181C3A]/60">Published Catalog</div>
          <div className="text-2xl font-mono font-bold text-[#10B981] mt-1 tabular-nums">
            {publishedItems.length}
          </div>
          <div className="text-[11px] text-[#181C3A]/65">Live in discovery feed</div>
        </div>
      </div>

      {/* Main Split: Pipeline Controls + Live Progress Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Pipeline Controls (agent_config/global) */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="lg:col-span-7 bg-white border border-[#181C3A]/15 rounded-3xl p-5 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#181C3A]/10 pb-3">
            <h2 className="font-display text-lg font-bold text-[#181C3A]">
              Pipeline Controls
            </h2>
            <span className="text-[11px] font-mono text-[#181C3A]/55">
              agent_config/global
            </span>
          </div>

          {/* Target Domains (All 4 OpenAlex Domains & 26 Fields) */}
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold text-[#181C3A]">
              Target Research Domains &amp; Fields ({draftConfig.targetDomains.length}/20)
            </span>
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {OPENALEX_TAXONOMY.map((group) => {
                const domainActive = draftConfig.targetDomains.includes(group.domain);
                const theme = getDomainTheme(group.domain);
                return (
                  <div
                    key={group.domain}
                    className="rounded-2xl bg-[#F7F4ED]/60 border border-[#181C3A]/10 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#181C3A]">{group.domain}</span>
                      <button
                        type="button"
                        onClick={() => toggleDomain(group.domain)}
                        aria-pressed={domainActive}
                        style={
                          domainActive
                            ? { backgroundColor: theme.primary, borderColor: theme.primary, color: '#FFFFFF' }
                            : undefined
                        }
                        className={`px-2 py-0.5 rounded-lg border text-[10px] font-semibold transition-colors ${
                          domainActive
                            ? 'shadow-xs'
                            : 'bg-white border-[#181C3A]/15 text-[#181C3A]/75 hover:border-[#181C3A]/35'
                        }`}
                      >
                        {domainActive ? 'Broad Domain On' : '+ Broad Domain'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {group.fields.map((field) => {
                        const active = draftConfig.targetDomains.includes(field);
                        return (
                          <button
                            key={field}
                            type="button"
                            onClick={() => toggleDomain(field)}
                            aria-pressed={active}
                            style={
                              active
                                ? { backgroundColor: theme.primary, borderColor: theme.primary, color: '#FFFFFF' }
                                : undefined
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                              active
                                ? 'shadow-xs'
                                : 'bg-white border-[#181C3A]/12 text-[#181C3A]/80 hover:border-[#181C3A]/35'
                            }`}
                          >
                            {field}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom Topic Keywords */}
          <div className="space-y-2">
            <label htmlFor="admin-keyword-input" className="block text-xs font-semibold text-[#181C3A]">
              Monitored Custom Keywords
            </label>
            <div className="flex flex-wrap gap-1.5">
              {draftConfig.customKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-medium text-[#181C3A]"
                >
                  {kw}
                  <button
                    type="button"
                    onClick={() =>
                      setDraftConfig((prev) => ({
                        ...prev,
                        customKeywords: prev.customKeywords.filter((k) => k !== kw),
                      }))
                    }
                    aria-label={`Remove keyword ${kw}`}
                    className="text-[#181C3A]/50 hover:text-[#181C3A]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                id="admin-keyword-input"
                type="text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddKeyword(e);
                  }
                }}
                placeholder="Add topic keyword (e.g. solid-state electrolyte, mechanistic interpretability)..."
                className="flex-1 px-3 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs text-[#181C3A] focus:outline-none focus:border-[#4F46E5]"
              />
              <button
                type="button"
                onClick={(e) => handleAddKeyword(e)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#181C3A] text-white text-xs font-semibold hover:bg-[#2A305E] shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Keyword
              </button>
            </div>
          </div>

          {/* Batch Size & Freshness Interval */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#181C3A]">
                Papers Per Batch (Free-Tier Safe)
              </span>
              <div className="inline-flex p-1 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 gap-1">
                {[1, 2, 3].map((count) => {
                  const selected = draftConfig.papersPerBatch === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() =>
                        setDraftConfig((prev) => ({ ...prev, papersPerBatch: count }))
                      }
                      className={`px-4 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors ${
                        selected
                          ? 'bg-[#181C3A] text-white'
                          : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                      }`}
                    >
                      {count} {count === 1 ? 'paper' : 'papers'}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-freshness-interval" className="block text-xs font-semibold text-[#181C3A]">
                Auto-Freshness Interval
              </label>
              <select
                id="admin-freshness-interval"
                value={draftConfig.autoRefreshHours}
                onChange={(e) =>
                  setDraftConfig((prev) => ({
                    ...prev,
                    autoRefreshHours: Number(e.target.value) || 6,
                  }))
                }
                className="w-full px-3 py-2 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs font-mono text-[#181C3A]"
              >
                <option value={6}>Every 6 hours</option>
                <option value={12}>Every 12 hours</option>
                <option value={24}>Every 24 hours</option>
                <option value={48}>Every 48 hours</option>
              </select>
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-[#181C3A]/10">
            <label className="flex items-start gap-2.5 text-xs text-[#181C3A] cursor-pointer">
              <input
                type="checkbox"
                checked={draftConfig.autoPublish}
                onChange={(e) =>
                  setDraftConfig((prev) => ({ ...prev, autoPublish: e.target.checked }))
                }
                className="mt-0.5 rounded border-[#181C3A]/30 accent-[#4F46E5]"
              />
              <span>
                <strong>Auto-Publish generated reels immediately</strong>
                <span className="block text-[11px] text-[#181C3A]/65 mt-0.5">
                  When disabled, synthesized reels save with status &ldquo;draft&rdquo; for manual review below.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#181C3A] cursor-pointer">
              <input
                type="checkbox"
                checked={autoRunOnStale}
                onChange={(e) => onToggleAutoRunOnStale(e.target.checked)}
                className="mt-0.5 rounded border-[#181C3A]/30 accent-[#4F46E5]"
              />
              <span>
                <strong>Auto-run next batch in background when overdue</strong>
                <span className="block text-[11px] text-[#181C3A]/65 mt-0.5">
                  When disabled, ScholarReel shows a non-blocking banner prompting you when catalog freshness exceeds {draftConfig.autoRefreshHours}h.
                </span>
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end pt-1">
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 rounded-xl bg-[#181C3A] text-white hover:bg-[#2A305E] text-xs font-semibold disabled:opacity-55"
            >
              {savingConfig ? 'Saving Config...' : 'Save Pipeline Config'}
            </button>
          </div>
        </form>

        {/* Right: Live Autonomous Cycle Log */}
        <section
          aria-label="Autonomous agent progress log"
          className="lg:col-span-5 bg-white border border-[#181C3A]/15 rounded-3xl p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#181C3A]/10 pb-3">
            <h2 className="font-display text-lg font-bold text-[#181C3A] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#4F46E5]" />
              Live Agent Cycle Log
            </h2>
            {cooldownRemainingSec > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF7ED] border border-[#F97316]/40 text-[11px] font-mono font-semibold text-[#9A3412] tabular-nums">
                <Clock className="w-3 h-3" />
                {cooldownRemainingSec}s cooldown
              </span>
            )}
          </div>

          {cycleLogs.length === 0 ? (
            <div className="rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/10 p-5 text-center space-y-2">
              <p className="text-xs text-[#181C3A]/75 leading-relaxed">
                Click <strong>Run Autonomous Agent Cycle Now</strong> to execute deduplication, OpenAlex + arXiv scouting, sequential reel synthesis (with 15s RPM cooldowns), and Firestore publishing.
              </p>
            </div>
          ) : (
            <ol className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {cycleLogs.map((entry) => {
                const isErr = entry.step === 'error';
                const isDone = entry.step === 'done' || entry.step === 'publish';
                return (
                  <li
                    key={entry.id}
                    className={`rounded-2xl border p-3 text-xs space-y-1 ${
                      isErr
                        ? 'bg-[#FFF1F2] border-[#F43F5E]/35 text-[#BE123C]'
                        : isDone
                          ? 'bg-[#ECFDF5] border-[#10B981]/35 text-[#065F46]'
                          : 'bg-[#F7F4ED] border-[#181C3A]/12 text-[#181C3A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono opacity-75">
                      <span>{entry.step.toUpperCase()}</span>
                      <span className="tabular-nums">{entry.timestamp}</span>
                    </div>
                    <p className="leading-snug font-medium">{entry.message}</p>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* Draft Review & Flagged Queue */}
      <section className="bg-white border border-[#181C3A]/15 rounded-3xl p-5 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#181C3A]/10 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#181C3A]">
              Draft Review &amp; Flagged Queue
            </h2>
            <p className="text-xs text-[#181C3A]/65">
              Preview generated reels in the interactive player, inspect Critic verification scores and warnings, and approve or delete entries.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Admin moderation queues"
            className="inline-flex flex-wrap p-1 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/15 gap-1 self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={queueTab === 'drafts'}
              onClick={() => setQueueTab('drafts')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                queueTab === 'drafts'
                  ? 'bg-[#181C3A] text-white'
                  : 'text-[#181C3A]/70 hover:text-[#181C3A]'
              }`}
            >
              Drafts ({draftItems.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={queueTab === 'flagged'}
              onClick={() => setQueueTab('flagged')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                queueTab === 'flagged'
                  ? 'bg-[#F97316] text-white'
                  : 'text-[#181C3A]/70 hover:text-[#181C3A]'
              }`}
            >
              Flagged ({flaggedItems.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={queueTab === 'published'}
              onClick={() => setQueueTab('published')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                queueTab === 'published'
                  ? 'bg-[#10B981] text-white'
                  : 'text-[#181C3A]/70 hover:text-[#181C3A]'
              }`}
            >
              Published ({publishedItems.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={queueTab === 'feedback'}
              onClick={() => setQueueTab('feedback')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                queueTab === 'feedback'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-[#181C3A]/70 hover:text-[#181C3A]'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>User Feedback</span>
              {newFeedbackCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums leading-none ${
                    queueTab === 'feedback'
                      ? 'bg-white text-[#4F46E5]'
                      : 'bg-[#4F46E5] text-white'
                  }`}
                >
                  {newFeedbackCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {queueTab === 'feedback' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                {(['all', 'new', 'reviewed'] as const).map((filterKey) => {
                  const count =
                    filterKey === 'all'
                      ? feedbackItems.length
                      : filterKey === 'new'
                        ? newFeedbackCount
                        : feedbackItems.length - newFeedbackCount;
                  const active = feedbackFilter === filterKey;
                  return (
                    <button
                      key={filterKey}
                      type="button"
                      onClick={() => setFeedbackFilter(filterKey)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-[#181C3A] text-white border-[#181C3A]'
                          : 'bg-[#F7F4ED] text-[#181C3A]/75 border-[#181C3A]/15 hover:border-[#4F46E5]'
                      }`}
                    >
                      {filterKey === 'all' ? 'All' : filterKey === 'new' ? 'New' : 'Reviewed'} ({count})
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={feedbackLoading}
                onClick={() => void loadFeedbackInbox(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A] hover:border-[#4F46E5] disabled:opacity-55 self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${feedbackLoading ? 'animate-spin' : ''}`} />
                Refresh Inbox
              </button>
            </div>

            {feedbackError && (
              <div className="rounded-2xl bg-[#FFF7ED] border border-[#F97316]/35 p-4 text-xs text-[#9A3412] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{feedbackError}</span>
              </div>
            )}

            {feedbackLoading && feedbackItems.length === 0 ? (
              <AdminQueueSkeleton />
            ) : filteredFeedbackItems.length === 0 ? (
              <div className="rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/10 p-8 text-center text-xs text-[#181C3A]/70">
                {feedbackFilter === 'all'
                  ? 'No feedback messages received yet.'
                  : `No ${feedbackFilter} feedback messages right now.`}
              </div>
            ) : (
              <div className="space-y-3">
                {filteredFeedbackItems.map((entry) => {
                  const busy = feedbackBusyId === entry.id;
                  const isNew = entry.status === 'new';
                  const formattedDate = new Date(entry.createdAtMs).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  });

                  return (
                    <article
                      key={entry.id}
                      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                        isNew
                          ? 'bg-[#EEF2FF]/45 border-[#4F46E5]/35'
                          : 'bg-[#F7F4ED]/65 border-[#181C3A]/15'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-[#181C3A]/15 text-[#181C3A]">
                            {entry.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                              isNew
                                ? 'bg-[#4F46E5] text-white'
                                : 'bg-[#ECFDF5] text-[#065F46] border border-[#10B981]/30'
                            }`}
                          >
                            {isNew ? 'New' : 'Reviewed'}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#181C3A]/60 tabular-nums">
                          {formattedDate}
                        </span>
                      </div>

                      <p className="text-sm text-[#181C3A] leading-relaxed whitespace-pre-wrap break-words">
                        {entry.message}
                      </p>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2.5 border-t border-[#181C3A]/10">
                        <div className="flex items-center gap-2.5 flex-wrap text-xs text-[#181C3A]/75">
                          <span className="font-semibold text-[#181C3A]">
                            {entry.name?.trim() || 'Guest Visitor'}
                          </span>
                          {entry.isSignedIn && (
                            <span className="px-1.5 py-0.5 rounded-md bg-white border border-[#181C3A]/15 text-[10px] font-mono">
                              Signed in
                            </span>
                          )}
                          {entry.email ? (
                            <div className="inline-flex items-center gap-1.5 flex-wrap">
                              <a
                                href={`mailto:${entry.email}?subject=${encodeURIComponent(`Re: ScholarReel ${entry.category}`)}`}
                                className="inline-flex items-center gap-1 font-medium text-[#4F46E5] hover:underline"
                              >
                                <Mail className="w-3.5 h-3.5 shrink-0" />
                                <span>{entry.email}</span>
                              </a>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(entry.email);
                                  } catch {
                                    // Fallback copy ignored
                                  }
                                  setCopiedEmailId(entry.id);
                                  onNotify('Email copied to clipboard.');
                                  window.setTimeout(() => {
                                    setCopiedEmailId((cur) => (cur === entry.id ? null : cur));
                                  }, 1800);
                                }}
                                aria-label={`Copy email ${entry.email}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[#181C3A]/15 text-[11px] font-semibold text-[#181C3A]/80 hover:border-[#4F46E5]"
                              >
                                {copiedEmailId === entry.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-[#10B981]" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[#181C3A]/50 italic">No email provided</span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              const nextStatus: FeedbackStatus = isNew ? 'reviewed' : 'new';
                              setFeedbackBusyId(entry.id);
                              try {
                                await updateFeedbackStatus(entry.id, nextStatus);
                                setFeedbackItems((prev) =>
                                  prev.map((row) =>
                                    row.id === entry.id ? { ...row, status: nextStatus } : row
                                  )
                                );
                                onNotify(
                                  nextStatus === 'reviewed'
                                    ? 'Marked feedback as reviewed.'
                                    : 'Marked feedback as unread.'
                                );
                              } catch (err) {
                                onNotify(
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not update feedback status.'
                                );
                              } finally {
                                setFeedbackBusyId(null);
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-55 ${
                              isNew
                                ? 'bg-[#10B981] text-white border-[#10B981] hover:bg-[#059669]'
                                : 'bg-white text-[#181C3A] border-[#181C3A]/15 hover:border-[#4F46E5]'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isNew ? 'Mark as Reviewed' : 'Mark as Unread'}
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setFeedbackBusyId(entry.id);
                              try {
                                await deleteFeedbackEntry(entry.id);
                                setFeedbackItems((prev) => prev.filter((row) => row.id !== entry.id));
                                onNotify('Feedback entry deleted.');
                              } catch (err) {
                                onNotify(
                                  err instanceof Error
                                    ? err.message
                                    : 'Could not delete feedback entry.'
                                );
                              } finally {
                                setFeedbackBusyId(null);
                              }
                            }}
                            aria-label="Delete feedback message"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#F43F5E]/40 text-[#BE123C] hover:bg-[#FFF1F2] text-xs font-semibold disabled:opacity-55"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : adminLoading && activeQueue.length === 0 ? (
          <AdminQueueSkeleton />
        ) : activeQueue.length === 0 ? (
          <div className="rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/10 p-8 text-center text-xs text-[#181C3A]/70">
            {queueTab === 'drafts'
              ? 'No draft reels awaiting approval right now.'
              : queueTab === 'flagged'
                ? 'Zero reels have been flagged for fact-check review.'
                : 'No published reels indexed in Firestore yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {activeQueue.map((item) => {
              const theme = getDomainTheme(item.paper.domain);
              const warnings = criticWarningsById[item.paper.id] ?? [];
              const itemFlags = flagsByReelId[item.paper.id] ?? [];
              const totalFlags = itemFlags.length + item.reel.flaggedCount;
              const busy = actionBusyId === item.paper.id;

              return (
                <article
                  key={item.paper.id}
                  className="rounded-2xl bg-[#F7F4ED]/65 border border-[#181C3A]/15 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="font-semibold" style={{ color: theme.primary }}>
                        {item.paper.domain} · {item.paper.status.toUpperCase()}
                      </span>
                      <span className="tabular-nums text-[#181C3A]/75">
                        Critic {item.reel.factCheckScore}% · Flags {totalFlags}
                      </span>
                    </div>

                    <h3 className="font-display text-sm font-bold text-[#181C3A] leading-snug line-clamp-2">
                      {item.paper.title}
                    </h3>
                    <p className="text-xs text-[#181C3A]/75 line-clamp-2">
                      {item.reel.hookLine}
                    </p>
                    <div className="text-[11px] font-mono text-[#181C3A]/60">
                      {item.reel.scenes.length} scenes · {formatDuration(item.reel.totalDurationSec)}
                    </div>

                    {itemFlags.length > 0 && (
                      <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/35 p-2.5 text-[11px] text-[#9A3412] space-y-1.5">
                        <div className="font-semibold flex items-center justify-between gap-2">
                          <span>Community Report{itemFlags.length > 1 ? `s (${itemFlags.length})` : ''}</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setActionBusyId(item.paper.id);
                              try {
                                await onResolveFlag(item.paper.id, itemFlags[0].id);
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="px-2 py-0.5 rounded-md bg-white border border-[#F97316]/40 text-[#9A3412] hover:bg-[#FFEDD5] text-[10px] font-semibold"
                          >
                            Resolve
                          </button>
                        </div>
                        <p className="line-clamp-2">{itemFlags[0].reason}</p>
                      </div>
                    )}

                    {warnings.length > 0 && (
                      <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/35 p-2 text-[11px] text-[#9A3412] flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{warnings.join(' · ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#181C3A]/10 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewItem(item);
                        setPreviewElapsedSec(0);
                        setPreviewPlaying(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview Reel
                    </button>

                    {item.paper.status === 'draft' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setActionBusyId(item.paper.id);
                          try {
                            await onApproveDraft(item.paper.id);
                          } finally {
                            setActionBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#10B981] text-white hover:bg-[#059669] text-xs font-semibold disabled:opacity-55"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve &amp; Publish
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setActionBusyId(item.paper.id);
                        try {
                          await onDeleteItem(item.paper.id);
                          if (previewItem?.paper.id === item.paper.id) {
                            setPreviewItem(null);
                          }
                        } finally {
                          setActionBusyId(null);
                        }
                      }}
                      aria-label={`Delete ${item.paper.title}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#F43F5E]/40 text-[#BE123C] hover:bg-[#FFF1F2] text-xs font-semibold ml-auto disabled:opacity-55"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Draft/Flagged Reel Preview Modal using <AnimatedReelPlayer /> */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Admin reel preview"
          className="fixed inset-0 z-50 bg-[#181C3A]/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-5xl bg-[#F7F4ED] border border-[#181C3A]/20 rounded-3xl p-5 space-y-4 shadow-2xl my-auto">
            <div className="flex items-start justify-between gap-3 border-b border-[#181C3A]/12 pb-3">
              <div>
                <div className="text-[11px] font-mono font-semibold text-[#4F46E5]">
                  {previewItem.paper.status.toUpperCase()} · Critic Score {previewItem.reel.factCheckScore}% · Flags {previewItem.reel.flaggedCount}
                </div>
                <h3 className="font-display text-lg font-bold text-[#181C3A]">
                  {previewItem.paper.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewPlaying(false);
                  setPreviewItem(null);
                }}
                aria-label="Close reel preview"
                className="p-2 rounded-xl text-[#181C3A]/70 hover:bg-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <ErrorBoundary
              inline
              resetKey={previewItem.paper.id}
              fallbackTitle="Unable to render preview reel"
            >
              <AnimatedReelPlayer
                item={previewItem}
                mode="16:9"
                elapsedSec={previewElapsedSec}
                isPlaying={previewPlaying}
                isActive={true}
                speed={previewSpeed}
                isMuted={previewMuted}
                onTogglePlay={() => setPreviewPlaying((p) => !p)}
                onPause={() => setPreviewPlaying(false)}
                onResume={() => setPreviewPlaying(true)}
                onSeekSecond={(sec) => setPreviewElapsedSec(sec)}
                onStepScene={(delta) => {
                  const tl = resolveTimelineAtSecond(previewItem.reel, previewElapsedSec);
                  const nextIdx = Math.max(
                    0,
                    Math.min(previewItem.reel.scenes.length - 1, tl.sceneIndex + delta)
                  );
                  setPreviewElapsedSec(getSceneStartSecond(previewItem.reel.scenes, nextIdx));
                }}
                onCycleSpeed={() =>
                  setPreviewSpeed((s) => (s === 1 ? 1.25 : s === 1.25 ? 1.5 : 1))
                }
                onToggleMute={() => setPreviewMuted((m) => !m)}
              />
            </ErrorBoundary>

            {/* Critic Audit & Quick Decisions */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
              <div className="md:col-span-2 bg-white border border-[#181C3A]/15 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181C3A]">
                    Critic Verification &amp; Summary ({previewDepth})
                  </span>
                  <div className="flex items-center gap-1">
                    {(['eli5', 'practitioner', 'scholarly'] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setPreviewDepth(d)}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          previewDepth === d
                            ? 'bg-[#181C3A] text-white'
                            : 'bg-[#F7F4ED] text-[#181C3A]/70'
                        }`}
                      >
                        {d.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-[#181C3A]/85 leading-relaxed">
                  {previewItem.reel.summaries[previewDepth]}
                </p>
                {(criticWarningsById[previewItem.paper.id] ?? []).length > 0 ? (
                  <ul className="space-y-1 pt-1 border-t border-[#181C3A]/10 text-[11px] text-[#9A3412]">
                    {(criticWarningsById[previewItem.paper.id] ?? []).map((w, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] font-mono text-[#065F46] pt-1 border-t border-[#181C3A]/10">
                    Critic audit passed ({previewItem.reel.factCheckScore}% verified).
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {previewItem.paper.status === 'draft' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onApproveDraft(previewItem.paper.id);
                      setPreviewItem(null);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#10B981] text-white hover:bg-[#059669] text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Approve &amp; Publish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewPlaying((p) => !p)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-[#181C3A]/15 text-xs font-semibold text-[#181C3A]"
                >
                  <Play className="w-3.5 h-3.5" />
                  {previewPlaying ? 'Pause Preview' : 'Play Preview'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const id = previewItem.paper.id;
                    await onDeleteItem(id);
                    setPreviewItem(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFF1F2] border border-[#F43F5E]/40 text-[#BE123C] text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Paper &amp; Reel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
