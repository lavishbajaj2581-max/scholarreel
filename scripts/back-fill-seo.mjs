import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc,
} from "firebase/firestore";

const app = initializeApp({
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN,
  projectId: process.env.FIREBASE_PROJECT_ID,
});
const auth = getAuth(app);
const db = getFirestore(app, process.env.FIREBASE_DATABASE_ID || "(default)");

function toSeoSlug(text, maxLength = 60) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/, "");
}

async function run() {
  await signInWithEmailAndPassword(auth, process.env.BOT_EMAIL, process.env.BOT_PASSWORD);

  const snap = await getDocs(collection(db, "reels"));
  const usedSlugs = new Set();
  let updated = 0;

  for (const reelDoc of snap.docs) {
    const r = reelDoc.data();
    if (r.slug) usedSlugs.add(r.slug);
  }

  for (const reelDoc of snap.docs) {
    const r = reelDoc.data();
    if (r.slug && r.fieldSlug && r.seo?.keyTakeaway) continue;

    const paperSnap = await getDoc(doc(db, "papers", r.paperId || reelDoc.id));
    const p = paperSnap.exists() ? paperSnap.data() : {};

    let slug = r.slug || `${toSeoSlug(r.title, 56)}-explained`;
    if (!r.slug && usedSlugs.has(slug)) {
      slug = `${toSeoSlug(r.title, 48)}-${reelDoc.id.slice(-5).toLowerCase()}`;
    }
    usedSlugs.add(slug);

    const fieldSlug = r.fieldSlug || toSeoSlug(r.field || "general-science", 50);
    const nowIso = new Date().toISOString();

    const seo = r.seo || {
      metaTitle: `${String(r.title || "Research Paper").slice(0, 46)} Explained`,
      metaDescription: String(r.hookLine || r.summaries?.eli5 || "").slice(0, 155),
      keyTakeaway: r.summaries?.eli5 || r.hookLine || "",
      factTable: {
        authors: (p.authors || []).slice(0, 3).join(", ") || "Not specified",
        institution: (p.institutions || []).join(", ") || "Not specified",
        year: String(p.year || new Date().getFullYear()),
        venue: p.venue || "Open Access Repository",
        field: r.field || "General Science",
        methodology: "Summarized from peer-reviewed open-access research",
        keyResult: r.hookLine || "See full visual summary below",
      },
      seoSections: [
        { heading: "What did this study find?", body: r.summaries?.eli5 || r.hookLine || "" },
        { heading: "How the research worked", body: r.summaries?.scholarly || "" },
        { heading: "Why it matters", body: r.summaries?.practitioner || "" },
      ],
      faqs: [
        {
          question: `What is the main takeaway of ${r.title}?`,
          answer: r.summaries?.eli5 || r.hookLine || "",
        },
        {
          question: `Why does this ${r.field || "research"} study matter in practice?`,
          answer: r.summaries?.practitioner || r.summaries?.scholarly || "",
        },
      ],
      keywords: [r.field, r.domain, ...(r.topics || [])].filter(Boolean),
    };

    await setDoc(
      doc(db, "reels", reelDoc.id),
      {
        slug,
        fieldSlug,
        isPublic: r.status === "published",
        authors: p.authors || [],
        institutions: p.institutions || [],
        year: p.year || new Date().getFullYear(),
        venue: p.venue || "Open Access Repository",
        paperPublishedAt: p.publishedAt || "",
        sourceUrl: p.sourceUrl || "",
        pdfUrl: p.pdfUrl || "",
        seo,
        publishedAtIso: r.publishedAtIso || nowIso,
        updatedAtIso: nowIso,
      },
      { merge: true }
    );

    if (paperSnap.exists()) {
      await setDoc(doc(db, "papers", reelDoc.id), { slug, fieldSlug, updatedAtIso: nowIso }, { merge: true });
    }

    updated++;
    console.log(`Backfilled: /reel/${slug}`);
  }

  console.log(`Done. Backfilled ${updated} existing reels.`);
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
