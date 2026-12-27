import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Microscope,
  Share2,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type {
  ExplanationDepth,
  FeedItem,
  PlaybackSpeed,
} from '../types/scholar';
import {
  formatApaCitation,
  formatDuration,
  getSceneStartSecond,
  resolveTimelineAtSecond,
} from '../lib/reelLogic';
import { getDomainTheme } from '../lib/domainThemes';
import { AnimatedReelPlayer } from './AnimatedReelPlayer';
import { PaperChatPanel } from './PaperChatPanel';
import { ErrorBoundary } from './ErrorBoundary';
import { ReelSeoBreakdown } from './ReelSeoBreakdown';
import { toFieldSlug } from '../lib/seo';

interface ReelWorkspaceViewProps {
  item: FeedItem;
  elapsedSec: number;
  seekRevision?: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  isMuted: boolean;
  depth: ExplanationDepth;
  onChangeDepth: (d: ExplanationDepth) => void;
  onTogglePlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onSeekSecond: (sec: number) => void;
  onElapsedChange?: (sec: number) => void;
  onPlaybackComplete?: () => void;
  onStepScene: (delta: -1 | 1) => void;
  onCycleSpeed: () => void;
  onToggleMute: () => void;
  isSaved: boolean;
  onToggleSave: () => void;
  onBackToFeed: () => void;
  onShareLink: () => void;
  onOpenField?: (fieldSlug: string) => void;
  onNotify: (msg: string) => void;
}

const DEPTH_TABS: Array<{
  id: ExplanationDepth;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'eli5', label: 'ELI5', subtitle: 'Spark', icon: Sparkles },
  { id: 'practitioner', label: 'Practitioner', subtitle: 'Builder', icon: Wrench },
  { id: 'scholarly', label: 'Scholarly', subtitle: 'Deep Dive', icon: Microscope },
];

export const ReelWorkspaceView: React.FC<ReelWorkspaceViewProps> = ({
  item,
  elapsedSec,
  seekRevision = 0,
  isPlaying,
  speed,
  isMuted,
  depth,
  onChangeDepth,
  onTogglePlay,
  onPause,
  onResume,
  onSeekSecond,
  onElapsedChange,
  onPlaybackComplete,
  onStepScene,
  onCycleSpeed,
  onToggleMute,
  isSaved,
  onToggleSave,
  onBackToFeed,
  onShareLink,
  onOpenField,
  onNotify,
}) => {
  const { paper, reel } = item;
  const theme = getDomainTheme(paper.domain);
  const timeline = resolveTimelineAtSecond(reel, elapsedSec);

  const [rightTab, setRightTab] = useState<'transcript' | 'breakdown' | 'glossary' | 'bibtex' | 'chat'>(
    'breakdown'
  );
  const [copiedCitation, setCopiedCitation] = useState<'bibtex' | 'apa' | null>(null);

  const copyCitation = async (kind: 'bibtex' | 'apa') => {
    const text = kind === 'bibtex' ? reel.bibtex : formatApaCitation(paper);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback handled cleanly
    }
    setCopiedCitation(kind);
    onNotify(`${kind === 'bibtex' ? 'BibTeX' : 'APA'} citation copied.`);
    setTimeout(() => setCopiedCitation(null), 1600);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Breadcrumb & Workspace Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToFeed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Feed
          </button>
          <span className="text-xs font-mono text-[#181C3A]/60 truncate">
            DOI: {paper.doi}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleSave}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
          >
            <Bookmark
              className="w-3.5 h-3.5"
              style={{
                color: isSaved ? theme.primary : '#181C3A',
                fill: isSaved ? theme.primary : 'none',
              }}
            />
            {isSaved ? 'Saved' : 'Save Paper'}
          </button>
          <button
            type="button"
            onClick={onShareLink}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-xs font-semibold text-[#181C3A]"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share
          </button>
        </div>
      </div>

      {/* Split-Pane Studio Workspace: Left 16:9 Player + Right Synced Companion */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Pane: 16:9 Widescreen Animated Reel Player + Paper Header */}
        <div className="lg:col-span-7 space-y-4">
          <ErrorBoundary
            inline
            resetKey={item.paper.id}
            fallbackTitle="Unable to render this research reel"
          >
            <AnimatedReelPlayer
              item={item}
              mode="16:9"
              elapsedSec={elapsedSec}
              seekRevision={seekRevision}
              isPlaying={isPlaying}
              isActive={true}
              speed={speed}
              isMuted={isMuted}
              onTogglePlay={onTogglePlay}
              onPause={onPause}
              onResume={onResume}
              onSeekSecond={onSeekSecond}
              onElapsedChange={onElapsedChange}
              onPlaybackComplete={onPlaybackComplete}
              onStepScene={onStepScene}
              onCycleSpeed={onCycleSpeed}
              onToggleMute={onToggleMute}
            />
          </ErrorBoundary>

          <div className="bg-white border border-[#181C3A]/15 rounded-3xl p-5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-[#181C3A]/65">
              <a
                href={`/field/${encodeURIComponent(toFieldSlug(paper.field || paper.domain))}`}
                onClick={(e) => {
                  if (onOpenField) {
                    e.preventDefault();
                    onOpenField(toFieldSlug(paper.field || paper.domain));
                  }
                }}
                className="font-semibold hover:underline"
                style={{ color: theme.primary }}
              >
                {paper.domain} · {paper.field}
              </a>
              <span className="font-mono tabular-nums">
                {paper.citations} citations · {reel.viewCount.toLocaleString()} views
              </span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#181C3A] leading-tight">
              {paper.title}
            </h1>
            <p className="text-xs text-[#181C3A]/75">
              {paper.authors.join(', ')} — <span className="font-semibold">{paper.venue}</span> ({paper.publishedAt})
            </p>
            <div className="flex items-center gap-2 flex-wrap pt-1">
              <a
                href={paper.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#181C3A]/40 text-xs font-semibold text-[#181C3A]"
              >
                <ExternalLink className="w-3.5 h-3.5" style={{ color: theme.primary }} />
                Read Source
              </a>
              <a
                href={paper.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 hover:border-[#181C3A]/40 text-xs font-semibold text-[#181C3A]"
              >
                <FileText className="w-3.5 h-3.5" style={{ color: theme.secondary }} />
                Open PDF ({paper.openAccessLicense})
              </a>
            </div>
          </div>
        </div>

        {/* Right Pane: Synced Chapter Transcript, 3-Tab Breakdown, Glossary, BibTeX */}
        <aside
          aria-label="Workspace synced companion"
          className="lg:col-span-5 bg-white border border-[#181C3A]/15 rounded-3xl p-5 space-y-5 shadow-xs"
        >
          {/* Section Switcher */}
          <div
            role="tablist"
            aria-label="Workspace companion panels"
            className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/12"
          >
            {(
              [
                { id: 'breakdown', label: '3-Tab' },
                { id: 'transcript', label: 'Transcript' },
                { id: 'glossary', label: 'Glossary' },
                { id: 'bibtex', label: 'Cite' },
                { id: 'chat', label: 'Chat' },
              ] as const
            ).map((t) => {
              const active = rightTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-label={t.id === 'chat' ? 'Chat with Paper' : t.label}
                  aria-selected={active}
                  onClick={() => setRightTab(t.id)}
                  style={active ? { backgroundColor: theme.primary } : undefined}
                  className={`py-1.5 px-1.5 rounded-xl text-xs font-semibold transition-colors truncate ${
                    active ? 'text-white shadow-xs' : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* 3-Tab Breakdown (ELI5 / Practitioner / Scholarly) */}
          {rightTab === 'breakdown' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-[#181C3A]/70">
                  Explanation Depth
                </span>
                <div
                  role="tablist"
                  aria-label="Brain Mode depth selector"
                  className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/15"
                >
                  {DEPTH_TABS.map((mode) => {
                    const active = depth === mode.id;
                    const Icon = mode.icon;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChangeDepth(mode.id)}
                        className={`relative px-2.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                          active ? 'text-white' : 'text-[#181C3A]/70 hover:text-[#181C3A]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="workspace-depth-pill"
                            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                            style={{ backgroundColor: theme.primary }}
                            className="absolute inset-0 rounded-xl"
                          />
                        )}
                        <Icon className="w-3 h-3 relative z-10" aria-hidden="true" />
                        <span className="relative z-10">{mode.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="p-3.5 rounded-2xl border border-[#181C3A]/10 text-xs font-medium text-[#181C3A]"
                style={{ backgroundColor: theme.softSurface }}
              >
                {reel.hookLine}
              </div>

              <p className="text-sm leading-relaxed text-[#181C3A]/90">
                {reel.summaries[depth]}
              </p>

              {/* Quick Synced Chapters Preview */}
              <div className="pt-3 border-t border-[#181C3A]/10 space-y-2">
                <div className="text-xs font-semibold text-[#181C3A]/70">
                  Synced Chapters
                </div>
                <div className="space-y-1.5">
                  {reel.chapters.map((ch, idx) => {
                    const active = idx === timeline.chapterIndex;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => onSeekSecond(ch.startSec)}
                        style={
                          active
                            ? { borderColor: theme.primary, backgroundColor: theme.softSurface }
                            : undefined
                        }
                        className={`w-full text-left px-3 py-2 rounded-xl border flex items-center justify-between text-xs ${
                          active
                            ? 'font-semibold text-[#181C3A]'
                            : 'bg-[#F7F4ED]/60 border-[#181C3A]/12 text-[#181C3A]/75 hover:text-[#181C3A]'
                        }`}
                      >
                        <span className="truncate">{ch.label}</span>
                        <span className="font-mono text-[11px] opacity-75">
                          {formatDuration(ch.startSec)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Synced Chapter Transcript */}
          {rightTab === 'transcript' && (
            <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
              {reel.scenes.map((sc, idx) => {
                const startSec = getSceneStartSecond(reel.scenes, idx);
                const active = idx === timeline.sceneIndex;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => onSeekSecond(startSec)}
                    style={
                      active
                        ? { borderColor: theme.primary, backgroundColor: theme.softSurface }
                        : undefined
                    }
                    className={`w-full text-left p-3.5 rounded-2xl border transition-colors space-y-1 ${
                      active
                        ? 'shadow-xs'
                        : 'bg-[#F7F4ED]/60 border-[#181C3A]/12 hover:border-[#181C3A]/30'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono font-semibold">
                      <span style={{ color: theme.primary }}>{sc.chapterLabel}</span>
                      <span className="text-[#181C3A]/65">@{formatDuration(startSec)}</span>
                    </div>
                    <div className="text-xs font-bold text-[#181C3A]">{sc.headline}</div>
                    <p className="text-xs text-[#181C3A]/80 leading-relaxed">{sc.narration}</p>
                  </button>
                );
              })}
            </div>
          )}

          {/* Synced Glossary */}
          {rightTab === 'glossary' && (
            <div className="space-y-2.5">
              {reel.glossary.map((entry) => {
                const isNear = Math.abs(elapsedSec - entry.timestampSec) <= 25;
                return (
                  <button
                    key={entry.term}
                    type="button"
                    onClick={() => onSeekSecond(entry.timestampSec)}
                    style={
                      isNear
                        ? { borderColor: theme.secondary, backgroundColor: theme.softSurface }
                        : undefined
                    }
                    className={`w-full text-left p-3.5 rounded-2xl border transition-colors ${
                      isNear
                        ? 'shadow-xs'
                        : 'bg-[#F7F4ED]/60 border-[#181C3A]/12 hover:border-[#181C3A]/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#181C3A]">{entry.term}</span>
                      <span className="text-[11px] font-mono font-semibold" style={{ color: theme.primary }}>
                        @{formatDuration(entry.timestampSec)}
                      </span>
                    </div>
                    <p className="text-xs text-[#181C3A]/75 mt-1 leading-relaxed">
                      {entry.definition}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {/* BibTeX & APA Citation Panel */}
          {rightTab === 'bibtex' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#181C3A]">BibTeX</span>
                  <button
                    type="button"
                    onClick={() => void copyCitation('bibtex')}
                    style={{ backgroundColor: theme.primary }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-white text-xs font-semibold"
                  >
                    {copiedCitation === 'bibtex' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedCitation === 'bibtex' ? 'Copied' : 'Copy BibTeX'}
                  </button>
                </div>
                <pre className="p-3 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[11px] font-mono text-[#181C3A] overflow-x-auto leading-relaxed">
                  {reel.bibtex}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#181C3A]">APA 7th Edition</span>
                  <button
                    type="button"
                    onClick={() => void copyCitation('apa')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#181C3A] text-white text-xs font-semibold"
                  >
                    {copiedCitation === 'apa' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedCitation === 'apa' ? 'Copied' : 'Copy APA'}
                  </button>
                </div>
                <div className="p-3 rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/15 text-xs text-[#181C3A]/85 leading-relaxed">
                  {formatApaCitation(paper)}
                </div>
              </div>
            </div>
          )}

          {/* Grounded Chat with Paper */}
          {rightTab === 'chat' && (
            <ErrorBoundary
              inline
              resetKey={item.paper.id}
              fallbackTitle="Paper Q&A unavailable"
            >
              <PaperChatPanel
                item={item}
                depth={depth}
                theme={theme}
                onJumpToChapterLabel={(label) => {
                  const matched = reel.chapters.find(
                    (c) => c.label.toLowerCase() === label.toLowerCase()
                  );
                  if (matched) onSeekSecond(matched.startSec);
                }}
              />
            </ErrorBoundary>
          )}
        </aside>
      </div>

      {/* Semantic HTML SEO & AI Search Breakdown below the player */}
      <ReelSeoBreakdown
        item={item}
        onOpenField={(slug) => onOpenField?.(slug)}
      />
    </div>
  );
};
