import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Gauge,
  Heart,
  Pause,
  Play,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type {
  FeedItem,
  GlossaryTerm,
  Paper,
  PlaybackSpeed,
  ReelScene,
} from '../types/scholar';
import {
  computeMutedReadingDurationSec,
  formatDuration,
  resolveSubtitleState,
  resolveTimelineAtSecond,
} from '../lib/reelLogic';
import {
  getChapterAudioStartSec,
  mapStoryboardSecToAudioSec,
  resolveSceneFromAudioTime,
} from '../lib/reelAudio';
import { persistReelAudioMetadata } from '../lib/firebase';
import {
  getDomainTheme,
  tokenizeTextWithGlossary,
  type DomainTheme,
} from '../lib/domainThemes';
import { SafeSvgDiagram } from '../lib/safeSvg';
import {
  fetchFullReelAudio,
  getCachedReelAudio,
  getSharedAudioElement,
  getSharedAudioState,
  primeAndPlaySharedAudio,
  registerAudioAbortController,
  stopAllSharedAudio,
  stopSharedAudioIfOwner,
  unlockSharedAudio,
  type ResolvedReelAudio,
} from '../lib/ttsEngine';
import {
  ensureAudioOriginPreconnect,
  getWarmAudioUrlSync,
} from '../utils/audioCache';

export interface AnimatedReelPlayerProps {
  item: FeedItem;
  mode: '9:16' | '16:9';
  variant?: 'card' | 'fullscreen';
  audioOwnerId?: string;
  elapsedSec: number;
  isPlaying: boolean;
  isActive?: boolean;
  seekRevision?: number;
  speed: PlaybackSpeed;
  isMuted: boolean;
  onTogglePlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onSeekSecond: (sec: number) => void;
  onElapsedChange?: (sec: number) => void;
  onPlaybackComplete?: () => void;
  onStepScene: (delta: -1 | 1) => void;
  onCycleSpeed: () => void;
  onToggleMute: () => void;
  onOpenDeepDive?: () => void;
  onSingleTap?: () => void;
  onDoubleTap?: () => void;
}

const GlossaryInteractiveText: React.FC<{
  text: string;
  glossary: GlossaryTerm[];
  theme: DomainTheme;
  onSelectTerm: (term: GlossaryTerm) => void;
}> = ({ text, glossary, theme, onSelectTerm }) => {
  const segments = tokenizeTextWithGlossary(text, glossary);

  return (
    <>
      {segments.map((seg, idx) => {
        if (!seg.glossaryTerm) {
          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        }
        const term = seg.glossaryTerm;
        return (
          <button
            key={`${term.term}-${idx}`}
            type="button"
            data-testid="glossary-pill"
            aria-label={`Explain term: ${term.term}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectTerm(term);
            }}
            style={{
              backgroundColor: theme.badgeBg,
              borderColor: theme.badgeBorder,
              color: theme.badgeText,
              boxShadow: `0 0 10px ${theme.ringColor}`,
            }}
            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-md border text-[11px] font-semibold transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2"
          >
            {seg.text}
          </button>
        );
      })}
    </>
  );
};

function normalizeVisualType(raw: ReelScene['visualType']):
  | 'kinetic_hook'
  | 'problem_vs_solution'
  | 'animated_chart'
  | 'animated_flowchart'
  | 'concept_svg'
  | 'equation_reveal'
  | 'takeaway_limits' {
  switch (raw) {
    case 'metric_spotlight':
      return 'kinetic_hook';
    case 'diagram_svg':
      return 'concept_svg';
    case 'chart_area':
    case 'chart_bar':
    case 'chart_radar':
      return 'animated_chart';
    default:
      return raw;
  }
}

const SceneVisualStage: React.FC<{
  scene: ReelScene;
  paper: Paper;
  hookLine: string;
  theme: DomainTheme;
  sceneProgressPct: number;
  mode: '9:16' | '16:9';
}> = ({ scene, paper, hookLine, theme, sceneProgressPct, mode }) => {
  const kind = normalizeVisualType(scene.visualType);
  const { visualData, svgCode } = scene;
  const chartHeightClass = mode === '16:9' ? 'h-56 sm:h-64' : 'h-40 sm:h-44';

  // 1. kinetic_hook
  if (kind === 'kinetic_hook') {
    const hookWords = (hookLine || scene.headline).split(/\s+/).slice(0, 32);
    return (
      <div
        data-testid="scene-visual-kinetic_hook"
        className="w-full bg-white border border-[#181C3A]/15 rounded-2xl p-3.5 sm:p-4 space-y-2.5 shadow-xs"
        style={{ backgroundImage: theme.gradientCss }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white border"
            style={{
              borderColor: theme.badgeBorder,
              color: theme.primary,
              boxShadow: `0 0 12px ${theme.ringColor}`,
            }}
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            {paper.domain}
          </span>
          {visualData.metricDelta && (
            <span
              className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-lg bg-white/90 border border-[#181C3A]/12"
              style={{ color: theme.primary }}
            >
              {visualData.metricDelta}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 text-xs sm:text-[13px] font-medium text-[#181C3A] leading-snug">
          {hookWords.map((word, idx) => (
            <motion.span
              key={`${scene.id}-w-${idx}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.012, 0.18), duration: 0.14 }}
              className="inline-block"
            >
              {word}
            </motion.span>
          ))}
        </div>

        {(visualData.metricValue || visualData.metricLabel) && (
          <div className="bg-white/95 border border-[#181C3A]/12 rounded-xl px-3 py-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium text-[#181C3A]/70">
              {visualData.metricLabel ?? 'Headline Result'}
            </span>
            <motion.span
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24, delay: 0.15 }}
              className="text-xl sm:text-2xl font-mono font-bold tabular-nums"
              style={{ color: theme.primary }}
            >
              {visualData.metricValue ?? '—'}
            </motion.span>
          </div>
        )}
      </div>
    );
  }

  // 2. problem_vs_solution
  if (kind === 'problem_vs_solution') {
    return (
      <div
        data-testid="scene-visual-problem_vs_solution"
        className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5"
      >
        <motion.div
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className="bg-[#FFF1F2] border border-[#F43F5E]/35 rounded-2xl p-3 space-y-1.5 shadow-2xs"
        >
          <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider font-bold text-[#BE123C]">
            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
            Research Gap
          </span>
          <div className="font-display text-xs sm:text-sm font-bold text-[#181C3A] leading-snug">
            {visualData.gapTitle ?? 'Current Bottleneck'}
          </div>
          <p className="text-[11px] text-[#181C3A]/80 leading-relaxed">
            {visualData.gapDetail ?? scene.subtext}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.28, delay: 0.1, ease: 'easeOut' }}
          className="bg-white border-2 rounded-2xl p-3 space-y-1.5 shadow-xs"
          style={{
            borderColor: theme.primary,
            backgroundImage: theme.gradientCss,
          }}
        >
          <span
            className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider font-bold"
            style={{ color: theme.primary }}
          >
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            New Breakthrough
          </span>
          <div className="font-display text-xs sm:text-sm font-bold text-[#181C3A] leading-snug">
            {visualData.solutionTitle ?? scene.headline}
          </div>
          <p className="text-[11px] text-[#181C3A]/85 leading-relaxed">
            {visualData.solutionDetail ?? 'Achieves verified improvement over prior baselines.'}
          </p>
        </motion.div>
      </div>
    );
  }

  // 3. animated_chart
  if (kind === 'animated_chart') {
    const points = visualData.points ?? [];
    const resolvedChartKind =
      scene.visualType === 'chart_bar'
        ? 'bar'
        : scene.visualType === 'chart_radar'
          ? 'radar'
          : scene.visualType === 'chart_area'
            ? 'area'
            : (visualData.chartKind ?? 'area');
    const gradId = `reelArea-${theme.key.replace(/[^a-zA-Z0-9]/g, '')}-${scene.id}`;

    return (
      <div
        data-testid="scene-visual-animated_chart"
        className={`w-full ${chartHeightClass} bg-white border border-[#181C3A]/15 rounded-2xl p-3 flex flex-col shadow-xs`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] font-mono text-[#181C3A]/70 mb-1.5">
          <span className="font-medium truncate max-w-[60%]">
            {visualData.chartTitle ?? 'Empirical Results'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {visualData.highlightNote && (
              <motion.span
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.12 }}
                className="px-2 py-0.5 rounded-md text-[10px] font-semibold border"
                style={{
                  backgroundColor: theme.badgeBg,
                  borderColor: theme.badgeBorder,
                  color: theme.badgeText,
                }}
              >
                {visualData.highlightNote}
              </motion.span>
            )}
            {visualData.unit && (
              <span className="font-semibold" style={{ color: theme.primary }}>
                {visualData.unit}
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <ResponsiveContainer width="100%" height="100%">
            {resolvedChartKind === 'bar' ? (
              <BarChart data={points} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(24,28,58,0.1)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#181C3A', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#181C3A', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(24,28,58,0.18)',
                    borderRadius: '12px',
                    fontSize: '11px',
                    color: '#181C3A',
                  }}
                />
                {points.some((p) => p.baseline !== undefined) && (
                  <Bar
                    dataKey="baseline"
                    name={visualData.baselineLabel ?? 'Baseline'}
                    fill="#CBD5E1"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive
                    animationDuration={450}
                  />
                )}
                <Bar
                  dataKey="primary"
                  name={visualData.primaryLabel ?? 'Proposed'}
                  fill={theme.primary}
                  radius={[5, 5, 0, 0]}
                  isAnimationActive
                  animationDuration={450}
                />
              </BarChart>
            ) : resolvedChartKind === 'line' ? (
              <LineChart data={points} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="rgba(24,28,58,0.1)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#181C3A', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#181C3A', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(24,28,58,0.18)',
                    borderRadius: '12px',
                    fontSize: '11px',
                    color: '#181C3A',
                  }}
                />
                {points.some((p) => p.baseline !== undefined) && (
                  <Line
                    type="monotone"
                    dataKey="baseline"
                    name={visualData.baselineLabel ?? 'Baseline'}
                    stroke="#94A3B8"
                    strokeDasharray="4 3"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    isAnimationActive
                    animationDuration={450}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="primary"
                  name={visualData.primaryLabel ?? 'Proposed'}
                  stroke={theme.primary}
                  strokeWidth={2.75}
                  dot={{ r: 3.5, fill: theme.primary }}
                  isAnimationActive
                  animationDuration={450}
                />
              </LineChart>
            ) : resolvedChartKind === 'radar' ? (
              <RadarChart data={points} cx="50%" cy="52%" outerRadius="68%">
                <PolarGrid stroke="rgba(24,28,58,0.15)" />
                <PolarAngleAxis dataKey="name" tick={{ fill: '#181C3A', fontSize: 10 }} />
                {points.some((p) => p.baseline !== undefined) && (
                  <Radar
                    name={visualData.baselineLabel ?? 'Baseline'}
                    dataKey="baseline"
                    stroke="#94A3B8"
                    fill="#94A3B8"
                    fillOpacity={0.2}
                  />
                )}
                <Radar
                  name={visualData.primaryLabel ?? 'Proposed'}
                  dataKey="primary"
                  stroke={theme.primary}
                  fill={theme.primary}
                  fillOpacity={0.32}
                />
              </RadarChart>
            ) : (
              <AreaChart data={points} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={theme.primary} stopOpacity={0.34} />
                    <stop offset="95%" stopColor={theme.primary} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(24,28,58,0.1)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#181C3A', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#181C3A', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: 'rgba(24,28,58,0.18)',
                    borderRadius: '12px',
                    fontSize: '11px',
                    color: '#181C3A',
                  }}
                />
                {points.some((p) => p.baseline !== undefined) && (
                  <Area
                    type="monotone"
                    dataKey="baseline"
                    name={visualData.baselineLabel ?? 'Baseline'}
                    stroke="#94A3B8"
                    strokeDasharray="4 3"
                    fill="transparent"
                    strokeWidth={1.75}
                    isAnimationActive
                    animationDuration={450}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="primary"
                  name={visualData.primaryLabel ?? 'Proposed'}
                  stroke={theme.primary}
                  fill={`url(#${gradId})`}
                  strokeWidth={2.5}
                  isAnimationActive
                  animationDuration={450}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  // 4. animated_flowchart
  if (kind === 'animated_flowchart') {
    const steps = visualData.steps?.length
      ? visualData.steps
      : [
          { title: '1. Input Signal', detail: scene.headline },
          { title: '2. Mechanism', detail: scene.subtext },
        ];
    const activeStepIdx = Math.min(
      steps.length - 1,
      Math.floor((Math.min(99.9, Math.max(0, sceneProgressPct)) / 100) * steps.length)
    );

    return (
      <div
        data-testid="scene-visual-animated_flowchart"
        className="w-full bg-white border border-[#181C3A]/15 rounded-2xl p-3 space-y-2 shadow-xs"
      >
        <div className="flex items-center justify-between text-[10px] font-mono text-[#181C3A]/65">
          <span>Sequential Pipeline</span>
          <span style={{ color: theme.primary }}>
            Step {activeStepIdx + 1} / {steps.length}
          </span>
        </div>
        <div className={`grid gap-2 ${mode === '16:9' ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {steps.map((step, idx) => {
            const isLit = idx <= activeStepIdx;
            const isCurrent = idx === activeStepIdx;
            return (
              <motion.div
                key={step.title}
                animate={{
                  scale: isCurrent ? 1.015 : 1,
                  opacity: isLit ? 1 : 0.55,
                }}
                transition={{ type: 'spring', stiffness: 360, damping: 26 }}
                style={
                  isCurrent
                    ? {
                        borderColor: theme.primary,
                        backgroundColor: theme.softSurface,
                        boxShadow: `0 0 14px ${theme.ringColor}`,
                      }
                    : isLit
                      ? { borderColor: theme.badgeBorder }
                      : undefined
                }
                className="rounded-xl border border-[#181C3A]/12 bg-[#F7F4ED]/60 px-2.5 py-2 flex items-start gap-2"
              >
                <span
                  className="w-5 h-5 rounded-full text-[10px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    backgroundColor: isLit ? theme.primary : '#E2E8F0',
                    color: isLit ? '#FFFFFF' : '#475569',
                  }}
                >
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#181C3A] flex items-center gap-1 truncate">
                    <span className="truncate">{step.title.replace(/^\d+\.\s*/, '')}</span>
                    {isCurrent && (
                      <ArrowRight
                        className="w-3 h-3 shrink-0"
                        style={{ color: theme.primary }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p className="text-[11px] text-[#181C3A]/75 leading-snug line-clamp-2">
                    {step.detail}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    );
  }

  // 5. equation_reveal
  if (kind === 'equation_reveal') {
    const variables = visualData.variables ?? [];
    return (
      <div
        data-testid="scene-visual-equation_reveal"
        className="w-full bg-white border border-[#181C3A]/15 rounded-2xl p-3.5 space-y-3 shadow-xs"
        style={{ backgroundImage: theme.gradientCss }}
      >
        {visualData.formulaCaption && (
          <div className="text-[11px] font-mono font-semibold text-[#181C3A]/75">
            {visualData.formulaCaption}
          </div>
        )}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          className="px-3.5 py-2.5 rounded-xl bg-white border border-[#181C3A]/15 text-center font-mono text-xs sm:text-sm font-bold text-[#181C3A] overflow-x-auto shadow-2xs"
        >
          {visualData.formula ?? scene.headline}
        </motion.div>
        {variables.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            {variables.map((v, idx) => (
              <motion.div
                key={v.symbol}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 + idx * 0.08 }}
                className="bg-white/95 border border-[#181C3A]/12 rounded-xl px-2.5 py-1.5"
              >
                <div
                  className="font-mono text-xs font-bold"
                  style={{ color: theme.primary }}
                >
                  {v.symbol}
                </div>
                <div className="text-[10px] text-[#181C3A]/75 leading-snug">
                  {v.meaning}
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 6. takeaway_limits
  if (kind === 'takeaway_limits') {
    const impacts = visualData.impacts ?? [scene.headline];
    const limits = visualData.limits ?? [scene.subtext];
    return (
      <div
        data-testid="scene-visual-takeaway_limits"
        className="w-full space-y-2"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="bg-[#ECFDF5] border border-[#10B981]/35 rounded-2xl p-2.5 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-[#065F46]">
              Verified Impact
            </div>
            <ul className="space-y-1">
              {impacts.map((imp, idx) => (
                <motion.li
                  key={idx}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.08 }}
                  className="text-[11px] text-[#181C3A]/85 flex items-start gap-1.5 leading-snug"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{imp}</span>
                </motion.li>
              ))}
            </ul>
          </div>

          <div className="bg-[#FFF7ED] border border-[#F97316]/35 rounded-2xl p-2.5 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider font-bold text-[#9A3412]">
              Honest Limits
            </div>
            <ul className="space-y-1">
              {limits.map((lim, idx) => (
                <motion.li
                  key={idx}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.1 + idx * 0.08 }}
                  className="text-[11px] text-[#181C3A]/85 flex items-start gap-1.5 leading-snug"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-[#F97316] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{lim}</span>
                </motion.li>
              ))}
            </ul>
          </div>
        </div>

        <div className="bg-white border border-[#181C3A]/15 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-mono text-[#181C3A]/75 truncate">
            DOI: {paper.doi} · {paper.venue} ({paper.year})
          </span>
          <a
            href={paper.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold shrink-0 hover:underline"
            style={{ color: theme.primary }}
          >
            Source
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    );
  }

  // 7. concept_svg (with smooth Framer Motion zoom/pan)
  return (
    <div
      data-testid="scene-visual-concept_svg"
      className={`w-full ${mode === '16:9' ? 'h-56' : 'h-40'} bg-white border border-[#181C3A]/15 rounded-2xl p-3 flex flex-col shadow-xs overflow-hidden`}
    >
      {visualData.chartTitle && (
        <div className="text-[11px] font-mono font-medium text-[#181C3A]/70 mb-1 truncate">
          {visualData.chartTitle}
        </div>
      )}
      <motion.div
        animate={{ scale: [0.98, 1.03, 0.99], x: [-2, 2, -2] }}
        transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
        className="flex-1 min-h-0 flex items-center justify-center"
      >
        <SafeSvgDiagram
          svgCode={svgCode}
          fallbackLabel="Concept Diagram"
          palette={{ primary: theme.primary, secondary: theme.secondary }}
        />
      </motion.div>
    </div>
  );
};

export const AnimatedReelPlayer: React.FC<AnimatedReelPlayerProps> = ({
  item,
  mode,
  variant = 'card',
  audioOwnerId: audioOwnerIdProp,
  elapsedSec,
  isPlaying,
  isActive = true,
  seekRevision = 0,
  speed,
  isMuted,
  onTogglePlay,
  onPause,
  onResume,
  onSeekSecond,
  onElapsedChange,
  onPlaybackComplete,
  onStepScene,
  onCycleSpeed,
  onToggleMute,
  onOpenDeepDive,
  onSingleTap,
  onDoubleTap,
}) => {
  const { currentUser, openSignInModal } = useAuth();
  const isSignedIn = Boolean(currentUser && !currentUser.isAnonymous);
  const { paper, reel } = item;
  const theme = getDomainTheme(paper.domain);
  const timeline = resolveTimelineAtSecond(reel, elapsedSec);
  const { scene, sceneIndex, sceneProgressPct, chapterIndex, totalDurationSec } = timeline;

  const [activeGlossaryPopup, setActiveGlossaryPopup] = useState<GlossaryTerm | null>(null);
  const [isPreparingAudio, setIsPreparingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioRetryToken, setAudioRetryToken] = useState(0);
  const [resolvedAudio, setResolvedAudio] = useState<ResolvedReelAudio | null>(() => {
    if (reel.audioUrl) {
      return {
        audioUrl: reel.audioUrl,
        audioDurationSec: reel.audioDurationSec,
        audioModel: reel.audioModel,
        sceneTimings: reel.sceneTimings,
      };
    }
    return getCachedReelAudio(reel.id);
  });
  const [audioElDuration, setAudioElDuration] = useState<number>(reel.audioDurationSec ?? 0);
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [audioSourceBadge, setAudioSourceBadge] = useState<'supabase' | 'reading' | 'muted' | 'loading'>(
    isMuted ? 'muted' : reel.audioUrl ? 'supabase' : 'loading'
  );

  const generatedOwnerId = useId();
  const ownerId = audioOwnerIdProp || generatedOwnerId;
  const ownerIdRef = useRef<string>(ownerId);
  ownerIdRef.current = ownerId;

  const loadedAudioUrlRef = useRef<string | null>(null);
  const retriedCanonicalFromBlobRef = useRef<string | null>(null);
  const activeFetchAbortRef = useRef<AbortController | null>(null);
  const pendingSeekStoryboardSecRef = useRef<number | null>(null);
  const lastHandledSeekRevRef = useRef<number>(seekRevision);
  const speedRef = useRef<PlaybackSpeed>(speed);
  speedRef.current = speed;

  const elapsedSecRef = useRef<number>(elapsedSec);
  elapsedSecRef.current = elapsedSec;

  const isSignedInRef = useRef<boolean>(isSignedIn);
  isSignedInRef.current = isSignedIn;

  const scenesRef = useRef(reel.scenes);
  scenesRef.current = reel.scenes;

  const totalDurationSecRef = useRef<number>(totalDurationSec);
  totalDurationSecRef.current = totalDurationSec;

  const onElapsedChangeRef = useRef(onElapsedChange);
  onElapsedChangeRef.current = onElapsedChange;

  const onPlaybackCompleteRef = useRef(onPlaybackComplete);
  onPlaybackCompleteRef.current = onPlaybackComplete;

  const onPauseRef = useRef(onPause);
  onPauseRef.current = onPause;

  const effectiveAudio = useMemo<ResolvedReelAudio | null>(() => {
    if (reel.audioUrl) {
      return {
        audioUrl: reel.audioUrl,
        audioDurationSec: reel.audioDurationSec,
        audioModel: reel.audioModel,
        sceneTimings: reel.sceneTimings,
      };
    }
    if (resolvedAudio?.audioUrl) return resolvedAudio;
    return getCachedReelAudio(reel.id);
  }, [reel.audioUrl, reel.audioDurationSec, reel.audioModel, reel.sceneTimings, reel.id, resolvedAudio]);

  const effectiveAudioRef = useRef<ResolvedReelAudio | null>(effectiveAudio);
  effectiveAudioRef.current = effectiveAudio;

  const tapTimerRef = useRef<number | null>(null);
  const lastTapAtRef = useRef<number>(0);

  const subtitleState = useMemo(
    () => resolveSubtitleState(scene.narration, sceneProgressPct),
    [scene.narration, sceneProgressPct]
  );

  // Preconnect CDN origin whenever this reel has a Supabase audioUrl
  useEffect(() => {
    if (reel.audioUrl) {
      ensureAudioOriginPreconnect(reel.audioUrl);
    }
  }, [reel.audioUrl]);

  // Reset audio state cleanly whenever switching to a different reel
  // (without interrupting if openFullscreenReel already primed this exact reel on our singleton)
  useEffect(() => {
    setActiveGlossaryPopup(null);
    setAudioError(null);
    setIsPreparingAudio(false);
    setAudioRetryToken(0);
    setAudioElDuration(reel.audioDurationSec ?? 0);
    pendingSeekStoryboardSecRef.current = null;
    retriedCanonicalFromBlobRef.current = null;

    if (activeFetchAbortRef.current) {
      activeFetchAbortRef.current.abort();
      activeFetchAbortRef.current = null;
    }

    const sharedState = getSharedAudioState();
    const alreadyPrimedForThisReel =
      Boolean(reel.audioUrl) &&
      sharedState.ownerId === ownerIdRef.current &&
      sharedState.loadedUrl === reel.audioUrl;

    if (alreadyPrimedForThisReel) {
      loadedAudioUrlRef.current = reel.audioUrl!;
    } else {
      loadedAudioUrlRef.current = null;
      stopSharedAudioIfOwner(ownerIdRef.current, true);
    }

    if (reel.audioUrl) {
      setResolvedAudio({
        audioUrl: reel.audioUrl,
        audioDurationSec: reel.audioDurationSec,
        audioModel: reel.audioModel,
        sceneTimings: reel.sceneTimings,
      });
    } else {
      setResolvedAudio(getCachedReelAudio(reel.id));
    }
  }, [reel.id, reel.audioUrl, reel.audioDurationSec, reel.audioModel, reel.sceneTimings]);

  // Clear pending tap timer, abort fetches, and pause/reset singleton only if we own it on unmount
  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
      if (activeFetchAbortRef.current) {
        activeFetchAbortRef.current.abort();
        activeFetchAbortRef.current = null;
      }
      stopSharedAudioIfOwner(ownerIdRef.current, true);
    };
  }, []);

  // Pause audio and abort pending studio audio requests when switching browser tabs
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (activeFetchAbortRef.current) {
          activeFetchAbortRef.current.abort();
          activeFetchAbortRef.current = null;
        }
        const sharedState = getSharedAudioState();
        if (sharedState.ownerId === ownerIdRef.current && sharedState.element && !sharedState.element.paused) {
          try {
            sharedState.element.pause();
          } catch {
            // Ignore
          }
          onPauseRef.current();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Immediately pause, reset currentTime = 0, and abort pending fetches when card loses active focus
  useEffect(() => {
    if (isActive) return;
    setIsPreparingAudio(false);
    if (activeFetchAbortRef.current) {
      activeFetchAbortRef.current.abort();
      activeFetchAbortRef.current = null;
    }
    stopSharedAudioIfOwner(ownerIdRef.current, true);
  }, [isActive]);

  // Bind single-track singleton <audio> master-clock events strictly while this player isActive
  useEffect(() => {
    if (!isActive) return;
    const audio = getSharedAudioElement();
    if (!audio) return;

    const ownsSingleton = () => getSharedAudioState().ownerId === ownerIdRef.current;

    const getEffectiveDuration = () => {
      if (audio.duration > 0 && Number.isFinite(audio.duration)) return audio.duration;
      const meta = effectiveAudioRef.current;
      if (meta?.audioDurationSec && meta.audioDurationSec > 0) return meta.audioDurationSec;
      return totalDurationSecRef.current;
    };

    const handleLoadedMetadata = () => {
      if (!ownsSingleton()) return;
      if (audio.duration > 0 && Number.isFinite(audio.duration)) {
        setAudioElDuration(audio.duration);
      }
      if (pendingSeekStoryboardSecRef.current !== null) {
        const target = mapStoryboardSecToAudioSec({
          scenes: scenesRef.current,
          sceneTimings: effectiveAudioRef.current?.sceneTimings,
          storyboardSec: pendingSeekStoryboardSecRef.current,
          audioDuration: getEffectiveDuration(),
        });
        pendingSeekStoryboardSecRef.current = null;
        try {
          audio.currentTime = target;
        } catch {
          // Ignore seek errors on unbuffered streams
        }
      }
    };

    const handleTimeUpdate = () => {
      if (!ownsSingleton() || !loadedAudioUrlRef.current) return;
      const mapped = resolveSceneFromAudioTime({
        scenes: scenesRef.current,
        sceneTimings: effectiveAudioRef.current?.sceneTimings,
        currentTime: audio.currentTime,
        audioDuration: getEffectiveDuration(),
      });
      onElapsedChangeRef.current?.(mapped.storyboardElapsedSec);
    };

    const handleEnded = () => {
      if (!ownsSingleton() || !loadedAudioUrlRef.current) return;
      onElapsedChangeRef.current?.(totalDurationSecRef.current);
      onPlaybackCompleteRef.current?.();
      onPauseRef.current();
    };

    const handleError = () => {
      if (!ownsSingleton() || !loadedAudioUrlRef.current) return;
      const canonical = effectiveAudioRef.current?.audioUrl;
      // If a cached blob: URL failed, transparently fall back once to canonical HTTPS URL
      if (
        canonical &&
        audio.src.startsWith('blob:') &&
        retriedCanonicalFromBlobRef.current !== canonical
      ) {
        retriedCanonicalFromBlobRef.current = canonical;
        primeAndPlaySharedAudio({
          ownerId: ownerIdRef.current,
          src: canonical,
          canonicalUrl: canonical,
          playbackRate: speedRef.current,
          startAtSec: elapsedSecRef.current,
        });
        return;
      }
      setIsPreparingAudio(false);
      setAudioError('Studio audio could not play right now.');
      setAudioSourceBadge('reading');
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [isActive]);

  // Instant seeking on the single MP3 track whenever parent bumps seekRevision (chapter pills / scene arrows / glossary jumps)
  useEffect(() => {
    if (seekRevision === lastHandledSeekRevRef.current) return;
    lastHandledSeekRevRef.current = seekRevision;
    if (!isActive || isMuted) return;

    const sharedState = getSharedAudioState();
    const audio = sharedState.element;
    const owns = sharedState.ownerId === ownerIdRef.current;
    const dur =
      (audio && owns && audio.duration > 0 && Number.isFinite(audio.duration)
        ? audio.duration
        : effectiveAudioRef.current?.audioDurationSec) || totalDurationSecRef.current;

    if (audio && owns && loadedAudioUrlRef.current && audio.readyState >= 1) {
      const targetAudioSec = mapStoryboardSecToAudioSec({
        scenes: scenesRef.current,
        sceneTimings: effectiveAudioRef.current?.sceneTimings,
        storyboardSec: elapsedSecRef.current,
        audioDuration: dur,
      });
      try {
        audio.currentTime = targetAudioSec;
      } catch {
        // Ignore seek error
      }
    } else {
      pendingSeekStoryboardSecRef.current = elapsedSecRef.current;
    }
  }, [seekRevision, isActive, isMuted]);

  // Single-Track Master-Clock Playback & Lazy Audio Upgrade Effect
  useEffect(() => {
    if (!isActive || !isPlaying) {
      setIsPreparingAudio(false);
      if (activeFetchAbortRef.current) {
        activeFetchAbortRef.current.abort();
        activeFetchAbortRef.current = null;
      }
      stopSharedAudioIfOwner(ownerIdRef.current, false);
      return;
    }

    let cancelled = false;
    let clockIntervalId: number | null = null;
    let advanceTimerId: number | null = null;

    const startSilentVisualReadingTimer = () => {
      if (cancelled) return;
      setIsPreparingAudio(false);
      let localElapsed = Math.max(0, Math.min(elapsedSecRef.current, totalDurationSecRef.current));
      let lastTick = performance.now();

      clockIntervalId = window.setInterval(() => {
        if (cancelled) return;
        const now = performance.now();
        const deltaSec = (now - lastTick) / 1000;
        lastTick = now;

        const currentState = resolveTimelineAtSecond(
          {
            scenes: scenesRef.current,
            chapters: reel.chapters,
            totalDurationSec: totalDurationSecRef.current,
          },
          localElapsed
        );
        const readingDurSec = Math.max(2, computeMutedReadingDurationSec(currentState.scene.narration));
        const sceneDur = Math.max(1, currentState.scene.durationSec);
        const storyboardRate = (sceneDur / readingDurSec) * Math.max(0.5, speedRef.current);

        localElapsed = Math.min(totalDurationSecRef.current, localElapsed + deltaSec * storyboardRate);
        onElapsedChangeRef.current?.(localElapsed);

        if (localElapsed >= totalDurationSecRef.current) {
          if (clockIntervalId !== null) {
            window.clearInterval(clockIntervalId);
            clockIntervalId = null;
          }
          advanceTimerId = window.setTimeout(() => {
            if (cancelled) return;
            onPlaybackCompleteRef.current?.();
            onPauseRef.current();
          }, 250);
        }
      }, 120);
    };

    const startStreamingMp3 = (audioMeta: ResolvedReelAudio) => {
      if (cancelled) return;
      const audio = getSharedAudioElement();
      if (!audio) return;
      setIsPreparingAudio(false);
      setAudioError(null);
      setAudioSourceBadge('supabase');

      const sharedState = getSharedAudioState();
      const isAlreadyLoadedOnSingleton =
        sharedState.ownerId === ownerIdRef.current &&
        sharedState.loadedUrl === audioMeta.audioUrl &&
        Boolean(audio.src);

      const resolvedPlaybackSrc =
        getWarmAudioUrlSync(audioMeta.audioUrl) ||
        audioMeta.playbackUrl ||
        audioMeta.audioUrl;

      loadedAudioUrlRef.current = audioMeta.audioUrl;

      if (!isAlreadyLoadedOnSingleton) {
        pendingSeekStoryboardSecRef.current = elapsedSecRef.current > 0.25 ? elapsedSecRef.current : null;
        primeAndPlaySharedAudio({
          ownerId: ownerIdRef.current,
          src: resolvedPlaybackSrc,
          canonicalUrl: audioMeta.audioUrl,
          playbackRate: speedRef.current,
          startAtSec: elapsedSecRef.current,
          onPlaybackBlocked: () => {
            if (!cancelled) {
              setAudioError('Tap Retry Studio Audio to start voice playback.');
              setAudioSourceBadge('reading');
              startSilentVisualReadingTimer();
            }
          },
        });
        return;
      }

      audio.muted = false;
      audio.playbackRate = speedRef.current;

      if (audio.readyState >= 1) {
        const dur =
          audio.duration > 0 && Number.isFinite(audio.duration)
            ? audio.duration
            : audioMeta.audioDurationSec || totalDurationSecRef.current;
        const currentMapped = resolveSceneFromAudioTime({
          scenes: scenesRef.current,
          sceneTimings: audioMeta.sceneTimings,
          currentTime: audio.currentTime,
          audioDuration: dur,
        });
        if (Math.abs(currentMapped.storyboardElapsedSec - elapsedSecRef.current) > 1.25) {
          try {
            audio.currentTime = mapStoryboardSecToAudioSec({
              scenes: scenesRef.current,
              sceneTimings: audioMeta.sceneTimings,
              storyboardSec: elapsedSecRef.current,
              audioDuration: dur,
            });
          } catch {
            // Ignore
          }
        }
      }

      if (audio.paused) {
        primeAndPlaySharedAudio({
          ownerId: ownerIdRef.current,
          src: audio.src || resolvedPlaybackSrc,
          canonicalUrl: audioMeta.audioUrl,
          playbackRate: speedRef.current,
          startAtSec: elapsedSecRef.current,
          onPlaybackBlocked: () => {
            if (!cancelled) {
              setAudioError('Tap Retry Studio Audio to start voice playback.');
              setAudioSourceBadge('reading');
              startSilentVisualReadingTimer();
            }
          },
        });
      }
    };

    // Case 1: Explicitly muted -> smooth silent visual reading mode (no audio network calls)
    if (isMuted) {
      stopSharedAudioIfOwner(ownerIdRef.current, false);
      setAudioSourceBadge('muted');
      startSilentVisualReadingTimer();
      return () => {
        cancelled = true;
        if (clockIntervalId !== null) window.clearInterval(clockIntervalId);
        if (advanceTimerId !== null) window.clearTimeout(advanceTimerId);
      };
    }

    // Case 2: Already have Supabase MP3 URL (from Firestore or session cache) -> play immediately, zero API calls!
    const existingAudio = effectiveAudioRef.current;
    if (existingAudio?.audioUrl && !audioError) {
      startStreamingMp3(existingAudio);
      return () => {
        cancelled = true;
        if (clockIntervalId !== null) window.clearInterval(clockIntervalId);
        if (advanceTimerId !== null) window.clearTimeout(advanceTimerId);
      };
    }

    // Case 3: Previous attempt failed / rate-limited -> keep running smooth silent visual reading mode
    if (audioError) {
      setAudioSourceBadge('reading');
      startSilentVisualReadingTimer();
      return () => {
        cancelled = true;
        if (clockIntervalId !== null) window.clearInterval(clockIntervalId);
        if (advanceTimerId !== null) window.clearTimeout(advanceTimerId);
      };
    }

    // Case 4: Older reel without audioUrl -> lazy-upgrade via POST /api/reel-audio once
    const abortController = new AbortController();
    activeFetchAbortRef.current = abortController;
    const unregisterAbort = registerAudioAbortController(abortController);
    setIsPreparingAudio(true);
    setAudioSourceBadge('loading');

    void fetchFullReelAudio({
      doiSlug: reel.id,
      scenes: reel.scenes,
      signal: abortController.signal,
    }).then((result) => {
      unregisterAbort();
      if (activeFetchAbortRef.current === abortController) {
        activeFetchAbortRef.current = null;
      }
      if (cancelled || abortController.signal.aborted || result.status === 'aborted') return;

      if (result.status === 'ready') {
        setResolvedAudio(result.data);
        if (isSignedInRef.current) {
          void persistReelAudioMetadata(reel.id, {
            audioUrl: result.data.audioUrl,
            audioDurationSec: result.data.audioDurationSec,
            audioModel: result.data.audioModel,
            sceneTimings: result.data.sceneTimings,
          });
        }
        startStreamingMp3(result.data);
      } else {
        setIsPreparingAudio(false);
        setAudioError(result.error);
        setAudioSourceBadge('reading');
        startSilentVisualReadingTimer();
      }
    });

    return () => {
      cancelled = true;
      unregisterAbort();
      abortController.abort();
      if (activeFetchAbortRef.current === abortController) {
        activeFetchAbortRef.current = null;
      }
      if (clockIntervalId !== null) window.clearInterval(clockIntervalId);
      if (advanceTimerId !== null) window.clearTimeout(advanceTimerId);
    };
  }, [isActive, isPlaying, isMuted, reel.id, reel.scenes, reel.chapters, audioError, audioRetryToken]);

  // Live speed adjustment on the singleton HTMLAudioElement without restarting narration
  useEffect(() => {
    const sharedState = getSharedAudioState();
    if (sharedState.ownerId === ownerIdRef.current && sharedState.element) {
      sharedState.element.playbackRate = speed;
    }
  }, [speed]);

  const handleRetryStudioAudio = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    unlockSharedAudio();
    loadedAudioUrlRef.current = null;
    setAudioError(null);
    setAudioRetryToken((t) => t + 1);
    if (isMuted) {
      onToggleMute();
    }
    if (!isPlaying) {
      onResume();
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, textarea, [role="dialog"]')) {
      return;
    }
    if (!onSingleTap && !onDoubleTap) return;

    // Unlock audio element synchronously inside user tap gesture
    unlockSharedAudio();

    const now = Date.now();
    const delta = now - lastTapAtRef.current;

    if (delta > 0 && delta <= 240) {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapAtRef.current = 0;
      if (!isSignedIn) {
        onPause();
        stopAllSharedAudio();
        openSignInModal('like');
        return;
      }
      setHeartBurstKey((k) => k + 1);
      onDoubleTap?.();
      return;
    }

    lastTapAtRef.current = now;
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      lastTapAtRef.current = 0;
      onSingleTap?.();
    }, 240);
  };

  const handleGlossaryTap = (term: GlossaryTerm) => {
    if (isPlaying) onPause();
    setActiveGlossaryPopup(term);
  };

  const isWidescreen = mode === '16:9';
  const isFullscreenVariant = variant === 'fullscreen';

  const containerClass = isWidescreen
    ? 'relative w-full min-h-[530px] rounded-3xl overflow-hidden bg-white border border-[#181C3A]/15 flex flex-col justify-between shadow-[0_22px_55px_-16px_rgba(24,28,58,0.16)] select-none'
    : isFullscreenVariant
      ? 'relative w-full h-full max-w-[460px] mx-auto sm:rounded-3xl overflow-hidden bg-white sm:border sm:border-white/20 flex flex-col justify-between shadow-2xl select-none'
      : 'relative w-full max-w-[420px] min-h-[560px] sm:h-[640px] rounded-3xl overflow-hidden bg-white border border-[#181C3A]/15 flex flex-col justify-between shadow-[0_22px_55px_-16px_rgba(24,28,58,0.16)] select-none cursor-pointer';

  return (
    <section
      aria-label={`Research reel: ${paper.title}`}
      data-testid="reel-stage"
      data-player-mode={mode}
      data-player-variant={variant}
      onClick={handleStageClick}
      onPointerDown={() => unlockSharedAudio()}
      className={containerClass}
    >
      {/* Audio plays through the persistent app-root singleton HTMLAudioElement (managed by ReelPlayerContext / ttsEngine) */}

      {/* Domain-Adaptive Gradient Backdrop */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-65"
        style={{ backgroundImage: theme.gradientCss }}
      />

      {/* Double-Tap Heart Burst Animation Overlay */}
      <AnimatePresence>
        {heartBurstKey > 0 && (
          <motion.div
            key={`heart-burst-${heartBurstKey}`}
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.25, 1.05, 1.4] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center"
          >
            <div className="w-24 h-24 rounded-full bg-white/85 backdrop-blur-xs shadow-2xl flex items-center justify-center border border-[#F43F5E]/30">
              <Heart className="w-12 h-12 fill-[#F43F5E] text-[#F43F5E]" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Header: Story-Style Chapter Progress Bar + Stamps */}
      <div className="relative z-10 p-3.5 sm:p-4 pb-2 space-y-2 bg-white/85 backdrop-blur-xs border-b border-[#181C3A]/10">
        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${reel.chapters.length}, minmax(0, 1fr))` }}
          role="group"
          aria-label="Story chapter progress"
        >
          {reel.chapters.map((ch, idx) => {
            const span = Math.max(1, ch.endSec - ch.startSec);
            let pct = 0;
            if (idx < chapterIndex) pct = 100;
            else if (idx === chapterIndex) {
              pct = Math.min(100, Math.max(0, ((elapsedSec - ch.startSec) / span) * 100));
            }
            const bufferingThisChapter = idx === chapterIndex && isPreparingAudio;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockSharedAudio();
                  const sharedState = getSharedAudioState();
                  const audio = sharedState.element;
                  const owns = sharedState.ownerId === ownerIdRef.current;
                  if (audio && owns && loadedAudioUrlRef.current && audio.readyState >= 1) {
                    const targetAudioSec = getChapterAudioStartSec({
                      chapter: ch,
                      scenes: scenesRef.current,
                      sceneTimings: effectiveAudioRef.current?.sceneTimings,
                      audioDuration:
                        audio.duration > 0 && Number.isFinite(audio.duration)
                          ? audio.duration
                          : audioElDuration || totalDurationSec,
                    });
                    try {
                      audio.currentTime = targetAudioSec;
                    } catch {
                      // Ignore seek quirk
                    }
                  } else {
                    pendingSeekStoryboardSecRef.current = ch.startSec;
                  }
                  onSeekSecond(ch.startSec);
                }}
                aria-label={`Jump to chapter ${ch.label}`}
                className="text-left group focus-visible:outline-none focus-visible:ring-1 rounded"
              >
                <div
                  className={`h-1.5 bg-[#181C3A]/12 rounded-full overflow-hidden ${
                    bufferingThisChapter ? 'animate-pulse ring-1 ring-[#4F46E5]/35' : ''
                  }`}
                >
                  {bufferingThisChapter ? (
                    <div
                      className="h-full w-full rounded-full animate-pulse opacity-65"
                      style={{ backgroundColor: theme.primary }}
                    />
                  ) : (
                    <motion.div
                      className="h-full rounded-full"
                      style={{ backgroundColor: theme.primary }}
                      initial={false}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                    />
                  )}
                </div>
                <div
                  className={`mt-1 text-[10px] font-mono truncate transition-colors ${
                    idx === chapterIndex
                      ? 'text-[#181C3A] font-semibold'
                      : 'text-[#181C3A]/55 group-hover:text-[#181C3A]'
                  }`}
                >
                  {ch.label.replace(/^\d+\.\s*/, '')}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase tracking-wider border-2 -rotate-2 shadow-2xs ${
                paper.isPreprint
                  ? 'bg-[#FFF1EB] text-[#C2410C] border-[#F97316]/60'
                  : 'bg-[#ECFDF5] text-[#065F46] border-[#10B981]/60'
              }`}
            >
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              {paper.isPreprint ? 'Preprint' : 'Peer-Reviewed'}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase tracking-wider bg-white text-[#181C3A] border-2 border-[#181C3A]/30 rotate-1 shadow-2xs">
              <BookOpen className="w-3 h-3" style={{ color: theme.primary }} aria-hidden="true" />
              Open Access
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            {isPreparingAudio && (
              <span
                data-testid="audio-preparing-pill"
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#EEF2FF] border border-[#4F46E5]/25 text-[10px] font-mono font-semibold text-[#4F46E5] animate-pulse"
              >
                Generating studio narration (first play only)...
              </span>
            )}
            {!isPreparingAudio && audioError && !isMuted && (
              <button
                type="button"
                data-testid="retry-studio-audio-btn"
                onClick={handleRetryStudioAudio}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFFBEB] border border-[#D97706]/40 text-[10px] font-semibold text-[#B45309] hover:bg-[#FEF3C7] transition-colors"
                title={audioError}
              >
                <RotateCw className="w-2.5 h-2.5" aria-hidden="true" />
                Retry Studio Audio
              </button>
            )}
            {onOpenDeepDive && isWidescreen && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDeepDive();
                }}
                className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-white border border-[#181C3A]/15 hover:border-[#4F46E5] text-[#181C3A]"
              >
                Deep Dive
              </button>
            )}
            <span className="text-[11px] font-mono font-medium text-[#181C3A]/70 tabular-nums shrink-0">
              {formatDuration(elapsedSec)} / {formatDuration(totalDurationSec)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-[#181C3A]/70 truncate">
          <span className="font-semibold" style={{ color: theme.primary }}>
            {paper.domain}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{paper.venue}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{paper.year}</span>
        </div>
      </div>

      {/* Center Animated Scene Stage (NO center Play overlay!) */}
      <div className="relative z-10 px-4 py-2.5 flex-1 min-h-0 flex flex-col justify-center overflow-y-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${reel.id}-${scene.id}`}
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.985 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-2"
          >
            <div className="text-xs font-mono font-semibold" style={{ color: theme.primary }}>
              {scene.chapterLabel}
            </div>
            <h2
              className={`font-display font-bold leading-tight text-[#181C3A] text-balance ${
                isWidescreen ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'
              }`}
            >
              {scene.headline}
            </h2>

            <SceneVisualStage
              scene={scene}
              paper={paper}
              hookLine={reel.hookLine}
              theme={theme}
              sceneProgressPct={sceneProgressPct}
              mode={mode}
            />

            <p className="text-xs text-[#181C3A]/85 leading-relaxed">
              <GlossaryInteractiveText
                text={scene.subtext}
                glossary={reel.glossary}
                theme={theme}
                onSelectTerm={handleGlossaryTap}
              />
            </p>
          </motion.div>
        </AnimatePresence>

        {/* Tappable Glossary Popup Card */}
        <AnimatePresence>
          {activeGlossaryPopup && (
            <motion.div
              role="dialog"
              aria-label={`Glossary definition: ${activeGlossaryPopup.term}`}
              initial={{ opacity: 0, y: 16, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              className="absolute left-4 right-4 bottom-3 z-30 bg-white border-2 rounded-2xl p-3.5 shadow-xl space-y-2"
              style={{ borderColor: theme.primary }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className="text-[10px] font-mono uppercase tracking-wider font-semibold"
                    style={{ color: theme.primary }}
                  >
                    Glossary Term
                  </span>
                  <h3 className="font-display text-sm font-bold text-[#181C3A]">
                    {activeGlossaryPopup.term}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveGlossaryPopup(null);
                  }}
                  aria-label="Close glossary popup"
                  className="p-1 rounded-lg text-[#181C3A]/60 hover:text-[#181C3A] hover:bg-[#F7F4ED]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-[#181C3A]/80 leading-relaxed">
                {activeGlossaryPopup.definition}
              </p>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    unlockSharedAudio();
                    onSeekSecond(activeGlossaryPopup.timestampSec);
                    setActiveGlossaryPopup(null);
                  }}
                  className="text-[11px] font-mono font-semibold hover:underline"
                  style={{ color: theme.primary }}
                >
                  Jump to @{formatDuration(activeGlossaryPopup.timestampSec)}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    unlockSharedAudio();
                    setActiveGlossaryPopup(null);
                    onResume();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#181C3A] text-white text-[11px] font-semibold"
                >
                  Resume
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Synchronized Subtitles & Transport Bar */}
      <div className="relative z-10 p-3 sm:p-4 pt-2 bg-white/92 backdrop-blur-xs border-t border-[#181C3A]/10 space-y-2">
        {/* Synced Subtitles */}
        <div
          data-testid="synced-subtitles"
          aria-live="polite"
          className="text-xs leading-relaxed text-[#181C3A]/60 line-clamp-2"
        >
          {subtitleState.phrases.map((phrase, idx) => {
            const active = idx === subtitleState.activeIndex;
            return (
              <span
                key={`${scene.id}-sub-${idx}`}
                style={
                  active
                    ? {
                        backgroundColor: theme.badgeBg,
                        color: '#181C3A',
                      }
                    : undefined
                }
                className={`transition-colors duration-200 rounded px-1 py-0.5 mr-1 ${
                  active ? 'font-semibold' : 'opacity-65'
                }`}
              >
                {phrase}
              </span>
            );
          })}
        </div>

        {/* Transport Bar: Compact preview footer on feed card, full transport in fullscreen & 16:9 */}
        {!isWidescreen && variant === 'card' ? (
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#181C3A]/10 text-[11px] text-[#181C3A]/70">
            <span className="font-medium truncate">
              Tap reel for full-screen · Double-tap to like
            </span>
            <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
              {sceneIndex + 1}/{reel.scenes.length} · Verified {reel.factCheckScore}%
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#181C3A]/10 flex-wrap">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockSharedAudio();
                  onTogglePlay();
                }}
                aria-label={isPlaying ? 'Pause reel playback' : 'Play reel playback'}
                style={{ backgroundColor: theme.primary }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white hover:opacity-95 text-xs font-semibold transition-opacity shadow-xs"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockSharedAudio();
                  onStepScene(-1);
                }}
                disabled={sceneIndex === 0}
                aria-label="Previous scene"
                className="p-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[#181C3A] disabled:opacity-35 hover:border-[#181C3A]/40 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockSharedAudio();
                  onStepScene(1);
                }}
                disabled={sceneIndex >= reel.scenes.length - 1}
                aria-label="Next scene"
                className="p-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[#181C3A] disabled:opacity-35 hover:border-[#181C3A]/40 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCycleSpeed();
                }}
                aria-label={`Playback speed ${speed}x`}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[11px] font-mono font-semibold text-[#181C3A] hover:border-[#181C3A]/40 transition-colors"
              >
                <Gauge className="w-3 h-3" aria-hidden="true" />
                {speed}x
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  unlockSharedAudio();
                  onToggleMute();
                }}
                aria-label={isMuted ? 'Unmute voiceover audio' : 'Mute voiceover audio'}
                aria-pressed={isMuted}
                data-audio-source={audioSourceBadge}
                className="p-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[#181C3A] hover:border-[#181C3A]/40 transition-colors"
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" style={{ color: theme.primary }} />}
              </button>
            </div>

            <div className="text-[11px] font-mono text-[#181C3A]/65 tabular-nums whitespace-nowrap shrink-0">
              {sceneIndex + 1}/{reel.scenes.length} · Verified {reel.factCheckScore}%
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
