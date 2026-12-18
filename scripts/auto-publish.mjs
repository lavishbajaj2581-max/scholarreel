import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { GoogleGenAI } from "@google/genai";

// --- 1. Configuration from GitHub Secrets ---
const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN,
  projectId: process.env.FIREBASE_PROJECT_ID,
};

const BOT_EMAIL = process.env.BOT_EMAIL;
const BOT_PASSWORD = process.env.BOT_PASSWORD;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const OPENALEX_API_KEY = process.env.OPENALEX_API_KEY || "";
const PAPERS_PER_RUN = Number(process.env.PAPERS_PER_RUN || "2");

const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const DATABASE_ID = process.env.FIREBASE_DATABASE_ID || "(default)";
const db = getFirestore(app, DATABASE_ID);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function slugifyDoi(rawId) {
  return String(rawId)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^https?:\/\/openalex\.org\//i, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 100);
}

// OpenAlex stores abstracts as inverted indexes; rebuild readable text
function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== "object") return "";
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  return words.filter(Boolean).join(" ").trim();
}

// Exponential backoff wrapper for Gemini Free Tier (5-15 RPM)
async function callGeminiWithRetry(params, maxRetries = 3, timeoutMs = 90000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Gemini timeout after ${timeoutMs / 1000}s`)), timeoutMs)
      );
      return await Promise.race([ai.models.generateContent(params), timeoutPromise]);
    } catch (err) {
      const msg = String(err?.message || err);
      const isRetryable =
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("503") ||
        msg.includes("timeout");
      if (isRetryable && attempt < maxRetries) {
        const waitMs = attempt * 15000;
        console.log(`Transient error (${msg.slice(0, 80)}). Waiting ${waitMs / 1000}s...`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
}

// --- 2. Fetch All 26 OpenAlex Research Fields ---
async function fetchAllOpenAlexFields() {
  const keyParam = OPENALEX_API_KEY ? `&api_key=${OPENALEX_API_KEY}` : "";
  const url = `https://api.openalex.org/fields?per_page=30&sort=id:asc${keyParam}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "ScholarReelBot/1.0 (mailto:bot@scholarreel.local)" },
  });
  if (!res.ok) throw new Error(`OpenAlex /fields failed: ${res.status}`);
  const data = await res.json();
  return data.results.map((f) => ({
    numericId: f.id.split("/").pop(), // bare numeric ID 11..36
    name: f.display_name,
    domain: f.domain?.display_name || "General Science",
  }));
}

// --- 3. Scout One Candidate Paper in a Specific Field ---
async function scoutPaperForField(field, mode = "latest") {
  const keyParam = OPENALEX_API_KEY ? `&api_key=${OPENALEX_API_KEY}` : "";
  const recentDate = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);

  // Alternate between latest open-access breakthroughs and famous high-citation works
  const filter =
    mode === "latest"
      ? `primary_topic.field.id:${field.numericId},is_oa:true,has_abstract:true,from_publication_date:${recentDate}`
      : `primary_topic.field.id:${field.numericId},is_oa:true,has_abstract:true,publication_year:>2020`;

  const sort = mode === "latest" ? "cited_by_count:desc" : "cited_by_count:desc";
  const url = `https://api.openalex.org/works?filter=${encodeURIComponent(
    filter
  )}&sort=${sort}&per_page=15${keyParam}`;

  const res = await fetch(url, {
    headers: { "User-Agent": "ScholarReelBot/1.0 (mailto:bot@scholarreel.local)" },
  });
  if (!res.ok) throw new Error(`OpenAlex /works failed (${field.name}): ${res.status}`);
  const data = await res.json();

  for (const work of data.results || []) {
    const abstractText = reconstructAbstract(work.abstract_inverted_index);
    if (!work.title || abstractText.length < 180) continue;

    const doiSlug = slugifyDoi(work.doi || work.id);
    const existing = await getDoc(doc(db, "papers", doiSlug));
    if (existing.exists()) continue; // Skip already published papers

    return {
      doiSlug,
      doi: work.doi || work.id,
      title: work.title,
      authors: (work.authorships || [])
        .slice(0, 6)
        .map((a) => a.author?.display_name)
        .filter(Boolean),
      year: work.publication_year || new Date().getFullYear(),
      publishedAt: work.publication_date || new Date().toISOString().slice(0, 10),
      venue: work.primary_location?.source?.display_name || "Open Access Repository",
      isPreprint: work.type === "preprint",
      openAccessLicense: work.best_oa_location?.license || "open-access",
      domain: field.domain,
      field: field.name,
      fieldId: field.numericId,
      topics: (work.topics || []).slice(0, 5).map((t) => t.display_name),
      citations: work.cited_by_count || 0,
      sourceUrl: work.doi || work.primary_location?.landing_page_url || work.id,
      pdfUrl: work.best_oa_location?.pdf_url || work.open_access?.oa_url || "",
      abstractText,
    };
  }
  return null;
}

// --- 4. Generate 3-5 Min Animated JSON Reel + Fact Check ---
async function generateAnimatedReel(paper) {
  const prompt = `You are an expert science communicator creating a 3-to-5 minute animated vertical research reel (like Instagram Reels for scholars).
STRICT RULE: Base EVERY number, claim, and metric ONLY on the paper metadata and abstract below. Do NOT invent experimental numbers not present in the source. If exact chart metrics aren't in the abstract, use conceptual/relative comparison values clearly labeled as qualitative.

PAPER:
Title: ${paper.title}
Domain / Field: ${paper.domain} -> ${paper.field}
Authors: ${paper.authors.join(", ")}
Year: ${paper.year} | Venue: ${paper.venue} | Citations: ${paper.citations}
Topics: ${paper.topics.join(", ")}
Abstract: ${paper.abstractText}

Return ONLY valid JSON matching this exact structure:
{
  "hookLine": "1 punchy sentence (max 18 words) explaining why this matters",
  "totalDurationSec": 210,
  "chapters": [
    { "id": "hook", "label": "Hook", "startSec": 0, "endSec": 25 },
    { "id": "gap", "label": "The Gap", "startSec": 25, "endSec": 65 },
    { "id": "method", "label": "Core Method", "startSec": 65, "endSec": 130 },
    { "id": "evidence", "label": "Key Evidence", "startSec": 130, "endSec": 180 },
    { "id": "limits", "label": "Impact & Limits", "startSec": 180, "endSec": 210 }
  ],
  "scenes": [
    {
      "id": "s1",
      "chapterLabel": "Hook",
      "durationSec": 25,
      "visualType": "kinetic_hook",
      "headline": "Short visual title",
      "subtext": "Supporting stat or phrase",
      "narration": "Conversational spoken script for this scene (55-75 words).",
      "visualData": [],
      "svgCode": ""
    }
  ],
  "summaries": {
    "eli5": "Plain English 3-sentence explanation for any visitor.",
    "practitioner": "Industry/practical takeaway in 3-4 sentences.",
    "scholarly": "Methodological and empirical summary in 4-5 sentences."
  },
  "glossary": [
    { "term": "Technical Term", "definition": "Clear 1-sentence definition", "timestampSec": 40 }
  ],
  "bibtex": "@article{...}"
}

Create 8 to 10 scenes covering all 5 chapters (~480-600 words total narration). Vary visualType across: "kinetic_hook", "problem_vs_solution", "animated_flowchart", "animated_chart", "concept_svg", "equation_reveal", "takeaway_limits".
For "animated_chart", populate visualData as [{"label": "A", "value": 80}, {"label": "B", "value": 45}].
For "concept_svg", provide a clean, minimal safe inline <svg viewBox="0 0 400 300">...</svg> diagram with NO scripts or event handlers.`;

  let response;
  try {
    response = await callGeminiWithRetry({
      model: "gemini-3.8-flash",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });
  } catch (e) {
    console.log("gemini-3.8-flash failed:", e?.message || e, "— falling back to gemini-3.5-flash-lite...");
    response = await callGeminiWithRetry({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });
  }

  const reelJson = JSON.parse(response.text);

  // Pause 15s to stay safely under Free Tier RPM limits
  await sleep(15000);

  // Agent 4: Lightweight Fact-Check Critic using gemini-3.5-flash-lite
  const criticRes = await callGeminiWithRetry({
    model: "gemini-3.5-flash-lite",
    contents: `Compare this generated reel JSON against the original paper abstract. Score factual alignment 0-100 and list any unsupported claims.
Return JSON: {"factCheckScore": 90, "warnings": []}

ABSTRACT: ${paper.abstractText}
GENERATED: ${JSON.stringify(reelJson.summaries)} ${reelJson.scenes
      .map((s) => s.narration)
      .join(" ")}`,
    config: { responseMimeType: "application/json" },
  });

  const critic = JSON.parse(criticRes.text);
  return {
    ...reelJson,
    factCheckScore: Number(critic.factCheckScore ?? 85),
    warnings: Array.isArray(critic.warnings) ? critic.warnings : [],
  };
}

// --- 5. Main Autonomous Execution Loop ---
async function main() {
  console.log("Signing in as bot user...");
  await signInWithEmailAndPassword(auth, BOT_EMAIL, BOT_PASSWORD);

  const configRef = doc(db, "agent_config", "global");
  const configSnap = await getDoc(configRef);
  const config = configSnap.exists() ? configSnap.data() : {};

  const autoPublish = config.autoPublish !== false; // default true
  let nextFieldIndex = Number(config.nextFieldIndex || 0);

  const allFields = await fetchAllOpenAlexFields();
  console.log(`Loaded all ${allFields.length} OpenAlex research fields.`);

  let publishedCount = 0;

  for (let i = 0; i < PAPERS_PER_RUN; i++) {
    const field = allFields[nextFieldIndex % allFields.length];
    const mode = nextFieldIndex % 3 === 0 ? "famous" : "latest"; // 2/3 latest, 1/3 famous
    nextFieldIndex = (nextFieldIndex + 1) % allFields.length;

    console.log(`\n[${i + 1}/${PAPERS_PER_RUN}] Scouting "${field.name}" (${field.domain}) | mode=${mode}`);

    try {
      const paper = await scoutPaperForField(field, mode);
      if (!paper) {
        console.log(`No new open-access paper found for ${field.name}, moving on.`);
        continue;
      }

      console.log(`Generating animated reel for: ${paper.title}`);
      const reelData = await generateAnimatedReel(paper);

      const finalStatus =
        autoPublish && reelData.factCheckScore >= 70 ? "published" : "draft";

      const trendScore = Math.min(
        100,
        Math.round(50 + Math.log10(paper.citations + 1) * 15 + (mode === "latest" ? 20 : 10))
      );

      // Write Paper doc
      await setDoc(doc(db, "papers", paper.doiSlug), {
        doi: paper.doi,
        title: paper.title,
        authors: paper.authors,
        year: paper.year,
        publishedAt: paper.publishedAt,
        venue: paper.venue,
        isPreprint: paper.isPreprint,
        openAccessLicense: paper.openAccessLicense,
        domain: paper.domain,
        field: paper.field,
        fieldId: paper.fieldId,
        topics: paper.topics,
        citations: paper.citations,
        trendScore,
        sourceUrl: paper.sourceUrl,
        pdfUrl: paper.pdfUrl,
        status: finalStatus,
        createdAt: serverTimestamp(),
      });

      // Write Animated Reel doc
      await setDoc(doc(db, "reels", paper.doiSlug), {
        paperId: paper.doiSlug,
        title: paper.title,
        domain: paper.domain,
        field: paper.field,
        topics: paper.topics,
        hookLine: reelData.hookLine,
        totalDurationSec: reelData.totalDurationSec || 210,
        chapters: reelData.chapters || [],
        scenes: reelData.scenes || [],
        summaries: reelData.summaries || {},
        glossary: reelData.glossary || [],
        bibtex: reelData.bibtex || "",
        factCheckScore: reelData.factCheckScore,
        warnings: reelData.warnings,
        status: finalStatus,
        flaggedCount: 0,
        viewCount: 0,
        publishedAt: serverTimestamp(),
      });

      publishedCount++;

      await setDoc(
        configRef,
        {
          nextFieldIndex,
          totalFieldsTracked: allFields.length,
          lastCrawlAt: serverTimestamp(),
        },
        { merge: true }
      );
      
      console.log(`Saved "${paper.title}" -> status: ${finalStatus} (score: ${reelData.factCheckScore})`);

      // Cooldown between papers for Gemini Free Tier
      if (i < PAPERS_PER_RUN - 1) await sleep(20000);
    } catch (err) {
      console.error(`Failed on field ${field.name}:`, err.message || err);
    }
  }

  // Persist round-robin pointer so the next run covers the next fields
  await setDoc(
    configRef,
    {
      nextFieldIndex,
      totalFieldsTracked: allFields.length,
      lastCrawlAt: serverTimestamp(),
      lastPublishedCount: publishedCount,
    },
    { merge: true }
  );

  console.log(`\nRun complete. Published ${publishedCount} reels. Next field index: ${nextFieldIndex}/${allFields.length}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal bot error:", err);
  process.exit(1);
});
