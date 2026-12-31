import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import { GoogleGenAI } from "@google/genai";

// --- 1. Configuration from Environment (declared BEFORE initializing SDK clients) ---
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY;
const FIREBASE_AUTH_DOMAIN = process.env.FIREBASE_AUTH_DOMAIN;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID;
const FIREBASE_DATABASE_ID = process.env.FIREBASE_DATABASE_ID || "(default)";
const BOT_EMAIL = process.env.BOT_EMAIL;
const BOT_PASSWORD = process.env.BOT_PASSWORD;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const BITES_PER_RUN = Math.max(
  1,
  Number(process.env.BITES_PER_RUN || process.env.BITES_LIMIT || 10)
);

// --- 2. Initialize SDK Clients ---
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
const app = initializeApp({
  apiKey: FIREBASE_API_KEY,
  authDomain: FIREBASE_AUTH_DOMAIN,
  projectId: FIREBASE_PROJECT_ID,
});
const auth = getAuth(app);
const db = getFirestore(app, FIREBASE_DATABASE_ID);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const GEMINI_RETRY_DELAYS_MS = [10_000, 25_000, 45_000];
const GEMINI_TIMEOUT_MS = 60_000;

function isDailyQuotaError(err) {
  const msg = String(err?.message || err || "");
  return (
    /generate_content_free_tier_requests/i.test(msg) ||
    /per\s*day/i.test(msg) ||
    /PerDay/.test(msg) ||
    /daily\s*(quota|limit)/i.test(msg)
  );
}

function getTransientErrorLabel(err) {
  if (isDailyQuotaError(err)) return null;
  const msg = String(err?.message || err || "");
  const status = err?.status ?? err?.code ?? "";
  const combined = `${status} ${msg}`;
  if (/\b503\b|UNAVAILABLE|high demand/i.test(combined)) return "503/high demand";
  if (/\b(500|502|504)\b/.test(combined)) return "HTTP 5xx";
  if (/ETIMEDOUT|timeout/i.test(combined)) return "timeout";
  if (/\b429\b|RESOURCE_EXHAUSTED/i.test(combined)) return "429 rate limit";
  return null;
}

async function callGeminiWithRetry(prompt, reelId) {
  const maxRetries = GEMINI_RETRY_DELAYS_MS.length;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let timeoutId;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error(`Gemini timeout after ${GEMINI_TIMEOUT_MS / 1000}s`)),
          GEMINI_TIMEOUT_MS
        );
      });
      return await Promise.race([
        ai.models.generateContent({
          model: "gemini-3.5-flash-lite",
          contents: prompt,
          config: { responseMimeType: "application/json", temperature: 0.4 },
        }),
        timeoutPromise,
      ]);
    } catch (err) {
      const reason = getTransientErrorLabel(err);
      if (!reason || attempt >= maxRetries) {
        throw err;
      }
      const baseMs = GEMINI_RETRY_DELAYS_MS[attempt];
      const waitMs = Math.round(baseMs * (0.9 + Math.random() * 0.2));
      const waitSec = Math.round(waitMs / 1000);
      console.log(
        `  Transient Gemini error (${reason}) for ${reelId}. Retrying in ${waitSec}s (attempt ${attempt + 1}/${maxRetries})...`
      );
      await sleep(waitMs);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }
}

const VALID_BITE_TYPES = new Set([
  "mind-blown-fact",
  "wild-question",
  "hidden-detail",
  "counter-intuitive",
]);

const VALID_BITE_THEMES = new Set([
  "electric-violet",
  "solar-amber",
  "cyber-cyan",
  "emerald-pulse",
  "crimson-spark",
]);

function safeParseModelJson(rawText) {
  let cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) {
    cleaned = cleaned.slice(first, last + 1);
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    const repaired = cleaned
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, "\\\\")
      .replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(repaired);
  }
}

function pickAccentTheme(field, biteType) {
  const lower = String(field || "").toLowerCase();
  if (lower.includes("energy") || lower.includes("economics") || lower.includes("business")) return "solar-amber";
  if (lower.includes("computer") || lower.includes("physics") || lower.includes("math")) return "cyber-cyan";
  if (lower.includes("bio") || lower.includes("environment") || lower.includes("neuro") || lower.includes("agri")) return "emerald-pulse";
  if (lower.includes("medicine") || lower.includes("health") || lower.includes("nursing")) return "crimson-spark";
  if (biteType === "wild-question") return "solar-amber";
  if (biteType === "counter-intuitive") return "crimson-spark";
  if (biteType === "hidden-detail") return "cyber-cyan";
  return "electric-violet";
}

function toBiteSeoSlug(rawSlugOrId) {
  return (
    String(rawSlugOrId || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 96)
      .replace(/-+$/g, "") || "research-bite"
  );
}

function buildBiteSeoTitle(headline, maxLen = 60) {
  const clean = String(headline || "").replace(/\s+/g, " ").trim();
  if (!clean) return "Knowledge Bite";
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const base = lastSpace >= Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,;:.!?-]+$/g, "")}…`;
}

function buildBiteSeoDescription(body, field) {
  const cleanBody = String(body || "").replace(/\s+/g, " ").trim();
  const cleanField = String(field || "Research").trim();
  const suffix =
    cleanField && !cleanBody.toLowerCase().includes(cleanField.toLowerCase())
      ? ` (${cleanField} research bite on ScholarReel.)`
      : "";
  const combined = `${cleanBody}${suffix}`.replace(/\s+/g, " ").trim();
  if (combined.length <= 155) return combined;
  const sliced = combined.slice(0, 152);
  const lastSpace = sliced.lastIndexOf(" ");
  const trimmed = lastSpace >= 100 ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,;:.!?-]+$/g, "")}...`;
}

const BITE_KEYWORD_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "over", "under",
  "how", "why", "what", "when", "where", "are", "was", "were", "been", "using",
  "via", "new", "study", "paper", "research", "based", "towards", "toward", "between",
]);

function deriveBiteKeywords({ field, domain, paperTitle, biteType }) {
  const out = [];
  const seen = new Set();
  const add = (val) => {
    const clean = String(val || "").replace(/\s+/g, " ").trim();
    const key = clean.toLowerCase();
    if (!clean || key.length < 3 || seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  add(field);
  add(domain);
  add(String(biteType || "").replace(/-/g, " "));
  add("Research Facts");
  const words = String(paperTitle || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/);
  for (const w of words) {
    if (out.length >= 6) break;
    if (w.length < 5 || BITE_KEYWORD_STOPWORDS.has(w)) continue;
    add(w);
  }
  return out.slice(0, 6);
}

function toTimestampMs(val) {
  if (!val) return 0;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  if (typeof val === "string") {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function extractCatalogArray(data, keys) {
  if (!data || typeof data !== "object") return [];
  for (const key of keys) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}

function normalizeCatalogBiteEntry(id, d, nowIso) {
  const reelId = String(d.reelId || id).trim();
  const reelSlug = String(d.reelSlug || reelId).trim();
  const biteSlug = toBiteSeoSlug(d.biteSlug || reelSlug || reelId);
  const biteType = VALID_BITE_TYPES.has(String(d.biteType || "").trim())
    ? String(d.biteType).trim()
    : "mind-blown-fact";
  const field = String(d.field || "Research").trim();
  const domain = String(d.domain || "").trim();
  const paperTitle = String(d.paperTitle || "").trim().slice(0, 220);
  const headline = String(d.headline || paperTitle || "A surprising discovery").trim().slice(0, 140);
  const body = String(d.body || "").trim().slice(0, 600);
  const createdAtMs = toTimestampMs(d.createdAtMs || d.createdAt) || toTimestampMs(d.updatedAt) || 0;
  const updatedAt =
    typeof d.updatedAt === "string" && d.updatedAt.trim()
      ? d.updatedAt.trim()
      : createdAtMs > 0
        ? new Date(createdAtMs).toISOString()
        : nowIso;
  const createdAt =
    typeof d.createdAt === "string" && d.createdAt.trim()
      ? d.createdAt.trim()
      : createdAtMs > 0
        ? new Date(createdAtMs).toISOString()
        : updatedAt;
  const seoTitle =
    typeof d.seoTitle === "string" && d.seoTitle.trim()
      ? d.seoTitle.trim().slice(0, 72)
      : buildBiteSeoTitle(headline);
  const seoDescription =
    typeof d.seoDescription === "string" && d.seoDescription.trim()
      ? d.seoDescription.trim().slice(0, 165)
      : buildBiteSeoDescription(body || headline, field);
  const keywords =
    Array.isArray(d.keywords) && d.keywords.length > 0
      ? d.keywords.filter((k) => typeof k === "string" && k.trim()).slice(0, 6)
      : deriveBiteKeywords({ field, domain, paperTitle, biteType });

  return {
    reelId,
    reelSlug,
    biteSlug,
    biteType,
    badgeLabel: String(d.badgeLabel || "WILD FACT").trim().slice(0, 36),
    headline,
    body,
    statHighlight: String(d.statHighlight || "").trim().slice(0, 48),
    curiosityPrompt: String(d.curiosityPrompt || "See how researchers proved this →").trim().slice(0, 90),
    field,
    domain,
    paperTitle,
    year: typeof d.year === "number" ? d.year : null,
    accentTheme: VALID_BITE_THEMES.has(String(d.accentTheme || "").trim())
      ? String(d.accentTheme).trim()
      : pickAccentTheme(field, biteType),
    seoTitle,
    seoDescription,
    keywords,
    updatedAt,
    createdAt,
    createdAtMs,
  };
}

async function syncBitesCatalog(catalogMap = null) {
  const MAX_CATALOG_BYTES = 850 * 1024;
  const nowIso = new Date().toISOString();
  const byId = new Map();

  if (catalogMap instanceof Map && catalogMap.size > 0) {
    for (const [key, item] of catalogMap.entries()) {
      const normalized = normalizeCatalogBiteEntry(
        item?.reelId || item?.id || key || "",
        item || {},
        nowIso
      );
      if (normalized.reelId) byId.set(normalized.reelId, normalized);
    }
  } else {
    // One-time bootstrap scan only if stats/bites_catalog does not exist yet
    const allSnap = await getDocs(query(collection(db, "knowledge_bites"), limit(500)));
    for (const biteDoc of allSnap.docs) {
      const normalized = normalizeCatalogBiteEntry(biteDoc.id, biteDoc.data(), nowIso);
      if (normalized.reelId) byId.set(normalized.reelId, normalized);
    }
  }

  const entries = Array.from(byId.values());
  entries.sort(
    (a, b) =>
      (b.createdAtMs || toTimestampMs(b.createdAt) || toTimestampMs(b.updatedAt) || 0) -
      (a.createdAtMs || toTimestampMs(a.createdAt) || toTimestampMs(a.updatedAt) || 0)
  );

  // Enforce safe Firestore doc size limit (~850 KB)
  const items = [];
  let bytes = 64;
  for (const entry of entries) {
    const entryBytes = Buffer.byteLength(JSON.stringify(entry), "utf8") + 2;
    if (bytes + entryBytes > MAX_CATALOG_BYTES) break;
    items.push(entry);
    bytes += entryBytes;
  }

  await setDoc(doc(db, "stats", "bites_catalog"), {
    items,
    total: items.length,
    totalCount: entries.length,
    syncedCount: items.length,
    updatedAt: serverTimestamp(),
  });

  console.log(
    `Synced stats/bites_catalog with ${items.length}/${entries.length} SEO-ready bites (~${Math.round(bytes / 1024)} KB).`
  );
  return items.length;
}

async function main() {
  if (!BOT_EMAIL || !BOT_PASSWORD || !GEMINI_API_KEY || !FIREBASE_API_KEY || !FIREBASE_PROJECT_ID) {
    throw new Error("Missing required FIREBASE_*, BOT_*, or GEMINI_API_KEY environment variables.");
  }

  console.log("Signing in as bot user...");
  await signInWithEmailAndPassword(auth, BOT_EMAIL, BOT_PASSWORD);

  // Ultra-low-read diff: read stats/catalog (1 read) and stats/bites_catalog (1 read) first
  const [catalogSnap, bitesCatalogSnap] = await Promise.all([
    getDoc(doc(db, "stats", "catalog")),
    getDoc(doc(db, "stats", "bites_catalog")),
  ]);

  const nowIso = new Date().toISOString();
  const existingCatalogItems = bitesCatalogSnap.exists()
    ? extractCatalogArray(bitesCatalogSnap.data(), ["items", "bites", "entries"])
    : [];
  const hasExistingBitesCatalog = existingCatalogItems.length > 0;
  const bitesCatalogMap = new Map();
  const existingBiteIds = new Set();

  for (const entry of existingCatalogItems) {
    const normalizedId = String(entry?.reelId || entry?.id || "").trim();
    if (!normalizedId) continue;
    existingBiteIds.add(normalizedId);
    const normalized = normalizeCatalogBiteEntry(normalizedId, entry || {}, nowIso);
    bitesCatalogMap.set(normalized.reelId, normalized);
  }

  let missingReels = [];
  const rawCatalogReels = catalogSnap.exists()
    ? extractCatalogArray(catalogSnap.data(), ["items", "reels", "entries"])
    : [];

  if (rawCatalogReels.length > 0) {
    const seenMissing = new Set();
    for (const entry of rawCatalogReels) {
      const reelId = String(entry?.id || entry?.reelId || entry?.paperId || "").trim();
      if (!reelId || existingBiteIds.has(reelId) || seenMissing.has(reelId)) continue;
      seenMissing.add(reelId);
      missingReels.push({ id: reelId, data: null });
    }
    console.log(
      `Loaded stats/catalog (${rawCatalogReels.length} reels) & stats/bites_catalog (${existingBiteIds.size} bites) in 2 reads. Missing: ${missingReels.length}.`
    );
  } else {
    // Fallback ONLY if stats/catalog does not exist yet
    console.log("stats/catalog not found; falling back to bounded reels query (limit 200).");
    const reelsSnap = await getDocs(
      query(collection(db, "reels"), where("status", "==", "published"), limit(200))
    );
    console.log(`Found ${reelsSnap.docs.length} published reels to check.`);
    missingReels = reelsSnap.docs
      .filter((d) => !existingBiteIds.has(d.id))
      .map((d) => ({ id: d.id, data: d.data() }));
  }

  const MAX_ATTEMPTS = BITES_PER_RUN + 3;
  let generatedCount = 0;
  let healedCount = 0;
  let failedCount = 0;
  let generationAttempts = 0;
  let catalogDirty = !hasExistingBitesCatalog;

  // Iterate through ALL missing candidates until BITES_PER_RUN new bites are generated
  // (or total Gemini attempts hit MAX_ATTEMPTS), never skipping existing docs without healing.
  for (const reelEntry of missingReels) {
    if (generatedCount >= BITES_PER_RUN || generationAttempts >= MAX_ATTEMPTS) break;
    const reelId = reelEntry.id;

    // 1 read: check whether knowledge_bites/{reelId} already exists in Firestore
    const existing = await getDoc(doc(db, "knowledge_bites", reelId));
    if (existing.exists()) {
      const healedEntry = normalizeCatalogBiteEntry(reelId, existing.data() || {}, nowIso);
      bitesCatalogMap.set(healedEntry.reelId, healedEntry);
      existingBiteIds.add(healedEntry.reelId);
      healedCount++;
      catalogDirty = true;
      console.log(`  Healed existing knowledge_bites/${reelId} into stats/bites_catalog.`);
      continue;
    }

    // Only read the full reel doc when we actually need to generate a missing Knowledge Bite
    let r = reelEntry.data;
    if (!r) {
      const reelSnap = await getDoc(doc(db, "reels", reelId));
      if (!reelSnap.exists()) continue;
      r = reelSnap.data();
    }
    if (r.status && r.status !== "published") continue;

    const title = String(r.title || reelId);
    const field = String(r.field || "Research");
    const domain = String(r.domain || "");
    const year = typeof r.year === "number" ? r.year : null;
    const summaryText = r.summaries?.eli5 || r.summaries?.practitioner || r.hookLine || "";

    // Preserve 6-second pause between consecutive Gemini generation calls
    if (generationAttempts > 0) {
      await sleep(6000);
    }
    generationAttempts++;

    console.log(
      `[${generatedCount + 1}/${BITES_PER_RUN}] Creating Knowledge Bite for: ${title} (${reelId})`
    );

    try {
      const prompt = `Distill ONE astonishing, jargon-free "Knowledge Bite" curiosity card from this research paper so readers instantly want to watch the full reel.
Base EVERY claim and number strictly on the metadata below — never invent metrics.

PAPER:
Title: ${title}
Field: ${field} (${domain})
Year: ${year || "Recent"}
Hook: ${r.hookLine || ""}
Summary: ${String(summaryText).slice(0, 1200)}

Return ONLY valid JSON:
{
  "biteType": "mind-blown-fact | wild-question | hidden-detail | counter-intuitive",
  "badgeLabel": "2-3 word punchy tag e.g. WILD FACT / PLOT TWIST / ASK YOURSELF",
  "headline": "Short electric 6-12 word hook",
  "body": "2-3 punchy, jargon-free sentences revealing one astonishing fact, detail, or question from the paper.",
  "statHighlight": "Optional standout number/metric e.g. '4.2x faster' or ''",
  "curiosityPrompt": "Short 5-9 word teaser CTA e.g. 'See how researchers proved this →'",
  "accentTheme": "electric-violet | solar-amber | cyber-cyan | emerald-pulse | crimson-spark"
}`;

      const res = await callGeminiWithRetry(prompt, reelId);

      const parsed = safeParseModelJson(res.text);
      const rawType = String(parsed.biteType || "").trim();
      const biteType = VALID_BITE_TYPES.has(rawType) ? rawType : "mind-blown-fact";
      const rawTheme = String(parsed.accentTheme || "").trim();
      const accentTheme = VALID_BITE_THEMES.has(rawTheme)
        ? rawTheme
        : pickAccentTheme(field, biteType);

      const cleanHeadline = String(parsed.headline || r.hookLine || title).trim().slice(0, 140);
      const cleanBody = String(parsed.body || r.hookLine || "").trim().slice(0, 600);
      const cleanTitle = title.slice(0, 220);
      const resolvedReelSlug = r.slug || reelId;
      const biteSlug = toBiteSeoSlug(resolvedReelSlug);
      const seoTitle = buildBiteSeoTitle(cleanHeadline);
      const seoDescription = buildBiteSeoDescription(cleanBody || cleanHeadline, field);
      const keywords = deriveBiteKeywords({
        field,
        domain,
        paperTitle: cleanTitle,
        biteType,
      });
      const updatedAt = new Date().toISOString();
      const createdAtMs = Date.now();

      const bitePayload = {
        reelId,
        reelSlug: resolvedReelSlug,
        biteSlug,
        biteType,
        badgeLabel: String(parsed.badgeLabel || "WILD FACT").trim().slice(0, 36),
        headline: cleanHeadline,
        body: cleanBody,
        statHighlight: String(parsed.statHighlight || "").trim().slice(0, 48),
        curiosityPrompt: String(parsed.curiosityPrompt || "See how researchers proved this →").trim().slice(0, 90),
        field,
        domain,
        paperTitle: cleanTitle,
        year,
        accentTheme,
        seoTitle,
        seoDescription,
        keywords,
        updatedAt,
      };

      await setDoc(doc(db, "knowledge_bites", reelId), {
        ...bitePayload,
        createdAt: serverTimestamp(),
      });

      const catalogEntry = normalizeCatalogBiteEntry(
        reelId,
        { ...bitePayload, createdAt: updatedAt, createdAtMs },
        updatedAt
      );
      bitesCatalogMap.set(catalogEntry.reelId, catalogEntry);
      existingBiteIds.add(catalogEntry.reelId);
      generatedCount++;
      catalogDirty = true;
      console.log(`  Saved knowledge_bites/${reelId} -> /knowledge-box/${biteSlug}`);
    } catch (err) {
      failedCount++;
      if (isDailyQuotaError(err)) {
        console.warn(
          `  Daily Gemini quota exhausted on ${reelId}. Stopping generation early:`,
          err?.message || err
        );
        break;
      }
      console.warn(`  Failed ${reelId} due to error:`, err?.message || err);
    }
  }

  let catalogTotal = bitesCatalogMap.size;
  try {
    if (catalogDirty) {
      catalogTotal = await syncBitesCatalog(
        hasExistingBitesCatalog || bitesCatalogMap.size > 0 ? bitesCatalogMap : null
      );
    } else {
      console.log("stats/bites_catalog is already up to date (0 extra reads/writes).");
    }
  } catch (err) {
    console.warn("Warning: failed to sync stats/bites_catalog:", err?.message || err);
  }

  console.log(
    `\nDone! Generated ${generatedCount} new Knowledge Bites, healed ${healedCount} existing into stats/bites_catalog, failed ${failedCount}. Catalog total: ${catalogTotal}.`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal Knowledge Bites backfill error:", err);
  process.exit(1);
});
