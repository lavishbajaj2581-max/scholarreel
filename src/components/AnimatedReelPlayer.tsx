import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  FeedItem,
  GlossaryTerm,
  Paper,
  PlaybackSpeed,
  ReelScene,
} from '../types/scholar';
import {
  formatDuration,
  resolveSubtitleState,
  resolveTimelineAtSecond,
} from '../lib/reelLogic';
import {
  getDomainTheme,
  tokenizeTextWithGlossary,
  type DomainTheme,
} from '../lib/domainThemes';
import { SafeSvgDiagram } from '../lib/safeSvg';
import {
  cancelBrowserSpeech,
  prefetchSceneAudio,
  resolveSceneAudio,
  speakWithBrowserFallback,
} from '../lib/ttsEngine';

export interface AnimatedReelPlayerProps {
  item: FeedItem;
  mode: '9:16' | '16:9';
  elapsedSec: number;
  isPlaying: boolean;
  isActive?: boolean;
  speed: PlaybackSpeed;
  isMuted: boolean;
  onTogglePlay: () => void;
  onPause: () => void;
  onResume: () => void;
  onSeekSecond: (sec: number) => void;
  onStepScene: (delta: -1 | 1) => void;
  onCycleSpeed: () => void;
  onToggleMute: () => void;
  onOpenDeepDive?: () => void;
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
  const chartHeightClass = mode === '16:9' ? 'h-56 sm:h-64' : 'h-44 sm:h-48';

  // 1. kinetic_hook
  if (kind === 'kinetic_hook') {
    const hookWords = (hookLine || scene.headline).split(/\s+/).slice(0, 32);
    return (
      <div
        data-testid="scene-visual-kinetic_hook"
        className="w-full bg-white border border-[#181C3A]/15 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-xs"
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
      className={`w-full ${mode === '16:9' ? 'h-56' : 'h-44'} bg-white border border-[#181C3A]/15 rounded-2xl p-3 flex flex-col shadow-xs overflow-hidden`}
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
  elapsedSec,
  isPlaying,
  isActive = true,
  speed,
  isMuted,
  onTogglePlay,
  onPause,
  onResume,
  onSeekSecond,
  onStepScene,
  onCycleSpeed,
  onToggleMute,
  onOpenDeepDive,
}) => {
  const { paper, reel } = item;
  const theme = getDomainTheme(paper.domain);
  const timeline = resolveTimelineAtSecond(reel, elapsedSec);
  const { scene, sceneIndex, sceneProgressPct, chapterIndex, totalDurationSec } = timeline;

  const [activeGlossaryPopup, setActiveGlossaryPopup] = useState<GlossaryTerm | null>(null);
  const [holdPaused, setHoldPaused] = useState(false);
  const [audioSourceBadge, setAudioSourceBadge] = useState<'gemini' | 'cache' | 'fallback' | 'muted'>(
    isMuted ? 'muted' : 'gemini'
  );
  const wasPlayingOnHoldRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const subtitleState = useMemo(
    () => resolveSubtitleState(scene.narration, sceneProgressPct),
    [scene.narration, sceneProgressPct]
  );

  useEffect(() => {
    setActiveGlossaryPopup(null);
  }, [reel.id]);

  // Pre-fetch next scene audio ONLY while actively playing & unmuted on the active reel
  useEffect(() => {
    if (isMuted) {
      setAudioSourceBadge('muted');
      return;
    }
    if (!isActive || !isPlaying) return;
    const toneStyle = `Engaging scholarly narrator explaining ${paper.domain}`;
    const nextScene = reel.scenes[sceneIndex + 1];
    if (nextScene) {
      prefetchSceneAudio({
        reelId: reel.id,
        sceneId: nextScene.id,
        text: nextScene.narration,
        style: toneStyle,
      });
    }
  }, [isActive, isMuted, isPlaying, paper.domain, reel.id, reel.scenes, sceneIndex]);

  // Voiceover audio playback & seamless window.speechSynthesis fallback
  useEffect(() => {
    let cancelled = false;

    const stopAudio = () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      cancelBrowserSpeech();
    };

    if (!isPlaying || isMuted) {
      stopAudio();
      if (isMuted) setAudioSourceBadge('muted');
      return stopAudio;
    }

    const toneStyle = `Engaging scholarly narrator explaining ${paper.domain}`;
    void resolveSceneAudio({
      reelId: reel.id,
      sceneId: scene.id,
      text: scene.narration,
      style: toneStyle,
    }).then((res) => {
      if (cancelled) return;
      if (res.blobUrl && (res.source === 'gemini' || res.source === 'cache')) {
        setAudioSourceBadge(res.source);
        const audio = new Audio(res.blobUrl);
        audio.playbackRate = speed;
        audioRef.current = audio;
        void audio.play().catch(() => {
          if (!cancelled) {
            setAudioSourceBadge('fallback');
            speakWithBrowserFallback(scene.narration, speed);
          }
        });
      } else {
        setAudioSourceBadge('fallback');
        speakWithBrowserFallback(scene.narration, speed);
      }
    });

    return () => {
      cancelled = true;
      stopAudio();
    };
  }, [isPlaying, isMuted, reel.id, scene.id, scene.narration, paper.domain]);

  // Live speed update on active HTMLAudioElement
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  const handleHoldStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    wasPlayingOnHoldRef.current = isPlaying;
    if (isPlaying) {
      onPause();
      setHoldPaused(true);
    }
  };

  const handleHoldEnd = () => {
    if (holdPaused && wasPlayingOnHoldRef.current) {
      onResume();
    }
    setHoldPaused(false);
  };

  const handleGlossaryTap = (term: GlossaryTerm) => {
    if (isPlaying) onPause();
    setActiveGlossaryPopup(term);
  };

  const isWidescreen = mode === '16:9';

  return (
    <section
      aria-label={`Research reel: ${paper.title}`}
      data-testid="reel-stage"
      data-player-mode={mode}
      onPointerDown={handleHoldStart}
      onPointerUp={handleHoldEnd}
      onPointerCancel={handleHoldEnd}
      onPointerLeave={handleHoldEnd}
      className={
        isWidescreen
          ? 'relative w-full min-h-[530px] rounded-3xl overflow-hidden bg-white border border-[#181C3A]/15 flex flex-col justify-between shadow-[0_22px_55px_-16px_rgba(24,28,58,0.16)] select-none'
          : 'relative w-full max-w-[420px] min-h-[670px] sm:h-[730px] rounded-3xl overflow-hidden bg-white border border-[#181C3A]/15 flex flex-col justify-between shadow-[0_22px_55px_-16px_rgba(24,28,58,0.16)] select-none'
      }
    >
      {/* Domain-Adaptive Gradient Backdrop */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-65"
        style={{ backgroundImage: theme.gradientCss }}
      />

      {/* Top Header: Story-Style Chapter Progress Bar + Tilted Editorial Stamps */}
      <div className="relative z-10 p-3.5 sm:p-4 pb-2 space-y-2.5 bg-white/85 backdrop-blur-xs border-b border-[#181C3A]/10">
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
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onSeekSecond(ch.startSec)}
                aria-label={`Jump to chapter ${ch.label}`}
                className="text-left group focus-visible:outline-none focus-visible:ring-1 rounded"
              >
                <div className="h-1.5 bg-[#181C3A]/12 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: theme.primary }}
                    initial={false}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.22, ease: 'easeOut' }}
                  />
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

          <div className="flex items-center gap-2">
            {onOpenDeepDive && (
              <button
                type="button"
                onClick={onOpenDeepDive}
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

      {/* Center Animated Scene Stage */}
      <div className="relative z-10 px-4 py-3 flex-1 min-h-0 flex flex-col justify-center overflow-y-auto">
        {holdPaused && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 px-2.5 py-1 rounded-full bg-[#181C3A] text-[#F7F4ED] text-[10px] font-mono">
            Paused while holding
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={`${reel.id}-${scene.id}`}
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.985 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-2.5"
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
                  onClick={() => setActiveGlossaryPopup(null)}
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
                  onClick={() => {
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
                  onClick={() => {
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

      {/* Bottom Synchronized Subtitles & Transport Controls */}
      <div className="relative z-10 p-3.5 sm:p-4 pt-2.5 bg-white/92 backdrop-blur-xs border-t border-[#181C3A]/10 space-y-2.5">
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

        {/* Transport Bar: Play/Pause, Step Scene, Speed Toggle, Mute/Unmute */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#181C3A]/10 flex-wrap">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause reel playback' : 'Play reel playback'}
              style={{ backgroundColor: theme.primary }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white hover:opacity-95 text-xs font-semibold transition-opacity shadow-xs"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              onClick={() => onStepScene(-1)}
              disabled={sceneIndex === 0}
              aria-label="Previous scene"
              className="p-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[#181C3A] disabled:opacity-35 hover:border-[#181C3A]/40 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onStepScene(1)}
              disabled={sceneIndex >= reel.scenes.length - 1}
              aria-label="Next scene"
              className="p-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[#181C3A] disabled:opacity-35 hover:border-[#181C3A]/40 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onCycleSpeed}
              aria-label={`Playback speed ${speed}x`}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#F7F4ED] border border-[#181C3A]/15 text-[11px] font-mono font-semibold text-[#181C3A] hover:border-[#181C3A]/40 transition-colors"
            >
              <Gauge className="w-3 h-3" aria-hidden="true" />
              {speed}x
            </button>

            <button
              type="button"
              onClick={onToggleMute}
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
      </div>
    </section>
  );
};
