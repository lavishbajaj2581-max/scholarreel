import type { FeedItem, GlossaryTerm } from '../types/scholar.ts';
import {
  normalizeToOpenAlexField,
  resolveOpenAlexDomain,
  type OpenAlexDomainName,
} from '../data/openalexTaxonomy.ts';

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
  // 4 Top-Level OpenAlex Domains
  'Physical Sciences': {
    key: 'Physical Sciences',
    primary: '#4F46E5',
    secondary: '#06B6D4',
    softSurface: 'rgba(79, 70, 229, 0.08)',
    badgeBg: 'rgba(79, 70, 229, 0.12)',
    badgeBorder: 'rgba(79, 70, 229, 0.35)',
    badgeText: '#3730A3',
    gradientCss: 'linear-gradient(135deg, rgba(79, 70, 229, 0.16) 0%, rgba(6, 182, 212, 0.14) 100%)',
    ringColor: 'rgba(79, 70, 229, 0.4)',
  },
  'Life Sciences': {
    key: 'Life Sciences',
    primary: '#10B981',
    secondary: '#14B8A6',
    softSurface: 'rgba(16, 185, 129, 0.08)',
    badgeBg: 'rgba(16, 185, 129, 0.12)',
    badgeBorder: 'rgba(16, 185, 129, 0.38)',
    badgeText: '#065F46',
    gradientCss: 'linear-gradient(135deg, rgba(16, 185, 129, 0.16) 0%, rgba(20, 184, 166, 0.14) 100%)',
    ringColor: 'rgba(16, 185, 129, 0.4)',
  },
  'Health Sciences': {
    key: 'Health Sciences',
    primary: '#FF5E5B',
    secondary: '#F43F5E',
    softSurface: 'rgba(255, 94, 91, 0.09)',
    badgeBg: 'rgba(255, 94, 91, 0.12)',
    badgeBorder: 'rgba(244, 63, 94, 0.38)',
    badgeText: '#BE123C',
    gradientCss: 'linear-gradient(135deg, rgba(255, 94, 91, 0.16) 0%, rgba(244, 63, 94, 0.13) 100%)',
    ringColor: 'rgba(244, 63, 94, 0.4)',
  },
  'Social Sciences': {
    key: 'Social Sciences',
    primary: '#F97316',
    secondary: '#6366F1',
    softSurface: 'rgba(249, 115, 22, 0.09)',
    badgeBg: 'rgba(249, 115, 22, 0.12)',
    badgeBorder: 'rgba(249, 115, 22, 0.38)',
    badgeText: '#9A3412',
    gradientCss: 'linear-gradient(135deg, rgba(249, 115, 22, 0.16) 0%, rgba(99, 102, 241, 0.13) 100%)',
    ringColor: 'rgba(249, 115, 22, 0.4)',
  },

  // Specific Fields & Legacy Signatures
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
  'Computer Science': {
    key: 'Computer Science',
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
  Energy: {
    key: 'Energy',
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
  'Environmental Science': {
    key: 'Environmental Science',
    primary: '#0284C7',
    secondary: '#00C49A',
    softSurface: 'rgba(2, 132, 199, 0.08)',
    badgeBg: 'rgba(2, 132, 199, 0.12)',
    badgeBorder: 'rgba(2, 132, 199, 0.38)',
    badgeText: '#075985',
    gradientCss: 'linear-gradient(135deg, rgba(2, 132, 199, 0.16) 0%, rgba(0, 196, 154, 0.14) 100%)',
    ringColor: 'rgba(2, 132, 199, 0.4)',
  },
  'Earth and Planetary Sciences': {
    key: 'Earth and Planetary Sciences',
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
  'Physics and Astronomy': {
    key: 'Physics and Astronomy',
    primary: '#7C3AED',
    secondary: '#D946EF',
    softSurface: 'rgba(124, 58, 237, 0.08)',
    badgeBg: 'rgba(124, 58, 237, 0.12)',
    badgeBorder: 'rgba(124, 58, 237, 0.36)',
    badgeText: '#5B21B6',
    gradientCss: 'linear-gradient(135deg, rgba(124, 58, 237, 0.16) 0%, rgba(217, 70, 239, 0.14) 100%)',
    ringColor: 'rgba(124, 58, 237, 0.4)',
  },
  Mathematics: {
    key: 'Mathematics',
    primary: '#7C3AED',
    secondary: '#4F46E5',
    softSurface: 'rgba(124, 58, 237, 0.08)',
    badgeBg: 'rgba(124, 58, 237, 0.12)',
    badgeBorder: 'rgba(124, 58, 237, 0.36)',
    badgeText: '#5B21B6',
    gradientCss: 'linear-gradient(135deg, rgba(124, 58, 237, 0.16) 0%, rgba(79, 70, 229, 0.14) 100%)',
    ringColor: 'rgba(124, 58, 237, 0.4)',
  },
  Neuroscience: {
    key: 'Neuroscience',
    primary: '#7C3AED',
    secondary: '#14B8A6',
    softSurface: 'rgba(124, 58, 237, 0.08)',
    badgeBg: 'rgba(124, 58, 237, 0.12)',
    badgeBorder: 'rgba(124, 58, 237, 0.36)',
    badgeText: '#5B21B6',
    gradientCss: 'linear-gradient(135deg, rgba(124, 58, 237, 0.15) 0%, rgba(20, 184, 166, 0.13) 100%)',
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
  'Economics, Econometrics and Finance': {
    key: 'Economics, Econometrics and Finance',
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
  const direct = DOMAIN_THEMES[domain];
  if (direct) return direct;

  const normalizedField = normalizeToOpenAlexField(domain);
  if (DOMAIN_THEMES[normalizedField]) return DOMAIN_THEMES[normalizedField];

  const parentDomain: OpenAlexDomainName = resolveOpenAlexDomain(domain);
  return DOMAIN_THEMES[parentDomain] ?? DOMAIN_THEMES['Physical Sciences'];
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
  {
    axis: 'AI & ML',
    domains: ['AI & ML', 'Computer Science', 'Mathematics', 'Engineering', 'Decision Sciences'],
  },
  {
    axis: 'Energy',
    domains: ['Clean Energy & Batteries', 'Energy', 'Chemical Engineering'],
  },
  {
    axis: 'Bio/Med',
    domains: [
      'Biotech',
      'Medicine',
      'Life Sciences',
      'Health Sciences',
      'Neuroscience',
      'Biochemistry, Genetics and Molecular Biology',
      'Immunology and Microbiology',
      'Pharmacology, Toxicology and Pharmaceutics',
      'Agricultural and Biological Sciences',
      'Nursing',
      'Dentistry',
      'Health Professions',
      'Veterinary',
    ],
  },
  {
    axis: 'Climate',
    domains: ['Climate Science', 'Environmental Science', 'Earth and Planetary Sciences'],
  },
  {
    axis: 'Physics',
    domains: ['Physics', 'Physics and Astronomy', 'Chemistry'],
  },
  {
    axis: 'Econ/Mat',
    domains: [
      'Economics',
      'Materials Science',
      'Social Sciences',
      'Economics, Econometrics and Finance',
      'Arts and Humanities',
      'Business, Management and Accounting',
      'Psychology',
    ],
  },
];

/**
 * Aggregates viewed, liked, saved, and generated papers per domain into normalized Curiosity Radar axes.
 */
export function buildCuriosityRadarData(
  feedItems: FeedItem[],
  watchedIds: string[],
  likedIds: string[],
  savedIds: string[],
  generatedIds: string[] = [],
  currentUid?: string | null
): CuriosityRadarPoint[] {
  const watchedSet = new Set(watchedIds);
  const likedSet = new Set(likedIds);
  const savedSet = new Set(savedIds);
  const generatedSet = new Set(generatedIds);

  const rawPoints = RADAR_AXES.map((bucket) => {
    const bucketLower = new Set(bucket.domains.map((d) => d.toLowerCase()));
    let weighted = 0;
    let count = 0;
    for (const item of feedItems) {
      const domLower = (item.reel.domain || item.paper.domain || '').toLowerCase();
      const fieldLower = (item.reel.field || item.paper.field || '').toLowerCase();
      if (!bucketLower.has(domLower) && !bucketLower.has(fieldLower)) continue;

      const ids = [item.paper.id, item.reel.id, item.reel.paperId].filter(Boolean);
      const isWatched = ids.some((id) => watchedSet.has(id));
      const isLiked = ids.some((id) => likedSet.has(id));
      const isSaved = ids.some((id) => savedSet.has(id));
      const isGenerated =
        ids.some((id) => generatedSet.has(id)) ||
        (Boolean(currentUid) &&
          (item.reel.createdByUid === currentUid || item.paper.createdByUid === currentUid));

      if (isWatched) weighted += 2;
      if (isLiked) weighted += 1;
      if (isSaved) weighted += 1.5;
      if (isGenerated) weighted += 2.5;
      if (isWatched || isSaved || isGenerated) count += 1;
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

export interface CuriosityRadarSummary {
  viewedCount: number;
  savedCount: number;
  generatedCount: number;
  totalUniqueCount: number;
  topFields: Array<{ field: string; count: number }>;
}

/**
 * Computes Viewed / Saved / Generated counts and top explored fields for the Curiosity Radar page.
 */
export function buildCuriosityRadarSummary(
  feedItems: FeedItem[],
  watchedIds: string[],
  savedIds: string[],
  generatedIds: string[] = [],
  currentUid?: string | null
): CuriosityRadarSummary {
  const watchedSet = new Set(watchedIds);
  const savedSet = new Set(savedIds);
  const generatedSet = new Set(generatedIds);

  const uniqueViewed = new Set<string>();
  const uniqueSaved = new Set<string>();
  const uniqueGenerated = new Set<string>();
  const uniqueAll = new Set<string>();
  const fieldCounts = new Map<string, number>();

  for (const item of feedItems) {
    const key = item.reel.id || item.paper.id;
    const ids = [item.paper.id, item.reel.id, item.reel.paperId].filter(Boolean);
    const isWatched = ids.some((id) => watchedSet.has(id));
    const isSaved = ids.some((id) => savedSet.has(id));
    const isGenerated =
      ids.some((id) => generatedSet.has(id)) ||
      (Boolean(currentUid) &&
        (item.reel.createdByUid === currentUid || item.paper.createdByUid === currentUid));

    if (isWatched) uniqueViewed.add(key);
    if (isSaved) uniqueSaved.add(key);
    if (isGenerated) uniqueGenerated.add(key);

    if (isWatched || isSaved || isGenerated) {
      uniqueAll.add(key);
      const label = (item.reel.field || item.paper.field || item.reel.domain || item.paper.domain || '').trim();
      if (label) {
        fieldCounts.set(label, (fieldCounts.get(label) ?? 0) + 1);
      }
    }
  }

  const topFields = Array.from(fieldCounts.entries())
    .map(([field, count]) => ({ field, count }))
    .sort((a, b) => b.count - a.count || a.field.localeCompare(b.field))
    .slice(0, 6);

  return {
    viewedCount: Math.max(uniqueViewed.size, watchedSet.size),
    savedCount: Math.max(uniqueSaved.size, savedSet.size),
    generatedCount: Math.max(uniqueGenerated.size, generatedSet.size),
    totalUniqueCount: uniqueAll.size,
    topFields,
  };
}

