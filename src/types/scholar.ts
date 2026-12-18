export type ExplanationDepth = 'eli5' | 'practitioner' | 'scholarly';

export type PlaybackSpeed = 1 | 1.25 | 1.5;

export type AppRoute =
  | { view: 'feed' }
  | { view: 'explore' }
  | { view: 'library' }
  | { view: 'admin' }
  | { view: 'reel'; paperId: string };

export type ResearchField =
  | 'AI & ML'
  | 'Biotech'
  | 'Clean Energy & Batteries'
  | 'Climate Science'
  | 'Physics'
  | 'Medicine'
  | 'Economics'
  | 'Materials Science';

export const RESEARCH_FIELDS: ResearchField[] = [
  'AI & ML',
  'Biotech',
  'Clean Energy & Batteries',
  'Climate Science',
  'Physics',
  'Medicine',
  'Economics',
  'Materials Science',
];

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

export interface Reel {
  id: string; // doiSlug
  paperId: string;
  title: string;
  hookLine: string;
  totalDurationSec: number;
  chapters: ReelChapter[];
  scenes: ReelScene[];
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
  publishedAt: string;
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
  isAdmin: boolean;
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

