import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DEMO_FEED_ITEMS } from '../data/demoReels';
import {
  buildDefaultUserProfile,
  sanitizePaperForFirestore,
  sanitizeReelForFirestore,
  toDoiSlug,
} from './reelLogic';
import type {
  AgentConfig,
  ExplanationDepth,
  FeedItem,
  Paper,
  Reel,
  ReelFlag,
  UserProfile,
} from '../types/scholar';

const app = initializeApp(firebaseConfig);
export const db = getFirestoreCompat();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

import { getFirestore } from 'firebase/firestore';

function getFirestoreCompat() {
  return getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection validation
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGooglePopup(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Fetches published papers and their matching reels from Firestore.
 */
export async function fetchPublishedFeed(maxItems = 30): Promise<FeedItem[]> {
  const papersPath = 'papers';
  let paperSnap;

  try {
    paperSnap = await getDocs(
      query(collection(db, papersPath), where('status', '==', 'published'), limit(maxItems))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, papersPath);
  }

  const papers: Paper[] = [];
  paperSnap.forEach((docSnap) => {
    papers.push({ ...(docSnap.data() as Omit<Paper, 'id'>), id: docSnap.id });
  });

  if (papers.length === 0) return [];

  // Fetch matching published reels individually by paper slug (never list /reels publicly)
  const reelSnaps = await Promise.all(
    papers.map((paper) => getDoc(doc(db, 'reels', paper.id)).catch(() => null))
  );

  const items: FeedItem[] = [];
  papers.forEach((paper, idx) => {
    const reelSnap = reelSnaps[idx];
    if (reelSnap && reelSnap.exists()) {
      const reelData = reelSnap.data() as Omit<Reel, 'id'>;
      items.push({
        paper,
        reel: { ...reelData, id: reelSnap.id },
      });
    }
  });

  return items;
}

/**
 * Fetches a single published paper + reel pair by doiSlug for /reel/:paperId deep links.
 */
export async function fetchFeedItemById(paperId: string): Promise<FeedItem | null> {
  const slug = toDoiSlug(paperId);
  try {
    const [paperSnap, reelSnap] = await Promise.all([
      getDoc(doc(db, 'papers', slug)),
      getDoc(doc(db, 'reels', slug)),
    ]);
    if (!paperSnap.exists() || !reelSnap.exists()) return null;
    const paperData = paperSnap.data() as Omit<Paper, 'id'>;
    const reelData = reelSnap.data() as Omit<Reel, 'id'>;
    if (paperData.status !== 'published') return null;
    return {
      paper: { ...paperData, id: paperSnap.id },
      reel: { ...reelData, id: reelSnap.id },
    };
  } catch {
    return null;
  }
}

/**
 * Loads or creates the signed-in user's profile in users/{uid}.
 */
export async function getOrCreateUserProfile(
  user: User
): Promise<{ profile: UserProfile; isNewUser: boolean }> {
  const path = `users/${user.uid}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'users', user.uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (snap.exists()) {
    const data = snap.data() as Omit<UserProfile, 'uid'>;
    return {
      profile: { ...data, uid: user.uid },
      isNewUser: false,
    };
  }

  const defaults = buildDefaultUserProfile({
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? 'Scholar',
  });

  try {
    await setDoc(doc(db, 'users', user.uid), defaults);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    profile: { ...defaults, uid: user.uid },
    isNewUser: true,
  };
}

/**
 * Updates user onboarding / preference fields.
 */
export async function saveUserPreferences(
  uid: string,
  updates: { interests: string[]; defaultDepth: ExplanationDepth }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      interests: updates.interests.slice(0, 30),
      defaultDepth: updates.defaultDepth,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Updates user savedIds / likedIds / watchedIds in users/{uid}.
 */
export async function updateUserReelLists(
  uid: string,
  updates: Partial<Pick<UserProfile, 'savedIds' | 'likedIds' | 'watchedIds'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Checks whether the First-Admin Bootstrap sentinel (agent_config/admin_claim) exists.
 */
export async function checkAdminClaimStatus(): Promise<{ claimed: boolean; adminUid: string | null }> {
  const path = 'agent_config/admin_claim';
  try {
    const snap = await getDoc(doc(db, 'agent_config', 'admin_claim'));
    if (!snap.exists()) {
      return { claimed: false, adminUid: null };
    }
    const data = snap.data() as { adminUid?: string };
    return { claimed: true, adminUid: data.adminUid ?? null };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

/**
 * Atomically claims First-Admin status if agent_config/admin_claim does not exist yet.
 */
export async function claimFirstAdmin(uid: string): Promise<void> {
  const path = 'agent_config/admin_claim';
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'agent_config', 'admin_claim'), {
      adminUid: uid,
      claimedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid), {
      isAdmin: true,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Seeds the 5 rich multi-scene demo reels (plus corresponding papers) into Firestore.
 */
export async function seedDemoReelsToFirestore(): Promise<number> {
  const path = 'papers & reels (demo seed)';
  try {
    const batch = writeBatch(db);
    for (const item of DEMO_FEED_ITEMS) {
      const slug = toDoiSlug(item.paper.doi);
      const paperPayload = sanitizePaperForFirestore({
        ...item.paper,
        createdAt: serverTimestamp(),
      });
      const reelPayload = sanitizeReelForFirestore({
        ...item.reel,
        paperId: slug,
      });
      batch.set(doc(db, 'papers', slug), paperPayload);
      batch.set(doc(db, 'reels', slug), reelPayload);
    }
    await batch.commit();
    return DEMO_FEED_ITEMS.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Saves a newly synthesized paper + reel to Firestore (admin only).
 */
export async function publishPaperAndReelToFirestore(item: FeedItem): Promise<string> {
  const slug = toDoiSlug(item.paper.doi);
  const path = `papers/${slug}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'papers', slug),
      sanitizePaperForFirestore({
        ...item.paper,
        createdAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(db, 'reels', slug),
      sanitizeReelForFirestore({
        ...item.reel,
        paperId: slug,
      })
    );
    await batch.commit();
    return slug;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function incrementReelView(reelId: string): Promise<void> {
  const slug = toDoiSlug(reelId);
  try {
    await updateDoc(doc(db, 'reels', slug), {
      viewCount: increment(1),
    });
  } catch {
    // View counter updates are restricted to admins in production rules; ignore silently for readers.
  }
}

export async function flagReelForFactCheck(
  reelId: string,
  reason = 'Requested editorial fact-check review'
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with Google to submit a fact-check report.');
  }
  const slug = toDoiSlug(reelId);
  const path = `reels/${slug}/flags`;
  const cleanReason = reason.trim().slice(0, 500) || 'Requested editorial fact-check review';
  const safeReason = cleanReason.length < 3 ? 'Requested editorial fact-check review' : cleanReason;
  try {
    await addDoc(collection(db, 'reels', slug, 'flags'), {
      reelId: slug,
      reporterUid: uid,
      reason: safeReason,
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchOpenReelFlagsForAdmin(maxItems = 100): Promise<ReelFlag[]> {
  try {
    const snap = await getDocs(
      query(collectionGroup(db, 'flags'), where('status', '==', 'open'), limit(maxItems))
    );
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ReelFlag, 'id'>),
      id: d.id,
    }));
  } catch {
    return [];
  }
}

export async function resolveReelFlag(reelId: string, flagId: string): Promise<void> {
  const slug = toDoiSlug(reelId);
  const path = `reels/${slug}/flags/${flagId}`;
  try {
    await updateDoc(doc(db, 'reels', slug, 'flags', flagId), {
      status: 'resolved',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  autoRefreshHours: 6,
  papersPerBatch: 2,
  targetDomains: ['AI & ML', 'Clean Energy & Batteries', 'Biotech'],
  customKeywords: ['test-time compute', 'solid-state'],
  autoPublish: true,
  lastCrawlAt: '2026-12-17T00:00:00Z',
  activeSources: ['arXiv', 'OpenAlex'],
};

export async function loadAgentConfig(): Promise<AgentConfig | null> {
  const path = 'agent_config/global';
  try {
    const snap = await getDoc(doc(db, 'agent_config', 'global'));
    if (!snap.exists()) return null;
    return snap.data() as AgentConfig;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveAgentConfig(config: AgentConfig): Promise<void> {
  const path = 'agent_config/global';
  try {
    await setDoc(doc(db, 'agent_config', 'global'), {
      autoRefreshHours: Math.min(168, Math.max(1, Math.round(config.autoRefreshHours))),
      papersPerBatch: Math.min(20, Math.max(1, Math.round(config.papersPerBatch))),
      targetDomains: config.targetDomains.slice(0, 20),
      customKeywords: config.customKeywords.slice(0, 20),
      autoPublish: Boolean(config.autoPublish),
      lastCrawlAt: config.lastCrawlAt.slice(0, 64),
      activeSources: config.activeSources.slice(0, 10),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Fetches all papers (draft + published) and reels for the Admin Agent Studio queues.
 */
export async function fetchAllPapersAndReelsForAdmin(maxItems = 80): Promise<FeedItem[]> {
  let paperSnap;
  let reelSnap;
  try {
    paperSnap = await getDocs(query(collection(db, 'papers'), limit(maxItems)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'papers');
  }
  try {
    reelSnap = await getDocs(query(collection(db, 'reels'), limit(maxItems)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'reels');
  }

  const paperMap = new Map<string, Paper>();
  paperSnap.forEach((docSnap) => {
    paperMap.set(docSnap.id, { ...(docSnap.data() as Omit<Paper, 'id'>), id: docSnap.id });
  });

  const items: FeedItem[] = [];
  reelSnap.forEach((docSnap) => {
    const reelData = docSnap.data() as Omit<Reel, 'id'>;
    const paper = paperMap.get(docSnap.id) ?? paperMap.get(reelData.paperId);
    if (paper) {
      items.push({
        paper,
        reel: { ...reelData, id: docSnap.id },
      });
    }
  });

  return items;
}

/**
 * Reads existing paper document IDs (doiSlugs) from Firestore for Scout deduplication.
 */
export async function fetchExistingDoiSlugs(maxItems = 200): Promise<string[]> {
  try {
    const snap = await getDocs(query(collection(db, 'papers'), limit(maxItems)));
    return snap.docs.map((d) => d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'papers');
  }
}

/**
 * Approves a draft paper + reel and publishes it to the live public feed.
 */
export async function approveAndPublishDraftReel(paperId: string): Promise<void> {
  const slug = toDoiSlug(paperId);
  const path = `papers/${slug}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'papers', slug), {
      status: 'published',
    });
    batch.update(doc(db, 'reels', slug), {
      publishedAt: new Date().toISOString().slice(0, 10),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Deletes a paper and its matching reel document from Firestore (admin only).
 */
export async function deletePaperAndReelFromFirestore(paperId: string): Promise<void> {
  const slug = toDoiSlug(paperId);
  const path = `papers/${slug}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'papers', slug));
    batch.delete(doc(db, 'reels', slug));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
