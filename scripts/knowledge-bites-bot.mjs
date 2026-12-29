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
    createdAtMs,
  };
}

async function syncBitesCatalog(existingCatalogItems = null, newlySavedBites = []) {
  const MAX_CATALOG_BYTES = 850 * 1024;
  const nowIso = new Date().toISOString();
  let entries;

  if (Array.isArray(existingCatalogItems) && existingCatalogItems.length > 0) {
    // Low-read incremental merge: 0 extra collection scan reads
    const byId = new Map();
    for (const item of existingCatalogItems) {
      const normalized = normalizeCatalogBiteEntry(item?.reelId || item?.id || "", item || {}, nowIso);
      if (normalized.reelId) byId.set(normalized.reelId, normalized);
    }
    for (const created of newlySavedBites) {
      const normalized = normalizeCatalogBiteEntry(created.reelId, created, nowIso);
      if (normalized.reelId) byId.set(normalized.reelId, normalized);
    }
    entries = Array.from(byId.values());
    console.log(`Merged ${newlySavedBites.length} new bite(s) into cached stats/bites_catalog (0 extra reads).`);
  } else {
    // One-time bootstrap scan only if stats/bites_catalog does not exist yet
    const allSnap = await getDocs(query(collection(db, "knowledge_bites"), limit(500)));
    entries = allSnap.docs.map((biteDoc) => normalizeCatalogBiteEntry(biteDoc.id, biteDoc.data(), nowIso));
  }

  entries.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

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
    totalCount: entries.length,
    syncedCount: items.length,
    updatedAt: nowIso,
    items,
  });

  console.log(`Synced stats/bites_catalog with ${items.length}/${entries.length} SEO-ready bites (~${Math.round(bytes / 1024)} KB).`);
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

  const existingCatalogItems = bitesCatalogSnap.exists()
    ? extractCatalogArray(bitesCatalogSnap.data(), ["items", "bites", "entries"])
    : [];
  const hasExistingBitesCatalog = existingCatalogItems.length > 0;
  const existingBiteIds = new Set(
    existingCatalogItems
      .map((entry) => String(entry?.reelId || entry?.id || "").trim())
      .filter(Boolean)
  );

  let candidateReels = [];
  const rawCatalogReels = catalogSnap.exists()
    ? extractCatalogArray(catalogSnap.data(), ["items", "reels", "entries"])
    : [];

  if (rawCatalogReels.length > 0) {
    const missingIds = rawCatalogReels
      .map((entry) => String(entry?.id || entry?.reelId || "").trim())
      .filter((id) => id && !existingBiteIds.has(id));
    console.log(
      `Loaded stats/catalog (${rawCatalogReels.length} reels) & stats/bites_catalog (${existingBiteIds.size} bites) in 2 reads. Missing: ${missingIds.length}.`
    );

    const targetIds = missingIds.slice(0, BITES_PER_RUN);
    for (const reelId of targetIds) {
      const reelSnap = await getDoc(doc(db, "reels", reelId));
      if (!reelSnap.exists()) continue;
      const r = reelSnap.data();
      if (r.status && r.status !== "published") continue;
      candidateReels.push({ id: reelSnap.id, data: r });
    }
  } else {
    // Fallback ONLY if stats/catalog does not exist yet
    console.log("stats/catalog not found; falling back to bounded reels query (limit 200).");
    const reelsSnap = await getDocs(
      query(collection(db, "reels"), where("status", "==", "published"), limit(200))
    );
    console.log(`Found ${reelsSnap.docs.length} published reels to check.`);
    candidateReels = reelsSnap.docs
      .filter((d) => !existingBiteIds.has(d.id))
      .map((d) => ({ id: d.id, data: d.data() }));
  }

  let generated = 0;
  let skipped = 0;
  const newlySavedBites = [];

  for (const reelEntry of candidateReels) {
    if (generated >= BITES_PER_RUN) break;
    const reelId = reelEntry.id;

    // Final safety check only on the <= BITES_PER_RUN missing candidates
    const existing = await getDoc(doc(db, "knowledge_bites", reelId));
    if (existing.exists()) {
      skipped++;
      continue;
    }

    const r = reelEntry.data;
    const title = String(r.title || reelId);
    const field = String(r.field || "Research");
    const domain = String(r.domain || "");
    const year = typeof r.year === "number" ? r.year : null;
    const summaryText = r.summaries?.eli5 || r.summaries?.practitioner || r.hookLine || "";

    console.log(`[${generated + 1}/${BITES_PER_RUN}] Creating Knowledge Bite for: ${title} (${reelId})`);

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

      const res = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: prompt,
        config: { responseMimeType: "application/json", temperature: 0.4 },
      });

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

      newlySavedBites.push({ ...bitePayload, createdAtMs });
      generated++;
      console.log(`  Saved knowledge_bites/${reelId} -> /knowledge-box/${biteSlug}`);
      await sleep(3500);
    } catch (err) {
      console.warn(`  Skipped ${reelId} due to error:`, err?.message || err);
    }
  }

  try {
    if (newlySavedBites.length > 0 || !hasExistingBitesCatalog) {
      await syncBitesCatalog(
        hasExistingBitesCatalog ? existingCatalogItems : null,
        newlySavedBites
      );
    } else {
      console.log("stats/bites_catalog is already up to date (0 extra reads/writes).");
    }
  } catch (err) {
    console.warn("Warning: failed to sync stats/bites_catalog:", err?.message || err);
  }

  console.log(`\nDone! Generated ${generated} new Knowledge Bites, skipped ${skipped} existing.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal Knowledge Bites backfill error:", err);
  process.exit(1);
});
