import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_FEED_ITEMS } from '../data/demoReels.ts';
import { toDoiSlug } from './reelLogic.ts';
import { isValidPublicAudioUrl, normalizeSceneTimings } from './reelAudio.ts';
import { buildBiteSlug, normalizeKnowledgeBiteDoc, resolveBiteBySlug } from './knowledgeBites.ts';
import { getReelSeoSlug, resolveReelRouteMatch, toFieldSlug } from './seo.ts';
import type {
  FeedItem,
  KnowledgeBite,
  Paper,
  Reel,
  ReelSeoData,
  ReelSeoFactTable,
  ReelSeoFaq,
  ReelSeoSection,
} from '../types/scholar.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
}

function loadConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(__dirname, '../../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const cfgPath of candidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  return {};
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string | number }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreRestDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export interface SitemapReelEntry {
  slug: string;
  lastmod: string;
}

function getRestConnectionConfig(): {
  projectId: string;
  databaseId: string;
  apiKey: string;
} {
  const cfg = loadConfig();
  return {
    projectId:
      process.env.FIREBASE_PROJECT_ID ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      cfg.projectId ||
      '',
    databaseId:
      process.env.FIREBASE_DATABASE_ID ||
      process.env.FIRESTORE_DATABASE_ID ||
      process.env.VITE_FIREBASE_DATABASE_ID ||
      cfg.firestoreDatabaseId ||
      '(default)',
    apiKey:
      process.env.FIREBASE_WEB_API_KEY ||
      process.env.VITE_FIREBASE_API_KEY ||
      cfg.apiKey ||
      '',
  };
}

function decodeValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((entry) => decodeValue(entry));
  }
  if ('mapValue' in val) {
    return decodeFields(val.mapValue.fields);
  }
  return undefined;
}

function decodeFields(fields: Record<string, FirestoreValue> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v);
  }
  return out;
}

function docIdFromName(name: string): string {
  const idx = name.lastIndexOf('/');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function buildRunQueryUrl(projectId: string, databaseId: string, apiKey?: string): string {
  const params = new URLSearchParams();
  if (apiKey) params.set('key', apiKey);
  const querySuffix = params.toString() ? `?${params.toString()}` : '';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:runQuery${querySuffix}`;
}

function buildDocumentUrl(
  projectId: string,
  databaseId: string,
  collectionName: string,
  docId: string,
  apiKey?: string
): string {
  const params = new URLSearchParams();
  if (apiKey) params.set('key', apiKey);
  const querySuffix = params.toString() ? `?${params.toString()}` : '';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}${querySuffix}`;
}

export const SERVER_ROLLING_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const MAX_SERVER_QUERIES_PER_HOUR = 250;
export const MAX_SERVER_DOCS_PER_HOUR = 2500;
export const QUOTA_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes on 429 / RESOURCE_EXHAUSTED

export type ServerBreakerReason = 'quota_cooldown' | 'hourly_query_cap' | 'hourly_doc_cap';

export class ServerCircuitBreakerError extends Error {
  public readonly reason: ServerBreakerReason;
  public readonly hourQueries: number;
  public readonly hourDocs: number;
  public readonly cooldownUntil: number;

  constructor(params: {
    reason: ServerBreakerReason;
    label: string;
    hourQueries: number;
    hourDocs: number;
    cooldownUntil: number;
  }) {
    super(
      `[SSR CIRCUIT BREAKER TRIPPED] reason=${params.reason} label=${params.label} ` +
        `hourQueries=${params.hourQueries} hourDocs=${params.hourDocs}`
    );
    this.name = 'ServerCircuitBreakerError';
    this.reason = params.reason;
    this.hourQueries = params.hourQueries;
    this.hourDocs = params.hourDocs;
    this.cooldownUntil = params.cooldownUntil;
  }
}

export interface ServerFirestoreTelemetry {
  hourQueries: number;
  hourDocs: number;
  quotaCooldownUntil: number;
  breakerActive: boolean;
}

interface ServerRestReadEntry {
  ts: number;
  docs: number;
}

let serverReadLog: ServerRestReadEntry[] = [];
let serverQuotaCooldownUntil = 0;

function pruneServerReadLog(nowMs: number): { hourQueries: number; hourDocs: number } {
  const cutoff = nowMs - SERVER_ROLLING_WINDOW_MS;
  if (serverReadLog.length > 0) {
    serverReadLog = serverReadLog.filter((entry) => entry.ts >= cutoff);
  }
  let hourDocs = 0;
  for (const entry of serverReadLog) {
    hourDocs += entry.docs;
  }
  return { hourQueries: serverReadLog.length, hourDocs };
}

export function getServerFirestoreTelemetry(nowMs = Date.now()): ServerFirestoreTelemetry {
  const { hourQueries, hourDocs } = pruneServerReadLog(nowMs);
  return {
    hourQueries,
    hourDocs,
    quotaCooldownUntil: serverQuotaCooldownUntil,
    breakerActive:
      nowMs < serverQuotaCooldownUntil ||
      hourQueries >= MAX_SERVER_QUERIES_PER_HOUR ||
      hourDocs >= MAX_SERVER_DOCS_PER_HOUR,
  };
}

export function resetServerCircuitBreakerForTests(): void {
  serverReadLog = [];
  serverQuotaCooldownUntil = 0;
}

export function isServerCircuitBreakerError(err: unknown): err is ServerCircuitBreakerError {
  return err instanceof ServerCircuitBreakerError;
}

export function isServerQuotaError(err: unknown): boolean {
  if (err instanceof ServerCircuitBreakerError && err.reason === 'quota_cooldown') return true;
  const msg =
    err && typeof err === 'object'
      ? String((err as { message?: unknown }).message ?? '')
      : String(err ?? '');
  return /\bHTTP 429\b|RESOURCE_EXHAUSTED|quota exceeded|free daily .* per project|free tier database/i.test(
    msg
  );
}

function getCacheTtlForError(err: unknown): number {
  return isServerQuotaError(err) || isServerCircuitBreakerError(err)
    ? QUOTA_COOLDOWN_MS
    : REST_ERROR_CACHE_TTL_MS;
}

/**
 * Central wrapper for 100% of Firestore REST HTTP calls.
 * Enforces a rolling 1-hour query/doc budget, a 15-minute cooldown on 429/RESOURCE_EXHAUSTED,
 * and logs `[SSR FS Read]` telemetry on every network execution.
 */
async function executeFirestoreRestFetch<T>(
  label: string,
  url: string,
  init: RequestInit,
  parseResponse: (res: Response) => Promise<{ result: T; docCount: number }>
): Promise<T> {
  const nowMs = Date.now();
  const { hourQueries, hourDocs } = pruneServerReadLog(nowMs);

  if (nowMs < serverQuotaCooldownUntil) {
    const err = new ServerCircuitBreakerError({
      reason: 'quota_cooldown',
      label,
      hourQueries,
      hourDocs,
      cooldownUntil: serverQuotaCooldownUntil,
    });
    console.warn(
      `[SSR CIRCUIT BREAKER TRIPPED] quota_cooldown active until ${new Date(serverQuotaCooldownUntil).toISOString()} | skipped=${label} | hourQueries=${hourQueries} | hourDocs=${hourDocs}`
    );
    throw err;
  }

  if (hourQueries >= MAX_SERVER_QUERIES_PER_HOUR) {
    const err = new ServerCircuitBreakerError({
      reason: 'hourly_query_cap',
      label,
      hourQueries,
      hourDocs,
      cooldownUntil: 0,
    });
    console.error(
      `[SSR CIRCUIT BREAKER TRIPPED] hourly_query_cap (${hourQueries}/${MAX_SERVER_QUERIES_PER_HOUR}) | skipped=${label} | hourDocs=${hourDocs}`
    );
    throw err;
  }

  if (hourDocs >= MAX_SERVER_DOCS_PER_HOUR) {
    const err = new ServerCircuitBreakerError({
      reason: 'hourly_doc_cap',
      label,
      hourQueries,
      hourDocs,
      cooldownUntil: 0,
    });
    console.error(
      `[SSR CIRCUIT BREAKER TRIPPED] hourly_doc_cap (${hourDocs}/${MAX_SERVER_DOCS_PER_HOUR}) | skipped=${label} | hourQueries=${hourQueries}`
    );
    throw err;
  }

  const res = await fetch(url, init);
  if (!res.ok && res.status !== 404) {
    let bodySnippet = '';
    try {
      bodySnippet = (await res.text()).slice(0, 600);
    } catch {
      bodySnippet = '';
    }
    const errMsg = `Firestore REST ${label} HTTP ${res.status}${bodySnippet ? `: ${bodySnippet}` : ''}`;
    const updatedStats = pruneServerReadLog(Date.now());
    if (res.status === 429 || /RESOURCE_EXHAUSTED|quota exceeded/i.test(bodySnippet)) {
      serverQuotaCooldownUntil = Date.now() + QUOTA_COOLDOWN_MS;
      console.error(
        `[SSR CIRCUIT BREAKER TRIPPED] ${res.status} quota cooldown set for 15m until ${new Date(serverQuotaCooldownUntil).toISOString()} | label=${label}`
      );
      serverReadLog.push({ ts: Date.now(), docs: 0 });
      console.log(
        `[SSR FS Read] ${label} (HTTP ${res.status}) | docs: 0 | hourQueries: ${updatedStats.hourQueries + 1} | hourDocs: ${updatedStats.hourDocs}`
      );
      throw new Error(errMsg);
    }
    serverReadLog.push({ ts: Date.now(), docs: 0 });
    console.log(
      `[SSR FS Read] ${label} (HTTP ${res.status}) | docs: 0 | hourQueries: ${updatedStats.hourQueries + 1} | hourDocs: ${updatedStats.hourDocs}`
    );
    throw new Error(errMsg);
  }

  const { result, docCount } = await parseResponse(res);
  const safeDocs = Math.max(0, Math.round(docCount));
  serverReadLog.push({ ts: Date.now(), docs: safeDocs });
  const after = pruneServerReadLog(Date.now());
  console.log(
    `[SSR FS Read] ${label} | docs: ${safeDocs} | hourQueries: ${after.hourQueries} | hourDocs: ${after.hourDocs}`
  );
  return result;
}

async function runStructuredQuery(
  projectId: string,
  databaseId: string,
  apiKey: string,
  structuredQuery: Record<string, unknown>,
  label = 'runQuery'
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const url = buildRunQueryUrl(projectId, databaseId, apiKey);
  return executeFirestoreRestFetch(
    label,
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
      signal: AbortSignal.timeout(8000),
    },
    async (res) => {
      const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
      const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const row of rows) {
        const d = row.document;
        if (!d || !d.name) continue;
        docs.push({
          id: docIdFromName(d.name),
          data: {
            ...decodeFields(d.fields),
            ...(d.updateTime ? { _updateTime: d.updateTime } : {}),
          },
        });
      }
      return { result: docs, docCount: docs.length };
    }
  );
}

async function getDocumentPublicRest(
  projectId: string,
  databaseId: string,
  collectionName: string,
  docId: string,
  apiKey: string
): Promise<{ id: string; data: Record<string, unknown> } | null> {
  if (!docId) return null;
  const label = `GET ${collectionName}/${docId}`;
  const url = buildDocumentUrl(projectId, databaseId, collectionName, docId, apiKey);
  return executeFirestoreRestFetch(
    label,
    url,
    {
      method: 'GET',
      signal: AbortSignal.timeout(6000),
    },
    async (res) => {
      if (res.status === 404) {
        return { result: null, docCount: 0 };
      }
      const d = (await res.json()) as FirestoreRestDoc;
      if (!d || !d.name) {
        return { result: null, docCount: 0 };
      }
      return {
        result: {
          id: docIdFromName(d.name),
          data: {
            ...decodeFields(d.fields),
            ...(d.updateTime ? { _updateTime: d.updateTime } : {}),
          },
        },
        docCount: 1,
      };
    }
  );
}

function buildFallbackPaper(reel: Reel): Paper {
  const factAuthors = reel.seo?.factTable?.authors
    ? reel.seo.factTable.authors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const authors =
    Array.isArray(reel.authors) && reel.authors.length > 0
      ? reel.authors
      : factAuthors.length > 0
        ? factAuthors
        : ['ScholarReel Contributors'];
  const parsedYear =
    typeof reel.year === 'number' && Number.isFinite(reel.year)
      ? reel.year
      : Number(reel.seo?.factTable?.year) ||
        Number((reel.publishedAt || '').slice(0, 4)) ||
        new Date().getUTCFullYear();
  return {
    id: reel.paperId || reel.id,
    doi: reel.paperId || reel.id,
    title: reel.title,
    authors,
    year: parsedYear,
    publishedAt: reel.publishedAt || new Date().toISOString().slice(0, 10),
    venue: reel.venue || reel.seo?.factTable?.venue || 'Open-Access Repository',
    isPreprint: Boolean(reel.isPreprint),
    openAccessLicense: reel.openAccessLicense || 'CC-BY-4.0',
    domain: reel.domain || reel.field || 'Physical Sciences',
    field: reel.seo?.factTable?.field || reel.field || reel.domain || 'Computer Science',
    topics: Array.isArray(reel.topics) ? reel.topics : [],
    citations: typeof reel.citations === 'number' && Number.isFinite(reel.citations) ? reel.citations : 0,
    trendScore:
      typeof reel.trendScore === 'number' && Number.isFinite(reel.trendScore)
        ? reel.trendScore
        : reel.factCheckScore || 0,
    sourceUrl: reel.sourceUrl || '',
    pdfUrl: reel.pdfUrl || '',
    status: reel.status ?? 'published',
  };
}

function normalizePaperFromRest(id: string, data: Record<string, unknown>): Paper {
  const raw = data as Partial<Paper>;
  return {
    id,
    doi: typeof raw.doi === 'string' ? raw.doi : id,
    title: typeof raw.title === 'string' ? raw.title : 'Research Paper',
    authors: Array.isArray(raw.authors) ? (raw.authors as string[]) : [],
    year: typeof raw.year === 'number' ? raw.year : new Date().getUTCFullYear(),
    publishedAt:
      typeof raw.publishedAt === 'string'
        ? raw.publishedAt
        : new Date().toISOString().slice(0, 10),
    venue: typeof raw.venue === 'string' ? raw.venue : 'Open-Access Repository',
    isPreprint: Boolean(raw.isPreprint),
    openAccessLicense:
      typeof raw.openAccessLicense === 'string' ? raw.openAccessLicense : 'CC-BY-4.0',
    domain: typeof raw.domain === 'string' ? raw.domain : 'Physical Sciences',
    field: typeof raw.field === 'string' ? raw.field : 'Computer Science',
    topics: Array.isArray(raw.topics) ? (raw.topics as string[]) : [],
    citations: typeof raw.citations === 'number' ? raw.citations : 0,
    trendScore: typeof raw.trendScore === 'number' ? raw.trendScore : 80,
    sourceUrl: typeof raw.sourceUrl === 'string' ? raw.sourceUrl : '',
    pdfUrl: typeof raw.pdfUrl === 'string' ? raw.pdfUrl : '',
    status: raw.status === 'draft' ? 'draft' : 'published',
  };
}

function normalizeSeoData(raw: unknown): ReelSeoData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const factRaw =
    obj.factTable && typeof obj.factTable === 'object'
      ? (obj.factTable as Record<string, unknown>)
      : undefined;
  const factTable: ReelSeoFactTable | undefined = factRaw
    ? {
        ...(typeof factRaw.authors === 'string' ? { authors: factRaw.authors } : {}),
        ...(typeof factRaw.institution === 'string' ? { institution: factRaw.institution } : {}),
        ...(typeof factRaw.year === 'string' || typeof factRaw.year === 'number'
          ? { year: factRaw.year }
          : {}),
        ...(typeof factRaw.venue === 'string' ? { venue: factRaw.venue } : {}),
        ...(typeof factRaw.field === 'string' ? { field: factRaw.field } : {}),
        ...(typeof factRaw.methodology === 'string' ? { methodology: factRaw.methodology } : {}),
        ...(typeof factRaw.keyResult === 'string' ? { keyResult: factRaw.keyResult } : {}),
      }
    : undefined;

  const seoSections: ReelSeoSection[] | undefined = Array.isArray(obj.seoSections)
    ? obj.seoSections
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          heading: String(s.heading ?? '').trim(),
          body: String(s.body ?? '').trim(),
        }))
        .filter((s) => Boolean(s.heading && s.body))
    : undefined;

  const faqs: ReelSeoFaq[] | undefined = Array.isArray(obj.faqs)
    ? obj.faqs
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .map((f) => ({
          question: String(f.question ?? '').trim(),
          answer: String(f.answer ?? '').trim(),
        }))
        .filter((f) => Boolean(f.question && f.answer))
    : undefined;

  return {
    ...(typeof obj.metaTitle === 'string' ? { metaTitle: obj.metaTitle } : {}),
    ...(typeof obj.metaDescription === 'string' ? { metaDescription: obj.metaDescription } : {}),
    ...(typeof obj.keyTakeaway === 'string' ? { keyTakeaway: obj.keyTakeaway } : {}),
    ...(factTable ? { factTable } : {}),
    ...(seoSections && seoSections.length > 0 ? { seoSections } : {}),
    ...(faqs && faqs.length > 0 ? { faqs } : {}),
  };
}

function normalizeReelFromRest(id: string, data: Record<string, unknown>): Reel | null {
  const raw = data as Partial<Reel> & { _updateTime?: string };
  if (raw.status !== 'published') return null;

  const publishedAtIso =
    typeof raw.publishedAtIso === 'string' && raw.publishedAtIso.trim()
      ? raw.publishedAtIso.trim()
      : typeof raw.publishedAt === 'string' && raw.publishedAt.trim()
        ? raw.publishedAt.trim()
        : raw._updateTime || new Date().toISOString();
  const updatedAtIso =
    typeof raw.updatedAtIso === 'string' && raw.updatedAtIso.trim()
      ? raw.updatedAtIso.trim()
      : raw._updateTime || publishedAtIso;

  const seo = normalizeSeoData(raw.seo);
  return {
    id,
    paperId: typeof raw.paperId === 'string' ? raw.paperId : id,
    ...(typeof raw.slug === 'string' && raw.slug.trim() ? { slug: raw.slug.trim() } : {}),
    ...(typeof raw.fieldSlug === 'string' && raw.fieldSlug.trim()
      ? { fieldSlug: raw.fieldSlug.trim() }
      : {}),
    title: typeof raw.title === 'string' ? raw.title : 'Research Reel',
    hookLine: typeof raw.hookLine === 'string' ? raw.hookLine : '',
    totalDurationSec: typeof raw.totalDurationSec === 'number' ? raw.totalDurationSec : 180,
    chapters: Array.isArray(raw.chapters) ? raw.chapters : [],
    scenes: Array.isArray(raw.scenes) ? raw.scenes : [],
    summaries:
      raw.summaries && typeof raw.summaries === 'object'
        ? {
            eli5: String((raw.summaries as Record<string, unknown>).eli5 ?? ''),
            practitioner: String((raw.summaries as Record<string, unknown>).practitioner ?? ''),
            scholarly: String((raw.summaries as Record<string, unknown>).scholarly ?? ''),
          }
        : { eli5: '', practitioner: '', scholarly: '' },
    glossary: Array.isArray(raw.glossary) ? raw.glossary : [],
    bibtex: typeof raw.bibtex === 'string' ? raw.bibtex : '',
    factCheckScore: typeof raw.factCheckScore === 'number' ? raw.factCheckScore : 90,
    flaggedCount: typeof raw.flaggedCount === 'number' ? raw.flaggedCount : 0,
    viewCount: typeof raw.viewCount === 'number' ? raw.viewCount : 0,
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : publishedAtIso,
    publishedAtIso,
    updatedAtIso,
    ...(typeof raw.sourceUrl === 'string' && raw.sourceUrl.trim()
      ? { sourceUrl: raw.sourceUrl.trim() }
      : {}),
    status: 'published',
    domain: typeof raw.domain === 'string' ? raw.domain : undefined,
    field: typeof raw.field === 'string' ? raw.field : undefined,
    topics: Array.isArray(raw.topics) ? (raw.topics as string[]) : undefined,
    ...(Array.isArray(raw.authors) ? { authors: raw.authors as string[] } : {}),
    ...(Array.isArray(raw.institutions) ? { institutions: raw.institutions as string[] } : {}),
    ...(typeof raw.year === 'number' && Number.isFinite(raw.year) ? { year: raw.year } : {}),
    ...(typeof raw.venue === 'string' && raw.venue.trim() ? { venue: raw.venue.trim() } : {}),
    ...(typeof raw.isPreprint === 'boolean' ? { isPreprint: raw.isPreprint } : {}),
    ...(typeof raw.openAccessLicense === 'string' && raw.openAccessLicense.trim()
      ? { openAccessLicense: raw.openAccessLicense.trim() }
      : {}),
    ...(typeof raw.pdfUrl === 'string' && raw.pdfUrl.trim() ? { pdfUrl: raw.pdfUrl.trim() } : {}),
    ...(typeof raw.citations === 'number' && Number.isFinite(raw.citations)
      ? { citations: raw.citations }
      : {}),
    ...(typeof raw.trendScore === 'number' && Number.isFinite(raw.trendScore)
      ? { trendScore: raw.trendScore }
      : {}),
    ...(isValidPublicAudioUrl(raw.audioUrl) ? { audioUrl: raw.audioUrl.trim() } : {}),
    ...(typeof raw.audioDurationSec === 'number' &&
    Number.isFinite(raw.audioDurationSec) &&
    raw.audioDurationSec > 0
      ? { audioDurationSec: raw.audioDurationSec }
      : {}),
    ...(typeof raw.audioModel === 'string' && raw.audioModel.trim()
      ? { audioModel: raw.audioModel.trim() }
      : {}),
    ...(normalizeSceneTimings(raw.sceneTimings)
      ? { sceneTimings: normalizeSceneTimings(raw.sceneTimings) }
      : {}),
    ...(seo ? { seo } : {}),
  };
}

function sortFeedItemsByRecency(items: FeedItem[]): FeedItem[] {
  return [...items].sort((a, b) => {
    const aMs =
      Date.parse(
        a.reel.updatedAtIso || a.reel.publishedAtIso || a.reel.publishedAt || a.paper.publishedAt || ''
      ) || 0;
    const bMs =
      Date.parse(
        b.reel.updatedAtIso || b.reel.publishedAtIso || b.reel.publishedAt || b.paper.publishedAt || ''
      ) || 0;
    return bMs - aMs;
  });
}

function getDemoPublishedItems(): FeedItem[] {
  return DEMO_FEED_ITEMS.filter((demo) => demo.paper.status === 'published');
}

// Long-TTL server-side caches for healthy real Firestore data ONLY.
// Non-quota transient errors use 45s; 429 / RESOURCE_EXHAUSTED errors trigger a 15-minute cooldown.
export const REST_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const REST_SIX_HOUR_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const REST_ERROR_CACHE_TTL_MS = 45 * 1000; // 45 seconds
export const REST_PAGE_LIMIT = 25;
const REST_MISS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes on missing stats docs
const MAX_KEYED_CACHE_ENTRIES = 300;

export interface GlobalStatsRest {
  totalPublished: number;
  fieldCounts: Record<string, number>;
  domainCounts: Record<string, number>;
  fieldSlugCounts: Record<string, number>;
  updatedAtIso?: string;
}

interface CatalogDocEntry {
  id: string;
  slug: string;
  fieldSlug: string;
  field: string;
  domain: string;
  title: string;
  hookLine: string;
  year: number | null;
  updatedAtIso: string;
}

interface CacheSlot<T> {
  value: T;
  expiresAt: number;
}

let cachedCatalogDoc: CacheSlot<{ items: CatalogDocEntry[]; updatedAtIso: string } | null> | null =
  null;
let inFlightCatalogDoc: Promise<{ items: CatalogDocEntry[]; updatedAtIso: string } | null> | null =
  null;

let cachedCatalog: CacheSlot<FeedItem[]> | null = null;
let inFlightCatalog: Promise<FeedItem[]> | null = null;

let cachedGlobalStats: CacheSlot<GlobalStatsRest | null> | null = null;
let inFlightGlobalStats: Promise<GlobalStatsRest | null> | null = null;

let cachedSitemap: CacheSlot<SitemapReelEntry[]> | null = null;
let inFlightSitemap: Promise<SitemapReelEntry[]> | null = null;

let cachedLatestReels: CacheSlot<FeedItem[]> | null = null;
let inFlightLatestReels: Promise<FeedItem[]> | null = null;

const cachedReelBySlug = new Map<
  string,
  CacheSlot<{ item: FeedItem; redirectToSlug?: string } | null>
>();
const inFlightReelBySlug = new Map<
  string,
  Promise<{ item: FeedItem; redirectToSlug?: string } | null>
>();

const cachedFieldReels = new Map<string, CacheSlot<FeedItem[]>>();
const inFlightFieldReels = new Map<string, Promise<FeedItem[]>>();

function setBoundedMap<T>(map: Map<string, CacheSlot<T>>, key: string, value: T, ttlMs: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
  while (map.size > MAX_KEYED_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function catalogEntryToFeedItem(entry: CatalogDocEntry): FeedItem {
  const reel: Reel = {
    id: entry.id,
    paperId: entry.id,
    ...(entry.slug ? { slug: entry.slug } : {}),
    ...(entry.fieldSlug ? { fieldSlug: entry.fieldSlug } : {}),
    title: entry.title || 'Research Reel',
    hookLine: entry.hookLine || '',
    totalDurationSec: 180,
    chapters: [],
    scenes: [],
    summaries: { eli5: '', practitioner: '', scholarly: '' },
    glossary: [],
    bibtex: '',
    factCheckScore: 90,
    flaggedCount: 0,
    viewCount: 0,
    publishedAt: entry.updatedAtIso,
    publishedAtIso: entry.updatedAtIso,
    updatedAtIso: entry.updatedAtIso,
    status: 'published',
    ...(entry.domain ? { domain: entry.domain } : {}),
    ...(entry.field ? { field: entry.field } : {}),
    ...(typeof entry.year === 'number' && Number.isFinite(entry.year) ? { year: entry.year } : {}),
  };
  return { paper: buildFallbackPaper(reel), reel };
}

/**
 * Shared single-document read for `stats/catalog` (1 read unit).
 * Cached for 6 hours when healthy, 30 minutes when absent, 15 minutes on quota/breaker error.
 */
async function fetchCatalogDocViaRest(): Promise<{
  items: CatalogDocEntry[];
  updatedAtIso: string;
} | null> {
  if (cachedCatalogDoc && Date.now() < cachedCatalogDoc.expiresAt) {
    return cachedCatalogDoc.value;
  }
  if (inFlightCatalogDoc) {
    return inFlightCatalogDoc;
  }

  inFlightCatalogDoc = (async () => {
    const { projectId, databaseId, apiKey } = getRestConnectionConfig();
    if (!projectId) {
      return null;
    }

    try {
      const catalogDoc = await getDocumentPublicRest(
        projectId,
        databaseId,
        'stats',
        'catalog',
        apiKey
      );
      if (!catalogDoc) {
        console.warn(
          '[SSR Catalog] stats/catalog document not found yet; caching miss for 30m (no reels scan).'
        );
        cachedCatalogDoc = { value: null, expiresAt: Date.now() + REST_MISS_CACHE_TTL_MS };
        return null;
      }

      const fallbackLastmod =
        typeof catalogDoc.data.updatedAtIso === 'string' && catalogDoc.data.updatedAtIso.trim()
          ? catalogDoc.data.updatedAtIso.trim()
          : new Date().toISOString();
      const rawItems = Array.isArray(catalogDoc.data.items)
        ? (catalogDoc.data.items as Array<Record<string, unknown>>)
        : [];
      const items: CatalogDocEntry[] = [];
      for (const raw of rawItems) {
        const id = typeof raw.id === 'string' ? raw.id.trim() : '';
        const rawSlug = typeof raw.slug === 'string' ? raw.slug.trim() : '';
        const slug = rawSlug || id;
        if (!slug) continue;
        const field = typeof raw.field === 'string' ? raw.field.trim() : '';
        const fieldSlug =
          typeof raw.fieldSlug === 'string' && raw.fieldSlug.trim()
            ? raw.fieldSlug.trim()
            : field
              ? toFieldSlug(field)
              : '';
        items.push({
          id: id || slug,
          slug,
          fieldSlug,
          field,
          domain: typeof raw.domain === 'string' ? raw.domain.trim() : '',
          title: typeof raw.title === 'string' ? raw.title.trim() : 'Research Reel',
          hookLine: typeof raw.hookLine === 'string' ? raw.hookLine.trim() : '',
          year: typeof raw.year === 'number' && Number.isFinite(raw.year) ? raw.year : null,
          updatedAtIso:
            typeof raw.updatedAtIso === 'string' && raw.updatedAtIso.trim()
              ? raw.updatedAtIso.trim()
              : fallbackLastmod,
        });
      }

      const payload = { items, updatedAtIso: fallbackLastmod };
      cachedCatalogDoc = {
        value: payload,
        expiresAt:
          Date.now() + (items.length > 0 ? REST_SIX_HOUR_CACHE_TTL_MS : REST_MISS_CACHE_TTL_MS),
      };
      return payload;
    } catch (err) {
      if (!isServerCircuitBreakerError(err)) {
        console.error(
          `[SSR Firestore REST Error] fetchCatalogDocViaRest (project=${projectId}, db=${databaseId}):`,
          err instanceof Error ? err.message : err
        );
      }
      if (cachedCatalogDoc?.value) return cachedCatalogDoc.value;
      cachedCatalogDoc = { value: null, expiresAt: Date.now() + getCacheTtlForError(err) };
      return null;
    } finally {
      inFlightCatalogDoc = null;
    }
  })();

  return inFlightCatalogDoc;
}

/**
 * Fetches aggregate published counts strictly from the single `stats/global` document (1 read).
 * Cached for 6 hours when healthy, 30 minutes when absent. Never runs COUNT(*) aggregations.
 */
export async function fetchGlobalStatsViaRest(): Promise<GlobalStatsRest | null> {
  if (cachedGlobalStats && Date.now() < cachedGlobalStats.expiresAt) {
    return cachedGlobalStats.value;
  }
  if (inFlightGlobalStats) {
    return inFlightGlobalStats;
  }

  inFlightGlobalStats = (async () => {
    const { projectId, databaseId, apiKey } = getRestConnectionConfig();
    if (!projectId) {
      return null;
    }

    try {
      const doc = await getDocumentPublicRest(projectId, databaseId, 'stats', 'global', apiKey);
      if (!doc) {
        cachedGlobalStats = { value: null, expiresAt: Date.now() + REST_MISS_CACHE_TTL_MS };
        return null;
      }
      const data = doc.data;
      const totalNum = Number(data.totalPublished ?? data.total ?? data.publishedCount);
      if (!Number.isFinite(totalNum) || totalNum < 0) {
        cachedGlobalStats = { value: null, expiresAt: Date.now() + REST_MISS_CACHE_TTL_MS };
        return null;
      }
      const rawFields = (data.fieldCounts ?? data.byField ?? data.fields ?? {}) as Record<
        string,
        unknown
      >;
      const rawDomains = (data.domainCounts ?? data.byDomain ?? data.domains ?? {}) as Record<
        string,
        unknown
      >;
      const rawFieldSlugs = (data.fieldSlugCounts ?? {}) as Record<string, unknown>;
      const fieldCounts: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawFields)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) fieldCounts[k] = Math.round(n);
      }
      const domainCounts: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawDomains)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) domainCounts[k] = Math.round(n);
      }
      const fieldSlugCounts: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawFieldSlugs)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) fieldSlugCounts[k] = Math.round(n);
      }
      const stats: GlobalStatsRest = {
        totalPublished: Math.round(totalNum),
        fieldCounts,
        domainCounts,
        fieldSlugCounts,
        ...(typeof data.updatedAtIso === 'string' ? { updatedAtIso: data.updatedAtIso } : {}),
      };
      cachedGlobalStats = { value: stats, expiresAt: Date.now() + REST_SIX_HOUR_CACHE_TTL_MS };
      return stats;
    } catch (err) {
      if (!isServerCircuitBreakerError(err)) {
        console.error(
          `[SSR Firestore REST Error] fetchGlobalStatsViaRest (project=${projectId}, db=${databaseId}):`,
          err instanceof Error ? err.message : err
        );
      }
      if (cachedGlobalStats?.value) return cachedGlobalStats.value;
      cachedGlobalStats = { value: null, expiresAt: Date.now() + getCacheTtlForError(err) };
      return null;
    } finally {
      inFlightGlobalStats = null;
    }
  })();

  return inFlightGlobalStats;
}

/**
 * Compatibility helper powered strictly by the single `stats/catalog` document (1 read unit,
 * cached 6 hours). Never scans the `reels` or `papers` collections.
 */
export async function fetchPublicCatalogViaRest(): Promise<FeedItem[]> {
  if (cachedCatalog && Date.now() < cachedCatalog.expiresAt) {
    return cachedCatalog.value;
  }
  if (inFlightCatalog) {
    return inFlightCatalog;
  }

  inFlightCatalog = (async () => {
    const { projectId } = getRestConnectionConfig();
    if (!projectId) {
      console.warn('[SSR Firestore REST] Missing projectId; returning demo items for local dev.');
      return sortFeedItemsByRecency(getDemoPublishedItems());
    }
    const catalog = await fetchCatalogDocViaRest();
    if (!catalog) {
      cachedCatalog = { value: [], expiresAt: Date.now() + REST_MISS_CACHE_TTL_MS };
      return [];
    }
    const items = sortFeedItemsByRecency(catalog.items.map(catalogEntryToFeedItem)).slice(
      0,
      REST_PAGE_LIMIT
    );
    cachedCatalog = {
      value: items,
      expiresAt:
        Date.now() + (items.length > 0 ? REST_SIX_HOUR_CACHE_TTL_MS : REST_MISS_CACHE_TTL_MS),
    };
    return items;
  })().finally(() => {
    inFlightCatalog = null;
  });

  return inFlightCatalog;
}

/**
 * Single-document sitemap query: reads ONLY `stats/catalog` (1 read unit, shared 6-hour cache).
 */
export async function fetchSitemapEntriesViaRest(): Promise<SitemapReelEntry[]> {
  if (cachedSitemap && Date.now() < cachedSitemap.expiresAt) {
    return cachedSitemap.value;
  }
  if (inFlightSitemap) {
    return inFlightSitemap;
  }

  inFlightSitemap = (async () => {
    const { projectId } = getRestConnectionConfig();
    if (!projectId) {
      return getDemoPublishedItems().map((demo) => ({
        slug: getReelSeoSlug(demo.paper, demo.reel),
        lastmod:
          demo.reel.updatedAtIso ||
          demo.reel.publishedAtIso ||
          demo.reel.publishedAt ||
          demo.paper.publishedAt ||
          new Date().toISOString().slice(0, 10),
      }));
    }

    const catalog = await fetchCatalogDocViaRest();
    if (!catalog) {
      cachedSitemap = { value: [], expiresAt: Date.now() + REST_MISS_CACHE_TTL_MS };
      return [];
    }

    const bySlug = new Map<string, string>();
    for (const item of catalog.items) {
      if (!item.slug) continue;
      bySlug.set(item.slug, item.updatedAtIso || catalog.updatedAtIso);
    }

    const entries = Array.from(bySlug.entries()).map(([slug, lastmod]) => ({ slug, lastmod }));
    cachedSitemap = {
      value: entries,
      expiresAt:
        Date.now() + (entries.length > 0 ? REST_SIX_HOUR_CACHE_TTL_MS : REST_MISS_CACHE_TTL_MS),
    };
    return entries;
  })().finally(() => {
    inFlightSitemap = null;
  });

  return inFlightSitemap;
}

/**
 * Lightweight preload query for `/explore`, `/feed`, and `/api/public-reels`:
 * reads strictly from the single `stats/catalog` document (1 read unit, 6-hour cache) and
 * returns at most 25 newest summaries — zero `reels` collection scan.
 */
export async function fetchLatestPublishedReelsViaRest(
  maxItems = REST_PAGE_LIMIT
): Promise<FeedItem[]> {
  const effectiveLimit = Math.min(REST_PAGE_LIMIT, Math.max(1, maxItems));
  if (cachedLatestReels && Date.now() < cachedLatestReels.expiresAt) {
    return cachedLatestReels.value.slice(0, effectiveLimit);
  }
  if (inFlightLatestReels) {
    const all = await inFlightLatestReels;
    return all.slice(0, effectiveLimit);
  }

  inFlightLatestReels = (async () => {
    const { projectId } = getRestConnectionConfig();
    if (!projectId) {
      return sortFeedItemsByRecency(getDemoPublishedItems());
    }

    const catalog = await fetchCatalogDocViaRest();
    if (!catalog) {
      cachedLatestReels = { value: [], expiresAt: Date.now() + REST_MISS_CACHE_TTL_MS };
      return [];
    }

    const sorted = sortFeedItemsByRecency(catalog.items.map(catalogEntryToFeedItem)).slice(
      0,
      REST_PAGE_LIMIT
    );
    cachedLatestReels = {
      value: sorted,
      expiresAt:
        Date.now() + (sorted.length > 0 ? REST_SIX_HOUR_CACHE_TTL_MS : REST_MISS_CACHE_TTL_MS),
    };
    return sorted;
  })().finally(() => {
    inFlightLatestReels = null;
  });

  const all = await inFlightLatestReels;
  return all.slice(0, effectiveLimit);
}

/**
 * Targeted single-reel lookup for SSR `/reel/:slug` pages:
 * queries ONLY `where slug == X limit 1` (+ fallback doc GET), skips `papers` GET when
 * the reel already contains self-contained metadata, and caches hits for 6 hours.
 */
export async function fetchReelBySlugViaRest(
  slugOrId: string
): Promise<{ item: FeedItem; redirectToSlug?: string } | null> {
  let decoded = slugOrId;
  try {
    decoded = decodeURIComponent(slugOrId);
  } catch {
    decoded = slugOrId;
  }
  const rawTarget = decoded.trim();
  if (!rawTarget) return null;

  const cacheKey = rawTarget.toLowerCase();
  const cached = cachedReelBySlug.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  // Check warm demo items immediately (0 Firestore reads)
  const demoMatchRaw = resolveReelRouteMatch(getDemoPublishedItems(), rawTarget);
  if (demoMatchRaw) {
    const demoMatch = demoMatchRaw.redirectToSlug
      ? { item: demoMatchRaw.item, redirectToSlug: demoMatchRaw.redirectToSlug }
      : { item: demoMatchRaw.item };
    setBoundedMap(cachedReelBySlug, cacheKey, demoMatch, REST_SIX_HOUR_CACHE_TTL_MS);
    return demoMatch;
  }

  // Reuse warm catalog cache if available (0 Firestore reads)
  if (cachedCatalog && cachedCatalog.value.length > 0 && Date.now() < cachedCatalog.expiresAt) {
    const matchRaw = resolveReelRouteMatch(cachedCatalog.value, rawTarget);
    if (matchRaw) {
      const match = matchRaw.redirectToSlug
        ? { item: matchRaw.item, redirectToSlug: matchRaw.redirectToSlug }
        : { item: matchRaw.item };
      setBoundedMap(cachedReelBySlug, cacheKey, match, REST_SIX_HOUR_CACHE_TTL_MS);
      return match;
    }
  }

  const existingInFlight = inFlightReelBySlug.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    const { projectId, databaseId, apiKey } = getRestConnectionConfig();
    if (!projectId) {
      return null;
    }

    try {
      let reelDoc: { id: string; data: Record<string, unknown> } | null = null;
      let matchedBySlugField = false;

      // 1. Exact query on explicit `slug` field (limit 1)
      const slugHits = await runStructuredQuery(
        projectId,
        databaseId,
        apiKey,
        {
          from: [{ collectionId: 'reels' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'slug' },
              op: 'EQUAL',
              value: { stringValue: rawTarget },
            },
          },
          limit: 1,
        },
        `runQuery:reels:slug:${rawTarget.slice(0, 48)}`
      );
      if (slugHits.length > 0 && slugHits[0].data.status === 'published') {
        reelDoc = slugHits[0];
        matchedBySlugField = true;
      }

      // 2. Fallback: direct document GET by ID
      if (!reelDoc) {
        const direct = await getDocumentPublicRest(projectId, databaseId, 'reels', rawTarget, apiKey);
        if (direct && direct.data.status === 'published') {
          reelDoc = direct;
        }
      }

      // 3. Fallback: direct document GET by normalized doiSlug
      if (!reelDoc) {
        const doiSlug = toDoiSlug(rawTarget);
        if (doiSlug && doiSlug !== rawTarget) {
          const byDoi = await getDocumentPublicRest(projectId, databaseId, 'reels', doiSlug, apiKey);
          if (byDoi && byDoi.data.status === 'published') {
            reelDoc = byDoi;
          }
        }
      }

      if (!reelDoc) {
        setBoundedMap(cachedReelBySlug, cacheKey, null, REST_MISS_CACHE_TTL_MS);
        return null;
      }

      const reel = normalizeReelFromRest(reelDoc.id, reelDoc.data);
      if (!reel) {
        setBoundedMap(cachedReelBySlug, cacheKey, null, REST_MISS_CACHE_TTL_MS);
        return null;
      }

      // Self-contained check: avoid an extra `papers` GET when reel already carries author/factTable metadata
      const hasSelfContainedMeta =
        (Array.isArray(reel.authors) && reel.authors.length > 0) ||
        Boolean(reel.seo?.factTable?.authors);
      let paper: Paper;
      if (hasSelfContainedMeta) {
        paper = buildFallbackPaper(reel);
      } else {
        const paperId = reel.paperId || reel.id;
        const paperDoc = await getDocumentPublicRest(
          projectId,
          databaseId,
          'papers',
          paperId,
          apiKey
        ).catch(() => null);
        if (paperDoc && paperDoc.data.status === 'draft') {
          setBoundedMap(cachedReelBySlug, cacheKey, null, REST_MISS_CACHE_TTL_MS);
          return null;
        }
        paper = paperDoc
          ? normalizePaperFromRest(paperDoc.id, paperDoc.data)
          : buildFallbackPaper(reel);
      }
      const item: FeedItem = { paper, reel };

      const canonicalSlug = getReelSeoSlug(paper, reel);
      const redirectToSlug =
        !matchedBySlugField &&
        reel.slug &&
        reel.slug.trim() &&
        rawTarget.toLowerCase() !== canonicalSlug.toLowerCase()
          ? canonicalSlug
          : undefined;

      const result = redirectToSlug ? { item, redirectToSlug } : { item };
      setBoundedMap(cachedReelBySlug, cacheKey, result, REST_SIX_HOUR_CACHE_TTL_MS);
      setBoundedMap(
        cachedReelBySlug,
        canonicalSlug.toLowerCase(),
        { item },
        REST_SIX_HOUR_CACHE_TTL_MS
      );
      return result;
    } catch (err) {
      if (!isServerCircuitBreakerError(err)) {
        console.error(
          `[SSR Firestore REST Error] fetchReelBySlugViaRest (slug=${rawTarget}):`,
          err instanceof Error ? err.message : err
        );
      }
      if (cached) return cached.value;
      if (isServerQuotaError(err) || isServerCircuitBreakerError(err)) {
        setBoundedMap(cachedReelBySlug, cacheKey, null, QUOTA_COOLDOWN_MS);
      }
      return null;
    } finally {
      inFlightReelBySlug.delete(cacheKey);
    }
  })();

  inFlightReelBySlug.set(cacheKey, promise);
  return promise;
}

/**
 * Targeted field lookup (`where fieldSlug == slug limit <= 25`) for SSR `/field/:fieldSlug`
 * and related reels on `/reel/:slug` pages. Cached for 6 hours per field (LRU max 300).
 */
export async function fetchFieldReelsViaRest(
  fieldSlug: string,
  maxItems = REST_PAGE_LIMIT
): Promise<FeedItem[]> {
  const normalizedSlug = toFieldSlug(fieldSlug);
  if (!normalizedSlug) return [];

  const effectiveLimit = Math.min(REST_PAGE_LIMIT, Math.max(4, maxItems));
  const cached = cachedFieldReels.get(normalizedSlug);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value.slice(0, effectiveLimit);
  }

  const existingInFlight = inFlightFieldReels.get(normalizedSlug);
  if (existingInFlight) {
    const items = await existingInFlight;
    return items.slice(0, effectiveLimit);
  }

  const promise = (async () => {
    const { projectId, databaseId, apiKey } = getRestConnectionConfig();
    if (!projectId) {
      const demoFallback = getDemoPublishedItems().filter((demo) => {
        const demoFieldSlug = (
          demo.reel.fieldSlug || toFieldSlug(demo.reel.field || demo.paper.field || '')
        ).toLowerCase();
        return demoFieldSlug === normalizedSlug;
      });
      return sortFeedItemsByRecency(demoFallback);
    }

    const byId = new Map<string, FeedItem>();

    try {
      const reelDocs = await runStructuredQuery(
        projectId,
        databaseId,
        apiKey,
        {
          from: [{ collectionId: 'reels' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'fieldSlug' },
              op: 'EQUAL',
              value: { stringValue: normalizedSlug },
            },
          },
          limit: effectiveLimit,
        },
        `runQuery:reels:field:${normalizedSlug}:limit${effectiveLimit}`
      );

      for (const rd of reelDocs) {
        const reel = normalizeReelFromRest(rd.id, rd.data);
        if (!reel) continue;
        byId.set(rd.id, { paper: buildFallbackPaper(reel), reel });
      }

      const sorted = sortFeedItemsByRecency(Array.from(byId.values()));
      const ttlMs = sorted.length > 0 ? REST_SIX_HOUR_CACHE_TTL_MS : REST_ERROR_CACHE_TTL_MS;
      setBoundedMap(cachedFieldReels, normalizedSlug, sorted, ttlMs);
      return sorted;
    } catch (err) {
      if (!isServerCircuitBreakerError(err)) {
        console.error(
          `[SSR Firestore REST Error] fetchFieldReelsViaRest (field=${normalizedSlug}, project=${projectId}, db=${databaseId}):`,
          err instanceof Error ? err.message : err
        );
      }
      if (cached && cached.value.length > 0) return cached.value;
      setBoundedMap(cachedFieldReels, normalizedSlug, [], getCacheTtlForError(err));
      return [];
    } finally {
      inFlightFieldReels.delete(normalizedSlug);
    }
  })();

  inFlightFieldReels.set(normalizedSlug, promise);
  const items = await promise;
  return items.slice(0, effectiveLimit);
}

/**
 * Fetches up to `maxItems` related published reels in the same field (strictly `limit(maxItems + 1)`),
 * reusing the 6-hour cached field query to eliminate full-catalog scans on `/reel/:slug` pages.
 */
export async function fetchRelatedReelsViaRest(
  fieldSlug: string,
  excludeReelId: string,
  maxItems = 4
): Promise<FeedItem[]> {
  const candidates = await fetchFieldReelsViaRest(fieldSlug, Math.max(4, maxItems + 1));
  const filtered = candidates.filter(
    (entry) =>
      entry.reel.id !== excludeReelId &&
      entry.reel.status !== 'draft' &&
      entry.paper.status !== 'draft'
  );
  return filtered.slice(0, maxItems);
}

export const BITES_CATALOG_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes (1 read per 15 min)

let cachedBitesCatalog: { items: KnowledgeBite[]; expiresAt: number } | null = null;
let inFlightBitesCatalog: Promise<KnowledgeBite[]> | null = null;

function parseBiteTimestampMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

/**
 * Fetches the compact `stats/bites_catalog` document via REST with a 15-minute in-memory TTL
 * (1 Firestore read per 15 min across all bots & visitors). Falls back once per 15 min to a
 * bounded `knowledge_bites` query if `stats/bites_catalog` hasn't been populated yet.
 */
export async function fetchBitesCatalogViaRest(): Promise<KnowledgeBite[]> {
  if (cachedBitesCatalog && Date.now() < cachedBitesCatalog.expiresAt) {
    return cachedBitesCatalog.items;
  }
  if (inFlightBitesCatalog) {
    return inFlightBitesCatalog;
  }

  const promise = (async () => {
    const { projectId, databaseId, apiKey } = getRestConnectionConfig();
    if (!projectId) return [];

    try {
      const catDoc = await getDocumentPublicRest(
        projectId,
        databaseId,
        'stats',
        'bites_catalog',
        apiKey
      );
      const rawItems = Array.isArray(catDoc?.data?.items)
        ? (catDoc!.data.items as Array<Record<string, unknown>>)
        : Array.isArray(catDoc?.data?.bites)
          ? (catDoc!.data.bites as Array<Record<string, unknown>>)
          : [];

      if (rawItems.length > 0) {
        const normalized = rawItems.map((entry, idx) => {
          const id = String(entry.reelId || entry.id || entry.reelSlug || `bite-${idx}`).trim();
          const createdAtMs =
            parseBiteTimestampMs(entry.createdAtMs || entry.updatedAt || entry.createdAt) || 0;
          return normalizeKnowledgeBiteDoc(id, entry, createdAtMs);
        });
        cachedBitesCatalog = {
          items: normalized,
          expiresAt: Date.now() + BITES_CATALOG_CACHE_TTL_MS,
        };
        return normalized;
      }

      // One-time bounded fallback if stats/bites_catalog does not exist yet
      const docs = await runStructuredQuery(
        projectId,
        databaseId,
        apiKey,
        {
          from: [{ collectionId: 'knowledge_bites' }],
          limit: 100,
        },
        'runQuery:knowledge_bites:catalog-fallback:limit100'
      );
      const fallbackItems = docs.map((d) =>
        normalizeKnowledgeBiteDoc(
          d.id,
          d.data,
          parseBiteTimestampMs(d.data.createdAt || d.data.updatedAt || d.data._updateTime)
        )
      );
      fallbackItems.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      cachedBitesCatalog = {
        items: fallbackItems,
        expiresAt: Date.now() + (fallbackItems.length > 0 ? BITES_CATALOG_CACHE_TTL_MS : REST_ERROR_CACHE_TTL_MS),
      };
      return fallbackItems;
    } catch (err) {
      if (!isServerCircuitBreakerError(err)) {
        console.error(
          '[SSR Firestore REST Error] fetchBitesCatalogViaRest:',
          err instanceof Error ? err.message : err
        );
      }
      if (cachedBitesCatalog && cachedBitesCatalog.items.length > 0) {
        return cachedBitesCatalog.items;
      }
      cachedBitesCatalog = {
        items: [],
        expiresAt: Date.now() + getCacheTtlForError(err),
      };
      return [];
    } finally {
      inFlightBitesCatalog = null;
    }
  })();

  inFlightBitesCatalog = promise;
  return promise;
}

/**
 * Resolves a Knowledge Bite by `biteSlug`, `reelSlug`, or `reelId` from the 15-min cached
 * catalog first, falling back to a single `GET knowledge_bites/{id}` document lookup on miss.
 */
export async function fetchKnowledgeBiteBySlugViaRest(
  rawSlugOrId: string
): Promise<KnowledgeBite | null> {
  const target = (rawSlugOrId || '').trim();
  if (!target) return null;

  const catalog = await fetchBitesCatalogViaRest();
  const matched = resolveBiteBySlug(catalog, target);
  if (matched) {
    // If catalog entry is compact and omitted body text, hydrate that single doc
    if (matched.body) return matched;
    const { projectId, databaseId, apiKey } = getRestConnectionConfig();
    if (!projectId) return matched;
    try {
      const fullDoc = await getDocumentPublicRest(
        projectId,
        databaseId,
        'knowledge_bites',
        matched.reelId,
        apiKey
      );
      if (fullDoc) {
        return normalizeKnowledgeBiteDoc(
          fullDoc.id,
          fullDoc.data,
          parseBiteTimestampMs(fullDoc.data.createdAt || fullDoc.data.updatedAt) || matched.createdAtMs
        );
      }
    } catch {
      // Return compact entry if hydration fails
    }
    return matched;
  }

  // Direct single-doc fallback lookup by ID
  const { projectId, databaseId, apiKey } = getRestConnectionConfig();
  if (!projectId) return null;
  let decoded = target;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    decoded = target;
  }
  try {
    const directDoc = await getDocumentPublicRest(
      projectId,
      databaseId,
      'knowledge_bites',
      decoded.trim(),
      apiKey
    );
    if (!directDoc) return null;
    return normalizeKnowledgeBiteDoc(
      directDoc.id,
      directDoc.data,
      parseBiteTimestampMs(directDoc.data.createdAt || directDoc.data.updatedAt)
    );
  } catch {
    return null;
  }
}

/**
 * Looks up a matching Knowledge Bite for a reel using the warm 15-min cached catalog (0 extra reads).
 */
export async function findBiteForReelViaRest(
  reelId: string,
  reelSlug?: string
): Promise<{ biteSlug: string; headline: string } | null> {
  const catalog = await fetchBitesCatalogViaRest();
  if (catalog.length === 0) return null;
  const hit =
    resolveBiteBySlug(catalog, reelId) ||
    (reelSlug ? resolveBiteBySlug(catalog, reelSlug) : null);
  if (!hit) return null;
  return {
    biteSlug: hit.biteSlug || buildBiteSlug(hit.reelSlug || hit.reelId),
    headline: hit.headline,
  };
}

/**
 * Clears in-memory REST caches (primarily for unit tests).
 */
export function clearFirestoreRestCaches(): void {
  cachedCatalogDoc = null;
  inFlightCatalogDoc = null;
  cachedCatalog = null;
  inFlightCatalog = null;
  cachedGlobalStats = null;
  inFlightGlobalStats = null;
  cachedSitemap = null;
  inFlightSitemap = null;
  cachedLatestReels = null;
  inFlightLatestReels = null;
  cachedBitesCatalog = null;
  inFlightBitesCatalog = null;
  cachedReelBySlug.clear();
  inFlightReelBySlug.clear();
  cachedFieldReels.clear();
  inFlightFieldReels.clear();
  resetServerCircuitBreakerForTests();
}
