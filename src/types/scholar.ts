import {
  OPENALEX_26_FIELDS,
  OPENALEX_DOMAINS,
} from '../data/openalexTaxonomy.ts';

export type ExplanationDepth = 'eli5' | 'practitioner' | 'scholarly';

export type PlaybackSpeed = 1 | 1.25 | 1.5;

export type AppRoute =
  | { view: 'knowledge-box'; biteSlug?: string }
  | { view: 'home' }
  | { view: 'how-it-works' }
  | { view: 'feed' }
  | { view: 'explore' }
  | { view: 'library' }
  | { view: 'radar' }
  | { view: 'admin' }
  | { view: 'field'; fieldSlug: string }
  | { view: 'reel'; paperId: string };

export interface InitialReelSummary {
  id: string;
  slug: string;
  title: string;
  field: string;
  fieldSlug: string;
  hookLine: string;
  reelUrl: string;
}

declare global {
  interface Window {
    __INITIAL_REELS__?: InitialReelSummary[];
  }
}

export type ResearchField = string;

export const LEGACY_RESEARCH_FIELDS = [
  'AI & ML',
  'Biotech',
  'Clean Energy & Batteries',
  'Climate Science',
  'Physics',
  'Medicine',
  'Economics',
  'Materials Science',
] as const;

export const RESEARCH_FIELDS: readonly string[] = OPENALEX_26_FIELDS;

export const ALL_STANDARD_INTERESTS: readonly string[] = Array.from(
  new Set([...OPENALEX_DOMAINS, ...OPENALEX_26_FIELDS, ...LEGACY_RESEARCH_FIELDS])
);

export type PaperStatus = 'draft' | 'published';

export interface Paper {
  id: string; // doiSlug
  doi: string;
  title: string;
  authors: string[];
  year: number;
  publishedAt: string;
  venue: string;
  isPreprint: boolean;
  openAccessLicense: string;
  domain: ResearchField | string;
  field: string;
  topics: string[];
  citations: number;
  trendScore: number;
  sourceUrl: string;
  pdfUrl: string;
  status: PaperStatus;
  createdAt?: unknown;
  createdByUid?: string;
  createdByName?: string;
  createdSource?: 'user' | 'admin' | 'bot' | 'agent' | 'seed';
}

export interface ReelChapter {
  id: string;
  label: string;
  startSec: number;
  endSec: number;
}

export type SceneVisualType =
  | 'kinetic_hook'
  | 'problem_vs_solution'
  | 'animated_chart'
  | 'animated_flowchart'
  | 'concept_svg'
  | 'equation_reveal'
  | 'takeaway_limits'
  // Legacy visual types kept for backwards compatibility with earlier Firestore docs
  | 'chart_area'
  | 'chart_bar'
  | 'chart_radar'
  | 'diagram_svg'
  | 'metric_spotlight';

export interface VisualDataPoint {
  name: string;
  primary: number;
  baseline?: number;
  unit?: string;
}

export interface FlowchartStep {
  title: string;
  detail: string;
}

export interface EquationVariable {
  symbol: string;
  meaning: string;
}

export interface ReelScene {
  id: string;
  chapterLabel: string;
  durationSec: number;
  visualType: SceneVisualType;
  headline: string;
  subtext: string;
  narration: string;
  visualData: {
    chartTitle?: string;
    chartKind?: 'bar' | 'line' | 'area' | 'radar';
    primaryLabel?: string;
    baselineLabel?: string;
    unit?: string;
    highlightNote?: string;
    metricValue?: string;
    metricLabel?: string;
    metricDelta?: string;
    points?: VisualDataPoint[];
    // problem_vs_solution
    gapTitle?: string;
    gapDetail?: string;
    solutionTitle?: string;
    solutionDetail?: string;
    // animated_flowchart
    steps?: FlowchartStep[];
    // equation_reveal
    formula?: string;
    formulaCaption?: string;
    variables?: EquationVariable[];
    // takeaway_limits
    impacts?: string[];
    limits?: string[];
  };
  svgCode: string;
}

export interface GlossaryTerm {
  term: string;
  definition: string;
  timestampSec: number;
}

export interface ReelSeoSection {
  heading: string;
  body: string;
}

export interface ReelSeoFaq {
  question: string;
  answer: string;
}

export interface ReelSeoFactTable {
  authors?: string;
  institution?: string;
  year?: string | number;
  venue?: string;
  field?: string;
  methodology?: string;
  keyResult?: string;
}

export interface ReelSeoData {
  metaTitle?: string;
  metaDescription?: string;
  keyTakeaway?: string;
  factTable?: ReelSeoFactTable;
  seoSections?: ReelSeoSection[];
  faqs?: ReelSeoFaq[];
}

export interface ReelSceneTiming {
  sceneId: string;
  startSec: number;
  endSec: number;
}

export interface Reel {
  id: string; // canonical Firestore doc.id (doiSlug)
  docId?: string; // explicit Firestore document ID copy
  paperId: string;
  slug?: string;
  fieldSlug?: string;
  title: string;
  hookLine: string;
  totalDurationSec: number;
  chapters: ReelChapter[];
  scenes: ReelScene[];
  audioUrl?: string;
  audioDurationSec?: number;
  audioModel?: string;
  sceneTimings?: ReelSceneTiming[];
  summaries: {
    eli5: string;
    practitioner: string;
    scholarly: string;
  };
  glossary: GlossaryTerm[];
  bibtex: string;
  factCheckScore: number;
  flaggedCount: number;
  viewCount: number;
  likeCount?: number;
  likes?: number;
  saveCount?: number;
  commentCount?: number;
  publishedAt: string;
  publishedAtIso?: string;
  updatedAtIso?: string;
  publishedAtMs?: number;
  sourceUrl?: string;
  createdAt?: unknown;
  status?: PaperStatus;
  domain?: string;
  field?: string;
  topics?: string[];
  authors?: string[];
  institutions?: string[];
  year?: number;
  venue?: string;
  isPreprint?: boolean;
  openAccessLicense?: string;
  pdfUrl?: string;
  citations?: number;
  trendScore?: number;
  seo?: ReelSeoData;
  createdByUid?: string;
  createdByName?: string;
  createdSource?: 'user' | 'admin' | 'bot' | 'agent' | 'seed';
}

export interface CatalogReelEntry {
  id: string;
  slug?: string;
  fieldSlug?: string;
  field?: string;
  domain?: string;
  title: string;
  hookLine?: string;
  year?: number;
  updatedAtIso?: string;
}

export interface FeedItem {
  paper: Paper;
  reel: Reel;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  interests: string[];
  defaultDepth: ExplanationDepth;
  savedIds: string[];
  likedIds: string[];
  watchedIds: string[];
  generatedIds?: string[];
  curiosityScore?: number;
  bitesReadIds?: string[];
  seenBiteIds?: string[];
  isAdmin: boolean;
  role?: string;
}

export interface AgentConfig {
  autoRefreshHours: number;
  papersPerBatch: number;
  targetDomains: string[];
  customKeywords: string[];
  autoPublish: boolean;
  lastCrawlAt: string;
  activeSources: string[];
}

export interface ReelFlag {
  id: string;
  reelId: string;
  reporterUid: string;
  reason: string;
  status: 'open' | 'resolved';
  createdAt?: unknown;
}

export interface ReelComment {
  id: string;
  reelId?: string;
  uid: string;
  authorName: string;
  authorPhotoURL?: string;
  text: string;
  createdAtMs: number;
}

export type FeedbackCategory =
  | 'Feature / Update Idea'
  | 'General Suggestion'
  | 'Bug Report'
  | 'Message for the Owner';

export type FeedbackStatus = 'new' | 'reviewed';

export interface FeedbackEntry {
  id: string;
  category: FeedbackCategory;
  message: string;
  email: string;
  name: string;
  uid: string | null;
  isSignedIn: boolean;
  pagePath: string;
  status: FeedbackStatus;
  createdAtMs: number;
}

export type KnowledgeBiteType =
  | 'mind-blown-fact'
  | 'wild-question'
  | 'hidden-detail'
  | 'counter-intuitive';

export type KnowledgeBiteAccentTheme =
  | 'electric-violet'
  | 'solar-amber'
  | 'cyber-cyan'
  | 'emerald-pulse'
  | 'crimson-spark';

export interface KnowledgeBite {
  reelId: string;
  reelSlug: string;
  biteSlug?: string;
  biteType: KnowledgeBiteType;
  badgeLabel: string;
  headline: string;
  body: string;
  statHighlight: string;
  curiosityPrompt: string;
  field: string;
  domain: string;
  paperTitle: string;
  year: number | null;
  accentTheme: KnowledgeBiteAccentTheme;
  createdAtMs: number;
  seoTitle?: string;
  seoDescription?: string;
  keywords?: string[];
  updatedAt?: string;
}
