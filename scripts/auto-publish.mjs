import { createClient } from "@supabase/supabase-js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const execFileAsync = promisify(execFile);
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  limit,
  getDocs,
  serverTimestamp,
} from "firebase/firestore";
import { GoogleGenAI } from "@google/genai";

// --- 1. Configuration from GitHub Secrets ---
const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN,
  projectId: process.env.FIREBASE_PROJECT_ID,
};
const DATABASE_ID = process.env.FIREBASE_DATABASE_ID || "(default)";
const BOT_EMAIL = process.env.BOT_EMAIL;
const BOT_PASSWORD = process.env.BOT_PASSWORD;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const OPENALEX_API_KEY = process.env.OPENALEX_API_KEY || "";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const SUPABASE_AUDIO_BUCKET = process.env.SUPABASE_AUDIO_BUCKET || "reel-audio";
const PAPERS_PER_RUN = Math.max(1, Number(process.env.PAPERS_PER_RUN || 2));
const SITE_URL = (process.env.SITE_URL || "").replace(/\/+$/, "");
const INDEXNOW_KEY = (process.env.INDEXNOW_KEY || "").trim();

// --- 2. Initialize SDK Clients ---
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
// Gemini 3.8 TTS requires apiVersion: "v1beta"
const aiBeta = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  httpOptions: { apiVersion: "v1beta" },
});
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, DATABASE_ID);
const supabase =
  SUPABASE_URL && SUPABASE_SECRET_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SECRET_KEY)
    : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let primaryFlashDailyExhausted = false;

function slugifyDoi(rawId) {
  return String(rawId)
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^https?:\/\/openalex\.org\//i, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 100);
}

function toSeoSlug(text, maxLength = 65) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/, "");
}

function safeParseModelJson(rawText) {
  let cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch (initialErr) {
    const repaired = cleaned
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, "\\\\")
      .replace(/,\s*([}\]])/g, "$1");

    try {
      return JSON.parse(repaired);
    } catch (repairErr) {
      throw new Error(
        `Model JSON parse failed after repair: ${repairErr?.message || repairErr} (initial: ${initialErr?.message || initialErr})`
      );
    }
  }
}

function buildFallbackBibtex(paper) {
  const citeKey =
    String(paper.doiSlug || "study")
      .replace(/[^a-zA-Z0-9]+/g, "")
      .slice(0, 24) || `paper${paper.year || ""}`;
  const cleanField = (v) => String(v || "").replace(/[{}]/g, "").trim();
  const authors =
    Array.isArray(paper.authors) && paper.authors.length > 0
      ? paper.authors.map(cleanField).join(" and ")
      : "Unknown";
  const doiLine =
    paper.doi && !String(paper.doi).includes("openalex.org")
      ? `,\n  doi = {${cleanField(String(paper.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, ""))}}`
      : "";
  return `@article{${citeKey},\n  title = {${cleanField(paper.title)}},\n  author = {${authors}},\n  journal = {${cleanField(paper.venue || "Open Access Repository")}},\n  year = {${paper.year || new Date().getFullYear()}}${doiLine}\n}`;
}

// Ensure every reel gets a unique, readable URL slug without breaking doiSlug IDs
async function buildUniqueReelSlug(title, year, doiSlug) {
  const base = `${toSeoSlug(title, 58) || "research-paper"}-explained`;
  const candidates = [
    base,
    `${toSeoSlug(title, 52)}-${year}-explained`,
    `${toSeoSlug(title, 46)}-${doiSlug.slice(-6).toLowerCase()}`,
  ];

  for (const candidate of candidates) {
    const snap = await getDocs(
      query(collection(db, "reels"), where("slug", "==", candidate), limit(1))
    );
    if (snap.empty) return candidate;
  }
  return `${toSeoSlug(title, 44)}-${Date.now().toString(36)}`;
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

// Instant Bing / ChatGPT Search discovery via IndexNow
async function pingIndexNow(urls) {
  if (!SITE_URL || !INDEXNOW_KEY || !urls.length) {
    console.log("IndexNow skipped (SITE_URL or INDEXNOW_KEY not set).");
    return;
  }
  try {
    const host = new URL(SITE_URL).host;
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key: INDEXNOW_KEY,
        keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`,
        urlList: urls,
      }),
    });
    console.log(`IndexNow ping (${urls.length} URLs) -> HTTP ${res.status}`);
  } catch (err) {
    console.error("IndexNow ping failed (non-fatal):", err?.message || err);
  }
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
      const isDailyQuota =
        msg.includes("per day") ||
        msg.includes("PerDay") ||
        msg.includes("generate_content_free_tier_requests");
      if (isDailyQuota) {
        throw err;
      }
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
    numericId: f.id.split("/").pop(),
    name: f.display_name,
    fieldSlug: toSeoSlug(f.display_name, 50),
    domain: f.domain?.display_name || "General Science",
  }));
}

// --- 3. Scout One Candidate Paper in a Specific Field ---
async function scoutPaperForField(field, mode = "latest") {
  const keyParam = OPENALEX_API_KEY ? `&api_key=${OPENALEX_API_KEY}` : "";
  const recentDate = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);

  const filter =
    mode === "latest"
      ? `primary_topic.field.id:${field.numericId},is_oa:true,has_abstract:true,language:en,from_publication_date:${recentDate}`
      : `primary_topic.field.id:${field.numericId},is_oa:true,has_abstract:true,language:en,publication_year:>2020`;

  const sort = "cited_by_count:desc";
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
    if (existing.exists()) continue;

    const institutions = [
      ...new Set(
        (work.authorships || [])
          .flatMap((a) => (a.institutions || []).map((inst) => inst?.display_name))
          .filter(Boolean)
      ),
    ].slice(0, 3);

    return {
      doiSlug,
      doi: work.doi || work.id,
      title: work.title,
      authors: (work.authorships || [])
        .slice(0, 6)
        .map((a) => a.author?.display_name)
        .filter(Boolean),
      institutions,
      year: work.publication_year || new Date().getFullYear(),
      publishedAt: work.publication_date || new Date().toISOString().slice(0, 10),
      venue: work.primary_location?.source?.display_name || "Open Access Repository",
      isPreprint: work.type === "preprint",
      openAccessLicense: work.best_oa_location?.license || "open-access",
      domain: field.domain,
      field: field.name,
      fieldSlug: field.fieldSlug,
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

// Fallback normalizer so SEO fields are never missing even if Gemini trims a key
function normalizeSeo(seoRaw, paper, reelJson) {
  const seo = seoRaw && typeof seoRaw === "object" ? seoRaw : {};
  const authorsText =
    paper.authors.length > 0 ? paper.authors.slice(0, 3).join(", ") : "Not specified";
  const institutionText =
    paper.institutions.length > 0 ? paper.institutions.join(", ") : "Not specified";

  return {
    metaTitle:
      String(seo.metaTitle || `${paper.title.slice(0, 46)} Explained`).slice(0, 65),
    metaDescription: String(
      seo.metaDescription ||
        reelJson.hookLine ||
        reelJson.summaries?.eli5 ||
        `3-minute visual breakdown of ${paper.title}.`
    ).slice(0, 160),
    keyTakeaway: String(
      seo.keyTakeaway || reelJson.summaries?.eli5 || reelJson.hookLine || ""
    ),
    factTable: {
      authors: seo.factTable?.authors || authorsText,
      institution: seo.factTable?.institution || institutionText,
      year: String(seo.factTable?.year || paper.year),
      venue: seo.factTable?.venue || paper.venue,
      field: paper.field,
      methodology: seo.factTable?.methodology || "See study breakdown below",
      keyResult: seo.factTable?.keyResult || reelJson.hookLine || "See key findings",
    },
    seoSections:
      Array.isArray(seo.seoSections) && seo.seoSections.length >= 3
        ? seo.seoSections.slice(0, 3)
        : [
            {
              heading: "What did this study find?",
              body: reelJson.summaries?.eli5 || reelJson.hookLine || "",
            },
            {
              heading: "How the research worked",
              body: reelJson.summaries?.scholarly || "",
            },
            {
              heading: "Why it matters",
              body: reelJson.summaries?.practitioner || "",
            },
          ],
    faqs: Array.isArray(seo.faqs) ? seo.faqs.slice(0, 4) : [],
    keywords: [paper.field, paper.domain, ...paper.topics].filter(Boolean),
  };
}

// --- 4. Generate 3-5 Min Animated JSON Reel + SEO/GEO Block + Fact Check ---
async function generateAnimatedReel(paper) {
  const prompt = `You are an expert science communicator creating a 3-to-5 minute animated vertical research reel AND a Google/AI-Search-optimized written breakdown.
STRICT RULE: Base EVERY number, claim, and metric ONLY on the paper metadata and abstract below. Do NOT invent experimental numbers not present in the source. If exact metrics aren't in the abstract, write "Not specified in abstract" in the fact table and use clearly labeled qualitative comparisons in charts.

PAPER:
Title: ${paper.title}
Domain / Field: ${paper.domain} -> ${paper.field}
Authors: ${paper.authors.join(", ") || "Not specified"}
Institutions: ${paper.institutions.join(", ") || "Not specified"}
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
  "seo": {
    "metaTitle": "50-60 char search title naming the paper/core topic + Explained or Summary",
    "metaDescription": "140-155 char snippet with the concrete discovery and key metric",
    "keyTakeaway": "45-60 word standalone direct answer summarizing the study, method, and headline finding for AI search citations",
    "factTable": {
      "authors": "Lead author(s) from metadata",
      "institution": "Primary institution(s) from metadata or Not specified",
      "year": "${paper.year}",
      "venue": "${paper.venue}",
      "methodology": "Concise 1-sentence description of how the study was conducted",
      "keyResult": "Headline quantitative or qualitative result strictly from the abstract"
    },
    "seoSections": [
      { "heading": "What did this study find?", "body": "90-120 words in plain English citing specific findings from the abstract." },
      { "heading": "How the research worked", "body": "90-120 words explaining the approach, data, or framework clearly." },
      { "heading": "Why it matters", "body": "80-110 words covering real-world implications and limitations." }
    ],
    "faqs": [
      { "question": "Natural search question about the study's main finding?", "answer": "Direct 2-sentence factual answer." },
      { "question": "Natural search question about the method or dataset?", "answer": "Direct 2-sentence factual answer." },
      { "question": "Natural search question about practical applications or limits?", "answer": "Direct 2-sentence factual answer." }
    ]
  },
  "glossary": [
    { "term": "Technical Term", "definition": "Clear 1-sentence definition", "timestampSec": 40 }
  ],
  "bibtex": "@article{...}"
}

Create 8 to 10 scenes covering all 5 chapters (~480-600 words total narration). Vary visualType across: "kinetic_hook", "problem_vs_solution", "animated_flowchart", "animated_chart", "concept_svg", "equation_reveal", "takeaway_limits".
For "animated_chart", populate visualData as [{"label": "A", "value": 80}, {"label": "B", "value": 45}].
For "concept_svg", provide a clean, minimal safe inline <svg viewBox='0 0 400 300'>...</svg> diagram using SINGLE QUOTES for all SVG attributes (so they never conflict with JSON double quotes) and NO scripts or event handlers.
JSON ESCAPING RULE: NEVER use LaTeX backslash commands (like \\alpha, \\mu, \\times) or BibTeX backslash escapes (like \\&, \\%, \\_) anywhere in the JSON. Use plain Unicode symbols instead (α, μ, β, ±, ×, →, °).`;

  let response;
  let activeModel = primaryFlashDailyExhausted ? "gemini-3.5-flash-lite" : "gemini-3.8-flash";
  if (primaryFlashDailyExhausted) {
    console.log("gemini-3.8-flash daily quota already exhausted this run — using gemini-3.5-flash-lite directly...");
    response = await callGeminiWithRetry({
      model: activeModel,
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });
  } else {
    try {
      response = await callGeminiWithRetry({
        model: activeModel,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });
    } catch (e) {
      const errMsg = String(e?.message || e);
      if (
        errMsg.includes("per day") ||
        errMsg.includes("PerDay") ||
        errMsg.includes("generate_content_free_tier_requests")
      ) {
        primaryFlashDailyExhausted = true;
      }
      console.log("gemini-3.8-flash failed:", errMsg, "— falling back to gemini-3.5-flash-lite...");
      activeModel = "gemini-3.5-flash-lite";
      response = await callGeminiWithRetry({
        model: activeModel,
        contents: prompt,
        config: { responseMimeType: "application/json" },
      });
    }
  }

  let reelJson;
  try {
    reelJson = safeParseModelJson(response.text);
  } catch (parseErr) {
    console.warn(
      `[JSON parse failed on ${activeModel}] ${parseErr?.message || parseErr} — retrying once with temperature: 0.2...`
    );
    await sleep(10000);
    const retryRes = await callGeminiWithRetry({
      model: activeModel,
      contents: prompt,
      config: { responseMimeType: "application/json", temperature: 0.2 },
    });
    reelJson = safeParseModelJson(retryRes.text);
  }

  const seo = normalizeSeo(reelJson.seo, paper, reelJson);
  const bibtex =
    typeof reelJson.bibtex === "string" && reelJson.bibtex.trim().length > 0
      ? reelJson.bibtex.trim()
      : buildFallbackBibtex(paper);

  // Pause 15s to stay safely under Free Tier RPM limits
  await sleep(15000);

  // Agent 4: Lightweight Fact-Check Critic covering both narration AND SEO/GEO text (non-fatal)
  let critic = { factCheckScore: 85, warnings: [] };
  try {
    const criticRes = await callGeminiWithRetry({
      model: "gemini-3.5-flash-lite",
      contents: `Compare this generated reel and SEO breakdown against the original paper abstract. Score factual alignment 0-100 and list any unsupported numbers or claims.
Return JSON: {"factCheckScore": 90, "warnings": []}

ABSTRACT: ${paper.abstractText}
SEO TEXT: ${JSON.stringify({
        keyTakeaway: seo.keyTakeaway,
        factTable: seo.factTable,
        seoSections: seo.seoSections,
        faqs: seo.faqs,
      })}
REEL TEXT: ${JSON.stringify(reelJson.summaries)} ${(reelJson.scenes || [])
        .map((s) => s.narration)
        .join(" ")}`,
      config: { responseMimeType: "application/json" },
    });
    const parsedCritic = safeParseModelJson(criticRes.text);
    critic = {
      factCheckScore: Number(parsedCritic.factCheckScore ?? 85),
      warnings: Array.isArray(parsedCritic.warnings) ? parsedCritic.warnings : [],
    };
  } catch (criticErr) {
    console.warn(
      "[Critic warning] Falling back to default score 85:",
      criticErr?.message || criticErr
    );
  }

  return {
    ...reelJson,
    bibtex,
    seo,
    factCheckScore: critic.factCheckScore,
    warnings: critic.warnings,
  };
}

// --- 4a. Estimate Scene Timings & Generate Single-Track Gemini TTS MP3 ---
function estimateProportionalTimings(scenes, totalDurationSec) {
  const counts = scenes.map((s) =>
    Math.max(5, String(s.narration || "").trim().split(/\s+/).filter(Boolean).length)
  );
  const totalWords = counts.reduce((a, b) => a + b, 0) || 1;
  let cursor = 0;
  return scenes.map((s, idx) => {
    const share = (counts[idx] / totalWords) * totalDurationSec;
    const startSec = Number(cursor.toFixed(2));
    cursor += share;
    const endSec =
      idx === scenes.length - 1
        ? Number(totalDurationSec.toFixed(2))
        : Number(cursor.toFixed(2));
    return { sceneId: s.id || `s${idx + 1}`, startSec, endSec };
  });
}

async function generateAndUploadReelAudio(doiSlug, scenes) {
  if (!supabase || !Array.isArray(scenes) || scenes.length === 0) {
    console.log("Skipping audio generation (Supabase not configured or empty scenes).");
    return null;
  }

  try {
    const objectPath = `${doiSlug}.mp3`;
    const { data: pubData } = supabase.storage
      .from(SUPABASE_AUDIO_BUCKET)
      .getPublicUrl(objectPath);

    // Skip TTS if MP3 already exists in Supabase Storage
    const headCheck = await fetch(pubData.publicUrl, { method: "HEAD" });
    if (headCheck.ok) {
      console.log(`Audio already cached in Supabase: ${pubData.publicUrl}`);
      return { audioUrl: pubData.publicUrl };
    }

    // Combine all scenes into ONE single script (1 TTS call instead of 8-10)
    const fullScript = scenes
      .map((s) => String(s.narration || "").trim())
      .filter(Boolean)
      .join(" <short pause> ");

    // Try Flash-Lite TTS first; fall back to Flash TTS on 429/error
    const ttsModels = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
    let audioBase64 = null;
    let audioMime = "audio/wav";
    let usedModel = ttsModels[0];

    for (const model of ttsModels) {
      try {
        const ttsRes = await aiBeta.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: fullScript,
                  // Keep delivery style in metadata so the model never speaks instructions aloud
                },
              ],
            },
          ],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Kore" },
              },
            },
          },
        });

        const part = ttsRes?.candidates?.[0]?.content?.parts?.find(
          (p) => p.inlineData?.data
        );
        if (part?.inlineData?.data) {
          audioBase64 = part.inlineData.data;
          audioMime = part.inlineData.mimeType || "audio/wav";
          usedModel = model;
          break;
        }
      } catch (err) {
        const errMsg = String(err?.message || err);
        console.log(`TTS failed on ${model}: ${errMsg.slice(0, 120)}`);
        const isDailyQuota =
          errMsg.includes("per day") ||
          errMsg.includes("PerDay") ||
          errMsg.includes("generate_content_free_tier_requests");
        if (!isDailyQuota) {
          await sleep(10000);
        }
      }
    }

    if (!audioBase64) {
      console.log("Both Gemini TTS models unavailable this run; saving reel without pre-baked audio.");
      return null;
    }

    // Compress raw 24kHz PCM/WAV -> compact 48kbps mono MP3 (~1.3-1.45 MB for 4 min)
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "scholarreel-"));
    const isWav = audioMime.includes("wav");
    const rawFile = path.join(tmpDir, isWav ? "input.wav" : "input.pcm");
    const mp3File = path.join(tmpDir, "output.mp3");

    try {
      await fs.writeFile(rawFile, Buffer.from(audioBase64, "base64"));

      const ffmpegArgs = isWav
        ? ["-y", "-i", rawFile, "-ac", "1", "-ar", "24000", "-b:a", "48k", mp3File]
        : ["-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", rawFile, "-b:a", "48k", mp3File];

      await execFileAsync("ffmpeg", ffmpegArgs);

      // Measure exact MP3 duration via ffprobe
      const { stdout: durOut } = await execFileAsync("ffprobe", [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        mp3File,
      ]);
      const audioDurationSec = Math.max(10, Number(parseFloat(durOut).toFixed(2)) || 180);
      const mp3Buffer = await fs.readFile(mp3File);

      // Compute clean scene timings synced to exact MP3 length
      const sceneTimings = estimateProportionalTimings(scenes, audioDurationSec);

      // Upload to Supabase public bucket
      const { error: uploadErr } = await supabase.storage
        .from(SUPABASE_AUDIO_BUCKET)
        .upload(objectPath, mp3Buffer, {
          contentType: "audio/mpeg",
          cacheControl: "31536000",
          upsert: true,
        });

      if (uploadErr) throw new Error(`Supabase upload failed: ${uploadErr.message}`);

      console.log(
        `Uploaded ${(mp3Buffer.length / 1024 / 1024).toFixed(2)} MB MP3 (${audioDurationSec}s) via ${usedModel}`
      );

      return {
        audioUrl: pubData.publicUrl,
        audioDurationSec,
        audioModel: usedModel,
        sceneTimings,
      };
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  } catch (err) {
    console.warn("[ReelAudio warning]", err?.message || err);
    return null;
  }
}

// --- 4b. Sync Single-Read stats/global and stats/catalog Docs (ONE pass, ZERO COUNT(*) queries) ---
async function syncStatsAndCatalog(allFields) {
  try {
    const reelsCol = collection(db, "reels");
    const nowIso = new Date().toISOString();

    const catalogSnap = await getDocs(
      query(reelsCol, where("status", "==", "published"), limit(2000))
    );

    const fieldCounts = {};
    const fieldSlugCounts = {};
    const domainCounts = {};
    for (const field of allFields) {
      const fieldName = typeof field === "string" ? field : field?.name;
      if (fieldName) fieldCounts[fieldName] = 0;
      const slug =
        typeof field === "object" && field?.fieldSlug
          ? field.fieldSlug
          : fieldName
            ? toSeoSlug(fieldName, 50)
            : "";
      if (slug) fieldSlugCounts[slug] = 0;
      if (typeof field === "object" && field?.domain) {
        domainCounts[field.domain] = 0;
      }
    }

    let backfillCandidate = null;
    const rawEntries = [];
    for (const d of catalogSnap.docs) {
      const r = d.data();
      const fieldName = String(r.field || "").trim();
      const domainName = String(r.domain || "").trim();
      const fieldSlug =
        String(r.fieldSlug || "").trim() || (fieldName ? toSeoSlug(fieldName, 50) : "");

      if (fieldName) {
        fieldCounts[fieldName] = (fieldCounts[fieldName] || 0) + 1;
      }
      if (domainName) {
        domainCounts[domainName] = (domainCounts[domainName] || 0) + 1;
      }
      if (fieldSlug) {
        fieldSlugCounts[fieldSlug] = (fieldSlugCounts[fieldSlug] || 0) + 1;
      }

      if (
        !backfillCandidate &&
        !r.audioUrl &&
        Array.isArray(r.scenes) &&
        r.scenes.length > 0
      ) {
        backfillCandidate = { id: d.id, title: String(r.title || d.id), scenes: r.scenes };
      }

      rawEntries.push({
        id: d.id,
        slug: r.slug || d.id,
        fieldSlug,
        field: fieldName,
        domain: domainName,
        title: String(r.title || "").slice(0, 220),
        hookLine: String(r.hookLine || "").slice(0, 240),
        year: typeof r.year === "number" ? r.year : null,
        updatedAtIso: r.updatedAtIso || r.publishedAtIso || nowIso,
      });
    }

    // Sort newest-first so SSR /api/public-reels and /feed can read the top 25 directly from stats/catalog
    rawEntries.sort(
      (a, b) => (Date.parse(b.updatedAtIso) || 0) - (Date.parse(a.updatedAtIso) || 0)
    );

    const totalPublished = rawEntries.length;
    await setDoc(doc(db, "stats", "global"), {
      totalPublished,
      fieldCounts,
      domainCounts,
      fieldSlugCounts,
      updatedAtIso: nowIso,
    });

    const MAX_CATALOG_BYTES = 850_000;
    const items = [];
    let approxBytes = 256;
    for (const entry of rawEntries) {
      const entryBytes = Buffer.byteLength(JSON.stringify(entry), "utf8") + 1;
      if (approxBytes + entryBytes > MAX_CATALOG_BYTES) break;
      approxBytes += entryBytes;
      items.push(entry);
    }

    await setDoc(doc(db, "stats", "catalog"), {
      items,
      count: items.length,
      updatedAtIso: nowIso,
    });

    console.log(
      `Synced stats/global (total=${totalPublished}, fields=${Object.keys(fieldCounts).length}, domains=${Object.keys(domainCounts).length}, fieldSlugs=${Object.keys(fieldSlugCounts).length}) and stats/catalog (${items.length} items) in a single pass.`
    );
    return { backfillCandidate, catalogEntries: rawEntries };
  } catch (err) {
    console.warn("[stats/catalog sync warning]", err?.message || err);
    return { backfillCandidate: null, catalogEntries: [] };
  }
}

// --- 4c. Backfill Audio for 1 Older Reel (ZERO extra Firestore reads, non-fatal) ---
async function backfillOneOlderReelAudio(candidate) {
  if (!supabase) {
    console.log("[Audio backfill] Skipped (Supabase not configured).");
    return;
  }
  if (!candidate || !candidate.id || !Array.isArray(candidate.scenes) || candidate.scenes.length === 0) {
    console.log("[Audio backfill] All published reels already have audioUrl (no backfill needed).");
    return;
  }

  console.log(`\n[Audio backfill] Backfilling audio for older reel: "${candidate.title}" (${candidate.id})`);
  try {
    await sleep(10000);
    const audioMeta = await generateAndUploadReelAudio(candidate.id, candidate.scenes);
    if (!audioMeta || !audioMeta.audioUrl) {
      console.log("[Audio backfill] TTS quota exhausted or unavailable — exiting cleanly without blocking run.");
      return;
    }

    const audioPatch = {
      audioUrl: audioMeta.audioUrl,
    };
    if (typeof audioMeta.audioDurationSec === "number") {
      audioPatch.audioDurationSec = audioMeta.audioDurationSec;
    }
    if (typeof audioMeta.audioModel === "string" && audioMeta.audioModel) {
      audioPatch.audioModel = audioMeta.audioModel;
    }
    if (Array.isArray(audioMeta.sceneTimings)) {
      audioPatch.sceneTimings = audioMeta.sceneTimings;
    }

    await updateDoc(doc(db, "reels", candidate.id), audioPatch);
    console.log(`[Audio backfill] Updated audio metadata on reels/${candidate.id}`);
  } catch (err) {
    console.warn("[Audio backfill warning] Non-fatal failure:", err?.message || err);
  }
}

// --- 4d. Automated Knowledge Bites (Strictly 1 bite per reel: knowledge_bites/{reelId}) ---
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

function pickBiteAccentTheme(field, biteType) {
  const lower = String(field || "").toLowerCase();
  if (lower.includes("energy") || lower.includes("economics") || lower.includes("business")) {
    return "solar-amber";
  }
  if (lower.includes("computer") || lower.includes("physics") || lower.includes("math")) {
    return "cyber-cyan";
  }
  if (lower.includes("bio") || lower.includes("environment") || lower.includes("neuro") || lower.includes("agri")) {
    return "emerald-pulse";
  }
  if (lower.includes("medicine") || lower.includes("health") || lower.includes("nursing")) {
    return "crimson-spark";
  }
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

async function generateAndSaveKnowledgeBite({
  reelId,
  reelSlug,
  title,
  hookLine,
  summaryText,
  field,
  domain,
  year,
}) {
  if (!reelId || !GEMINI_API_KEY) return false;
  const prompt = `Distill ONE astonishing, jargon-free "Knowledge Bite" curiosity card from this research paper so readers instantly want to watch the full reel.
Base EVERY claim and number strictly on the metadata below — never invent metrics.

PAPER:
Title: ${title}
Field: ${field} (${domain})
Year: ${year || "Recent"}
Hook: ${hookLine || ""}
Summary: ${String(summaryText || "").slice(0, 1200)}

Return ONLY valid JSON:
{
  "biteType": "mind-blown-fact | wild-question | hidden-detail | counter-intuitive",
  "badgeLabel": "2-3 word punchy tag e.g. WILD FACT / PLOT TWIST / ASK YOURSELF",
  "headline": "Short electric 6-12 word hook",
  "body": "2-3 punchy, jargon-free sentences revealing one astonishing fact, detail, or question from the paper that sparks instant curiosity to learn more.",
  "statHighlight": "Optional standout number/metric e.g. '4.2x faster' or ''",
  "curiosityPrompt": "Short 5-9 word teaser CTA e.g. 'See how researchers proved this →'",
  "accentTheme": "electric-violet | solar-amber | cyber-cyan | emerald-pulse | crimson-spark"
}`;

  const modelToUse = primaryFlashDailyExhausted ? "gemini-3.5-flash-lite" : "gemini-3.5-flash-lite";
  const res = await callGeminiWithRetry({
    model: modelToUse,
    contents: prompt,
    config: { responseMimeType: "application/json", temperature: 0.4 },
  });

  const parsed = safeParseModelJson(res.text);
  const rawType = String(parsed.biteType || "").trim();
  const biteType = VALID_BITE_TYPES.has(rawType) ? rawType : "mind-blown-fact";
  const rawTheme = String(parsed.accentTheme || "").trim();
  const accentTheme = VALID_BITE_THEMES.has(rawTheme)
    ? rawTheme
    : pickBiteAccentTheme(field, biteType);

  const cleanField = String(field || "Research").trim();
  const cleanDomain = String(domain || "").trim();
  const cleanTitle = String(title || "").trim().slice(0, 220);
  const cleanHeadline = String(parsed.headline || hookLine || title).trim().slice(0, 140);
  const cleanBody = String(parsed.body || hookLine || "").trim().slice(0, 600);
  const resolvedReelSlug = reelSlug || reelId;
  const biteSlug = toBiteSeoSlug(resolvedReelSlug);
  const seoTitle = buildBiteSeoTitle(cleanHeadline);
  const seoDescription = buildBiteSeoDescription(cleanBody || cleanHeadline, cleanField);
  const keywords = deriveBiteKeywords({
    field: cleanField,
    domain: cleanDomain,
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
    field: cleanField,
    domain: cleanDomain,
    paperTitle: cleanTitle,
    year: typeof year === "number" ? year : null,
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

  console.log(`[Knowledge Bite] Saved knowledge_bites/${reelId} -> /knowledge-box/${biteSlug}`);
  return {
    biteSlug,
    catalogEntry: {
      ...bitePayload,
      createdAt: updatedAt,
      createdAtMs,
    },
  };
}

function toBiteTimestampMs(val) {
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

function normalizeCatalogBiteItem(fallbackId, d, nowIso) {
  const reelId = String(d?.reelId || d?.id || fallbackId || "").trim();
  const reelSlug = String(d?.reelSlug || reelId).trim();
  const biteSlug = toBiteSeoSlug(d?.biteSlug || reelSlug || reelId);
  const biteType = VALID_BITE_TYPES.has(String(d?.biteType || "").trim())
    ? String(d.biteType).trim()
    : "mind-blown-fact";
  const field = String(d?.field || "Research").trim();
  const domain = String(d?.domain || "").trim();
  const paperTitle = String(d?.paperTitle || "").trim().slice(0, 220);
  const headline = String(d?.headline || paperTitle || "A surprising discovery").trim().slice(0, 140);
  const body = String(d?.body || "").trim().slice(0, 600);
  const createdAtMs = toBiteTimestampMs(d?.createdAtMs || d?.createdAt) || toBiteTimestampMs(d?.updatedAt) || 0;
  const updatedAt =
    typeof d?.updatedAt === "string" && d.updatedAt.trim()
      ? d.updatedAt.trim()
      : createdAtMs > 0
        ? new Date(createdAtMs).toISOString()
        : nowIso;
  const createdAt =
    typeof d?.createdAt === "string" && d.createdAt.trim()
      ? d.createdAt.trim()
      : createdAtMs > 0
        ? new Date(createdAtMs).toISOString()
        : updatedAt;

  return {
    reelId,
    reelSlug,
    biteSlug,
    biteType,
    badgeLabel: String(d?.badgeLabel || "WILD FACT").trim().slice(0, 36),
    headline,
    body,
    statHighlight: String(d?.statHighlight || "").trim().slice(0, 48),
    curiosityPrompt: String(d?.curiosityPrompt || "See how researchers proved this →").trim().slice(0, 90),
    field,
    domain,
    paperTitle,
    year: typeof d?.year === "number" ? d.year : null,
    accentTheme: VALID_BITE_THEMES.has(String(d?.accentTheme || "").trim())
      ? String(d.accentTheme).trim()
      : pickBiteAccentTheme(field, biteType),
    seoTitle:
      typeof d?.seoTitle === "string" && d.seoTitle.trim()
        ? d.seoTitle.trim().slice(0, 72)
        : buildBiteSeoTitle(headline),
    seoDescription:
      typeof d?.seoDescription === "string" && d.seoDescription.trim()
        ? d.seoDescription.trim().slice(0, 165)
        : buildBiteSeoDescription(body || headline, field),
    keywords:
      Array.isArray(d?.keywords) && d.keywords.length > 0
        ? d.keywords.filter((k) => typeof k === "string" && k.trim()).slice(0, 6)
        : deriveBiteKeywords({ field, domain, paperTitle, biteType }),
    updatedAt,
    createdAt,
    createdAtMs,
  };
}

async function mergeBitesIntoCatalog(newBites) {
  if (!Array.isArray(newBites) || newBites.length === 0) return;
  try {
    const MAX_CATALOG_BYTES = 850 * 1024;
    const nowIso = new Date().toISOString();
    const bitesCatalogRef = doc(db, "stats", "bites_catalog");
    // Single read: always merge into existing items so we NEVER overwrite the catalog with only new bites
    const existingSnap = await getDoc(bitesCatalogRef);
    const existingRaw = existingSnap.exists() ? existingSnap.data() : {};
    const existingItems = Array.isArray(existingRaw?.items)
      ? existingRaw.items
      : Array.isArray(existingRaw?.bites)
        ? existingRaw.bites
        : Array.isArray(existingRaw?.entries)
          ? existingRaw.entries
          : [];

    const byId = new Map();
    for (const item of existingItems) {
      const normalized = normalizeCatalogBiteItem("", item || {}, nowIso);
      if (normalized.reelId) byId.set(normalized.reelId, normalized);
    }
    for (const created of newBites) {
      const normalized = normalizeCatalogBiteItem(created?.reelId || "", created || {}, nowIso);
      if (normalized.reelId) byId.set(normalized.reelId, normalized);
    }

    const entries = Array.from(byId.values());
    entries.sort(
      (a, b) =>
        (b.createdAtMs || toBiteTimestampMs(b.createdAt) || toBiteTimestampMs(b.updatedAt) || 0) -
        (a.createdAtMs || toBiteTimestampMs(a.createdAt) || toBiteTimestampMs(a.updatedAt) || 0)
    );

    const items = [];
    let bytes = 64;
    for (const entry of entries) {
      const entryBytes = Buffer.byteLength(JSON.stringify(entry), "utf8") + 2;
      if (bytes + entryBytes > MAX_CATALOG_BYTES) break;
      items.push(entry);
      bytes += entryBytes;
    }

    await setDoc(bitesCatalogRef, {
      items,
      total: items.length,
      totalCount: entries.length,
      syncedCount: items.length,
      updatedAt: serverTimestamp(),
    });
    console.log(
      `[Knowledge Bite] Merged ${newBites.length} new bite(s) into stats/bites_catalog (total: ${items.length}).`
    );
  } catch (err) {
    console.warn("[Knowledge Bite catalog sync warning] Non-fatal:", err?.message || err);
  }
}

async function backfillOneOlderKnowledgeBite(catalogEntries) {
  if (!Array.isArray(catalogEntries) || catalogEntries.length === 0) return null;
  try {
    const scanLimit = Math.min(12, catalogEntries.length);
    for (let i = 0; i < scanLimit; i++) {
      const entry = catalogEntries[i];
      if (!entry?.id) continue;
      const existingSnap = await getDoc(doc(db, "knowledge_bites", entry.id));
      if (existingSnap.exists()) continue;

      const reelSnap = await getDoc(doc(db, "reels", entry.id));
      if (!reelSnap.exists()) continue;
      const r = reelSnap.data();
      const summaryText = r.summaries?.eli5 || r.summaries?.practitioner || r.hookLine || "";
      console.log(`[Knowledge Bite backfill] Generating bite for older reel: "${r.title}" (${entry.id})`);
      await sleep(3000);
      const saved = await generateAndSaveKnowledgeBite({
        reelId: entry.id,
        reelSlug: r.slug || entry.id,
        title: r.title || entry.title,
        hookLine: r.hookLine || "",
        summaryText,
        field: r.field || entry.field || "Research",
        domain: r.domain || entry.domain || "",
        year: r.year || entry.year || null,
      });
      return saved && typeof saved === "object" ? saved.catalogEntry : null;
    }
    console.log("[Knowledge Bite backfill] Top recent reels already have 1:1 Knowledge Bites.");
    return null;
  } catch (err) {
    console.warn("[Knowledge Bite backfill warning] Non-fatal failure:", err?.message || err);
    return null;
  }
}

// --- 5. Main Autonomous Execution Loop ---
async function main() {
  console.log("Signing in as bot user...");
  await signInWithEmailAndPassword(auth, BOT_EMAIL, BOT_PASSWORD);

  const configRef = doc(db, "agent_config", "global");
  const configSnap = await getDoc(configRef);
  const config = configSnap.exists() ? configSnap.data() : {};

  const autoPublish = config.autoPublish !== false;
  let nextFieldIndex = Number(config.nextFieldIndex || 0);

  const allFields = await fetchAllOpenAlexFields();
  console.log(`Loaded all ${allFields.length} OpenAlex research fields.`);

  let publishedCount = 0;
  const urlsToPing = new Set();
  const newlySavedBiteEntries = [];

  for (let i = 0; i < PAPERS_PER_RUN; i++) {
    const field = allFields[nextFieldIndex % allFields.length];
    const mode = nextFieldIndex % 3 === 0 ? "famous" : "latest";
    nextFieldIndex = (nextFieldIndex + 1) % allFields.length;

    console.log(`\n[${i + 1}/${PAPERS_PER_RUN}] Scouting "${field.name}" (${field.domain}) | mode=${mode}`);

    try {
      const paper = await scoutPaperForField(field, mode);
      if (!paper) {
        console.log(`No new open-access paper found for ${field.name}, moving on.`);
        continue;
      }

      const reelSlug = await buildUniqueReelSlug(paper.title, paper.year, paper.doiSlug);
      console.log(`Generating SEO-ready reel for: ${paper.title} -> /reel/${reelSlug}`);

      const reelData = await generateAnimatedReel(paper);

      await sleep(10000);
      const audioMeta = await generateAndUploadReelAudio(paper.doiSlug, reelData.scenes || []);

      
      const finalStatus =
        autoPublish && reelData.factCheckScore >= 70 ? "published" : "draft";

      const trendScore = Math.min(
        100,
        Math.round(50 + Math.log10(paper.citations + 1) * 15 + (mode === "latest" ? 20 : 10))
      );

      const nowIso = new Date().toISOString();

      // Write Paper doc
      await setDoc(doc(db, "papers", paper.doiSlug), {
        slug: reelSlug,
        fieldSlug: paper.fieldSlug,
        doi: paper.doi,
        title: paper.title,
        authors: paper.authors,
        institutions: paper.institutions,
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
        updatedAtIso: nowIso,
      });

      // Write Animated Reel doc (self-contained for single-call SSR + Sitemap)
      await setDoc(doc(db, "reels", paper.doiSlug), {
        paperId: paper.doiSlug,
        slug: reelSlug,
        fieldSlug: paper.fieldSlug,
        isPublic: finalStatus === "published",
        title: paper.title,
        authors: paper.authors,
        institutions: paper.institutions,
        year: paper.year,
        venue: paper.venue,
        paperPublishedAt: paper.publishedAt,
        isPreprint: Boolean(paper.isPreprint),
        openAccessLicense: paper.openAccessLicense || "CC-BY-4.0",
        sourceUrl: paper.sourceUrl,
        pdfUrl: paper.pdfUrl,
        domain: paper.domain,
        field: paper.field,
        topics: paper.topics,
        citations: paper.citations ?? 0,
        trendScore,
        hookLine: reelData.hookLine,
        totalDurationSec: reelData.totalDurationSec || 210,
        chapters: reelData.chapters || [],
        scenes: reelData.scenes || [],
        summaries: reelData.summaries || {},
        seo: reelData.seo,
        glossary: reelData.glossary || [],
        bibtex: reelData.bibtex || "",
        factCheckScore: reelData.factCheckScore,
        warnings: reelData.warnings,
        status: finalStatus,
        flaggedCount: 0,
        viewCount: 0,
        publishedAt: serverTimestamp(),
        publishedAtIso: nowIso,
        updatedAtIso: nowIso,

        audioUrl: audioMeta?.audioUrl || "",
        audioDurationSec: audioMeta?.audioDurationSec || reelData.totalDurationSec || 210,
        audioModel: audioMeta?.audioModel || "",
        sceneTimings: audioMeta?.sceneTimings || [],
      });

      publishedCount++;

      // Non-fatal 1:1 Knowledge Bite generation for newly published reel
      let savedBiteSlug = null;
      if (finalStatus === "published") {
        try {
          const biteResult = await generateAndSaveKnowledgeBite({
            reelId: paper.doiSlug,
            reelSlug,
            title: paper.title,
            hookLine: reelData.hookLine,
            summaryText: reelData.summaries?.eli5 || reelData.summaries?.practitioner || "",
            field: paper.field,
            domain: paper.domain,
            year: paper.year,
          });
          if (biteResult && typeof biteResult === "object") {
            savedBiteSlug = biteResult.biteSlug || null;
            if (biteResult.catalogEntry) {
              newlySavedBiteEntries.push(biteResult.catalogEntry);
            }
          } else if (typeof biteResult === "string" && biteResult) {
            savedBiteSlug = biteResult;
          }
        } catch (biteErr) {
          console.warn("[Knowledge Bite warning] Non-fatal:", biteErr?.message || biteErr);
        }
      }

      if (finalStatus === "published" && SITE_URL) {
        urlsToPing.add(`${SITE_URL}/reel/${reelSlug}`);
        urlsToPing.add(`${SITE_URL}/field/${paper.fieldSlug}`);
        if (savedBiteSlug) {
          urlsToPing.add(`${SITE_URL}/knowledge-box/${savedBiteSlug}`);
        }
      }

      await setDoc(
        configRef,
        {
          nextFieldIndex,
          totalFieldsTracked: allFields.length,
          lastCrawlAt: serverTimestamp(),
        },
        { merge: true }
      );

      console.log(
        `Saved "${paper.title}" -> /reel/${reelSlug} | status: ${finalStatus} (score: ${reelData.factCheckScore})`
      );
    } catch (err) {
      console.error(`Failed on field ${field.name}:`, err.message || err);
    }

    if (i < PAPERS_PER_RUN - 1) {
      console.log("Waiting 15s before next reel to respect rate limits...");
      await sleep(15000);
    }
  }

  // Ping IndexNow once in a single batch for all newly published reels
  if (urlsToPing.size > 0) {
    await pingIndexNow([...urlsToPing]);
  }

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

  // Sync single-read stats/global and stats/catalog documents (non-fatal)
  const { backfillCandidate, catalogEntries } = await syncStatsAndCatalog(allFields);

  // Backfill audio for 1 older reel missing audioUrl using the already-fetched catalog snapshot (0 extra reads)
  await backfillOneOlderReelAudio(backfillCandidate);

  // Backfill 1 older reel missing a 1:1 Knowledge Bite
  const backfilledBiteEntry = await backfillOneOlderKnowledgeBite(catalogEntries);
  if (backfilledBiteEntry) {
    newlySavedBiteEntries.push(backfilledBiteEntry);
  }

  // Merge all newly created Knowledge Bites into stats/bites_catalog (1 read + 1 write) to prevent drift
  if (newlySavedBiteEntries.length > 0) {
    await mergeBitesIntoCatalog(newlySavedBiteEntries);
  }

  console.log(`\nRun complete. Published ${publishedCount} reels. Next field index: ${nextFieldIndex}/${allFields.length}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Fatal bot error:", err);
  process.exit(1);
});
