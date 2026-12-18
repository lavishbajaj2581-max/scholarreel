import type { FeedItem, GlossaryTerm } from '../types/scholar';

export interface DomainTheme {
  key: string;
  primary: string;
  secondary: string;
  softSurface: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  gradientCss: string;
  ringColor: string;
}

const DOMAIN_THEMES: Record<string, DomainTheme> = {
  'AI & ML': {
    key: 'AI & ML',
    primary: '#4F46E5',
    secondary: '#06B6D4',
    softSurface: 'rgba(79, 70, 229, 0.08)',
    badgeBg: 'rgba(79, 70, 229, 0.12)',
    badgeBorder: 'rgba(79, 70, 229, 0.35)',
    badgeText: '#3730A3',
    gradientCss: 'linear-gradient(135deg, rgba(79, 70, 229, 0.16) 0%, rgba(6, 182, 212, 0.14) 100%)',
    ringColor: 'rgba(79, 70, 229, 0.4)',
  },
  'Clean Energy & Batteries': {
    key: 'Clean Energy & Batteries',
    primary: '#10B981',
    secondary: '#14B8A6',
    softSurface: 'rgba(16, 185, 129, 0.08)',
    badgeBg: 'rgba(16, 185, 129, 0.12)',
    badgeBorder: 'rgba(16, 185, 129, 0.38)',
    badgeText: '#065F46',
    gradientCss: 'linear-gradient(135deg, rgba(16, 185, 129, 0.16) 0%, rgba(20, 184, 166, 0.14) 100%)',
    ringColor: 'rgba(16, 185, 129, 0.4)',
  },
  Biotech: {
    key: 'Biotech',
    primary: '#FF5E5B',
    secondary: '#F43F5E',
    softSurface: 'rgba(255, 94, 91, 0.09)',
    badgeBg: 'rgba(255, 94, 91, 0.12)',
    badgeBorder: 'rgba(244, 63, 94, 0.38)',
    badgeText: '#BE123C',
    gradientCss: 'linear-gradient(135deg, rgba(255, 94, 91, 0.16) 0%, rgba(244, 63, 94, 0.13) 100%)',
    ringColor: 'rgba(244, 63, 94, 0.4)',
  },
  Medicine: {
    key: 'Medicine',
    primary: '#F43F5E',
    secondary: '#FF5E5B',
    softSurface: 'rgba(244, 63, 94, 0.08)',
    badgeBg: 'rgba(244, 63, 94, 0.12)',
    badgeBorder: 'rgba(244, 63, 94, 0.38)',
    badgeText: '#BE123C',
    gradientCss: 'linear-gradient(135deg, rgba(244, 63, 94, 0.15) 0%, rgba(255, 94, 91, 0.13) 100%)',
    ringColor: 'rgba(244, 63, 94, 0.4)',
  },
  'Climate Science': {
    key: 'Climate Science',
    primary: '#0284C7',
    secondary: '#00C49A',
    softSurface: 'rgba(2, 132, 199, 0.08)',
    badgeBg: 'rgba(2, 132, 199, 0.12)',
    badgeBorder: 'rgba(2, 132, 199, 0.38)',
    badgeText: '#075985',
    gradientCss: 'linear-gradient(135deg, rgba(2, 132, 199, 0.16) 0%, rgba(0, 196, 154, 0.14) 100%)',
    ringColor: 'rgba(2, 132, 199, 0.4)',
  },
  Physics: {
    key: 'Physics',
    primary: '#7C3AED',
    secondary: '#D946EF',
    softSurface: 'rgba(124, 58, 237, 0.08)',
    badgeBg: 'rgba(124, 58, 237, 0.12)',
    badgeBorder: 'rgba(124, 58, 237, 0.36)',
    badgeText: '#5B21B6',
    gradientCss: 'linear-gradient(135deg, rgba(124, 58, 237, 0.16) 0%, rgba(217, 70, 239, 0.14) 100%)',
    ringColor: 'rgba(124, 58, 237, 0.4)',
  },
  Economics: {
    key: 'Economics',
    primary: '#F97316',
    secondary: '#6366F1',
    softSurface: 'rgba(249, 115, 22, 0.09)',
    badgeBg: 'rgba(249, 115, 22, 0.12)',
    badgeBorder: 'rgba(249, 115, 22, 0.38)',
    badgeText: '#9A3412',
    gradientCss: 'linear-gradient(135deg, rgba(249, 115, 22, 0.16) 0%, rgba(99, 102, 241, 0.13) 100%)',
    ringColor: 'rgba(249, 115, 22, 0.4)',
  },
  'Materials Science': {
    key: 'Materials Science',
    primary: '#6366F1',
    secondary: '#F97316',
    softSurface: 'rgba(99, 102, 241, 0.09)',
    badgeBg: 'rgba(99, 102, 241, 0.12)',
    badgeBorder: 'rgba(99, 102, 241, 0.38)',
    badgeText: '#3730A3',
    gradientCss: 'linear-gradient(135deg, rgba(99, 102, 241, 0.16) 0%, rgba(249, 115, 22, 0.13) 100%)',
    ringColor: 'rgba(99, 102, 241, 0.4)',
  },
};

export function getDomainTheme(domain: string): DomainTheme {
  return DOMAIN_THEMES[domain] ?? DOMAIN_THEMES['AI & ML'];
}

export interface TextSegment {
  text: string;
  glossaryTerm?: GlossaryTerm;
}

/**
 * Splits scene copy into plain text and interactive glossary term segments.
 * Matches full terms or concise parenthetical aliases (e.g. "MoE", "CCD", "LLZO").
 */
export function tokenizeTextWithGlossary(
  text: string,
  glossary: GlossaryTerm[]
): TextSegment[] {
  if (!text || !glossary.length) return [{ text }];

  const candidates: Array<{ phrase: string; entry: GlossaryTerm }> = [];
  for (const entry of glossary) {
    const clean = entry.term.trim();
    if (!clean) continue;
    const parenMatch = clean.match(/^(.+?)\s*\(([^)]+)\)$/);
    if (parenMatch) {
      candidates.push({ phrase: clean, entry });
      candidates.push({ phrase: parenMatch[1].trim(), entry });
      candidates.push({ phrase: parenMatch[2].trim(), entry });
    } else {
      candidates.push({ phrase: clean, entry });
    }
    // Match leading technical acronyms in multi-word terms (e.g. "LLZO" in "LLZO Garnet", "qLDPC" in "qLDPC Code")
    const firstWord = clean.split(/\s+/)[0];
    if (firstWord && firstWord !== clean && /^[a-z]?[A-Z]{2,}(?:-[A-Za-z0-9]+)?$/.test(firstWord)) {
      candidates.push({ phrase: firstWord, entry });
    }
    // Also support hyphen/space variants such as "Bridge RNA" vs "Bridge-RNA"
    if (clean.includes(' ')) {
      candidates.push({ phrase: clean.replace(/\s+/g, '-'), entry });
    }
  }

  candidates.sort((a, b) => b.phrase.length - a.phrase.length);

  const uniquePatterns: string[] = [];
  const phraseMap = new Map<string, GlossaryTerm>();
  for (const c of candidates) {
    const key = c.phrase.toLowerCase();
    if (key.length < 2 || phraseMap.has(key)) continue;
    phraseMap.set(key, c.entry);
    uniquePatterns.push(c.phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }

  if (uniquePatterns.length === 0) return [{ text }];

  const regex = new RegExp(`\\b(${uniquePatterns.join('|')})\\b`, 'gi');
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index) });
    }
    const matchedText = match[0];
    const termEntry = phraseMap.get(matchedText.toLowerCase());
    segments.push({
      text: matchedText,
      glossaryTerm: termEntry,
    });
    lastIndex = match.index + matchedText.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ text }];
}

export interface CuriosityRadarPoint {
  axis: string;
  domain: string;
  score: number;
  count: number;
}

const RADAR_AXES: Array<{ axis: string; domains: string[] }> = [
  { axis: 'AI & ML', domains: ['AI & ML'] },
  { axis: 'Energy', domains: ['Clean Energy & Batteries'] },
  { axis: 'Bio/Med', domains: ['Biotech', 'Medicine'] },
  { axis: 'Climate', domains: ['Climate Science'] },
  { axis: 'Physics', domains: ['Physics'] },
  { axis: 'Econ/Mat', domains: ['Economics', 'Materials Science'] },
];

/**
 * Aggregates watched, liked, and saved papers per domain into normalized Curiosity Radar axes.
 */
export function buildCuriosityRadarData(
  feedItems: FeedItem[],
  watchedIds: string[],
  likedIds: string[],
  savedIds: string[]
): CuriosityRadarPoint[] {
  const watchedSet = new Set(watchedIds);
  const likedSet = new Set(likedIds);
  const savedSet = new Set(savedIds);

  const rawPoints = RADAR_AXES.map((bucket) => {
    let weighted = 0;
    let count = 0;
    for (const item of feedItems) {
      if (!bucket.domains.includes(item.paper.domain)) continue;
      if (watchedSet.has(item.paper.id)) {
        weighted += 2;
        count += 1;
      }
      if (likedSet.has(item.paper.id)) weighted += 1;
      if (savedSet.has(item.paper.id)) weighted += 1;
    }
    return {
      axis: bucket.axis,
      domain: bucket.domains[0],
      weighted,
      count,
    };
  });

  const maxScore = Math.max(4, ...rawPoints.map((p) => p.weighted));
  return rawPoints.map((p) => ({
    axis: p.axis,
    domain: p.domain,
    score: Math.round((p.weighted / maxScore) * 100),
    count: p.count,
  }));
}
