# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Draft Reel Exposure | `firestore.rules` | 190 | Anyone could list reels or read unpublished draft reels if `publishedAt` was non-empty rather than verifying parent paper status. | Medium | Fixed | Restricted `list` on `reels` to admins, required `isPaperPublished(doiSlug)` on `get`, and updated `fetchPublishedFeed` in `src/lib/firebase.ts` to batch-read reels matching published papers. |
| Direct Reel Mutation | `firestore.rules` | 198 | Signed-in readers could directly update `flaggedCount` and `viewCount` on `reels/{doiSlug}` documents. | Medium | Fixed | Removed non-admin update branches on `reels/{doiSlug}` and moved inaccuracy reports into a dedicated `/reels/{doiSlug}/flags/{flagId}` subcollection (`src/lib/firebase.ts:370`). |
| User Profile Isolation & Admin Check | `firestore.rules` | 36 | `isAdmin()` included a hardcoded email bypass and allowed cross-user reads/listings of `users/{uid}` profiles. | Medium | Fixed | Restricted `users/{uid}` reads to `isOwner(uid)` (`list: if false`), enforced `isAdmin == false` on signup with an atomic one-time `agent_config/admin_claim` guard, and limited `isAdmin()` solely to `users/{uid}.isAdmin == true`. |
| Unsanitized AI SVG Markup | `src/lib/svgSanitizer.ts` | 19 | AI-generated `svgCode` diagrams were only stripped at final React DOM parsing without pre-sanitizing `<script>`, `<foreignObject>`, and `on*` handlers prior to persistence. | High | Fixed | Added `sanitizeSvgCode` stripping executable tags (`<script>`, `<foreignObject>`, `<iframe>`, `<style>`, `<use>`), `on*` handlers, `style`, and unsafe URI schemes across `agentPipeline.ts:439`, `reelLogic.ts:323`, and `safeSvg.tsx:128`. |
| Quota Exhaustion Error Handling | `server.ts` | 661 | Gemini Free Tier daily quota exhaustion returned raw provider errors instead of clear user guidance. | Low | Fixed | Added `classifyGeminiQuotaError` and `buildFriendlyQuotaResponse` (`src/lib/aiErrors.ts:11`) across all server AI routes so daily vs. per-minute quota limits show clear recovery guidance. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `vite.config.ts` | `GEMINI_API_KEY` and `@google/genai` are imported and used strictly in `server.ts` (`process.env.GEMINI_API_KEY`); confirmed absent from `src/` and production `dist/` bundles. |
| Outbound Academic Fetches | `src/lib/agentPipeline.ts` | `isSafeAcademicFetchUrl` blocks non-HTTPS, localhost, and private IP ranges before fetching open-access full-text links. |
| UI Resilience & Render Isolation | `src/components/ErrorBoundary.tsx`, `src/lib/safeSvg.tsx` | Inline `ErrorBoundary` isolates player and chat failures; `SafeSvgDiagram` parses sanitized SVG through `DOMParser` into an allowlisted React SVG element tree without raw HTML injection. |
| Dependency Audit | `bun.lock` | `bun audit` checked 479 packages with 0 known vulnerabilities found. |

## PoC Verification

### 1. Unauthorized Read of Draft Reels & Direct Reel Mutation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authorization Check / Over-Broad Write Rule |
| Impact | Medium |
| Affected File | `firestore.rules:190-228` |
| Test Scenario | Unauthenticated or non-admin client calls `list /reels`, `get /reels/<draftSlug>`, or `update /reels/<publishedSlug>` (`{ flaggedCount: 999 }`). |

#### How It Was Fixed
`reels/{doiSlug}` now requires `isPaperPublished(doiSlug) || isAdmin()` for single-document reads, restricts `list` and all writes exclusively to `isAdmin()`, and routes community inaccuracy reports into `/reels/{doiSlug}/flags/{flagId}` where verified signed-in users can only `create` an `'open'` flag bound to their own `reporterUid`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin submits `updateDoc(doc(db, 'reels', slug), { flaggedCount: 999 })` or `getDocs(collection(db, 'reels'))`. | Request hits `match /reels/{doiSlug}` in `firestore.rules`. |
| 2 | Rules evaluate `allow list: if isAdmin();` (`firestore.rules:192`) and `allow update: if isValidId(doiSlug) && isAdmin() ...` (`firestore.rules:198-201`). | `isAdmin()` checks `users/$(request.auth.uid).data.isAdmin == true` and returns `false`. |
| 3 | Legitimate flag submission via `flagReelForFactCheck` (`src/lib/firebase.ts:370`) writes via `addDoc` to `/reels/{doiSlug}/flags/{flagId}`. | Unauthorized mutation is **Blocked**; valid user report is **Accepted Safely**. |

#### Conclusion
**Fix Verified** - Readers cannot list draft reels or modify `reels/{doiSlug}` directly, while community inaccuracy reports remain functional through the validated `flags` subcollection.

---

### 2. Cross-User Profile Enumeration & Admin Privilege Escalation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Object-Level Access Control / Privilege Escalation |
| Impact | Medium |
| Affected File | `firestore.rules:36-40`, `firestore.rules:236-256` |
| Test Scenario | Authenticated non-admin attempts `get /users/<otherUid>`, `list /users`, or `update /users/<ownUid>` setting `{ isAdmin: true }` after an admin already exists. |

#### How It Was Fixed
`users/{uid}` restricts `get` strictly to `isOwner(uid)` and denies `list` completely. Profile creation forces `isAdmin == false`, and profile updates enforce `incoming().isAdmin == existing().isAdmin` unless performing the single atomic first-admin claim when `agent_config/admin_claim` does not yet exist.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed-in attacker calls `updateDoc(doc(db, 'users', attackerUid), { isAdmin: true })` when `agent_config/admin_claim` already exists. | Request enters `match /users/{uid}` (`firestore.rules:245`). |
| 2 | Standard update branch rejects because `incoming().isAdmin != existing().isAdmin` (`line 246`), and claim branch rejects because `!exists(.../admin_claim)` is `false` (`line 252`). | Both `update` branches evaluate to `false`. |
| 3 | Firestore rejects the write with `PERMISSION_DENIED`. | **Blocked Safely**. |

#### Conclusion
**Fix Verified** - User profiles are isolated per owner and non-admin accounts cannot escalate privileges after initial workspace setup.

---

### 3. Malicious SVG Injection via AI-Generated `svgCode`

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Scripting (XSS) via SVG Markup |
| Impact | High |
| Affected File | `src/lib/svgSanitizer.ts:19-72`, `src/lib/safeSvg.tsx:128-140`, `src/lib/agentPipeline.ts:439` |
| Test Scenario | AI output returns `<svg viewBox="0 0 100 100" onload="alert(1)"><script>alert(1)</script><foreignObject><body><img src=x onerror=alert(1)></body></foreignObject><circle cx="50" cy="50" r="20" fill="url(javascript:alert(1))"/></svg>`. |

#### How It Was Fixed
`sanitizeSvgCode` strips `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<style>`, `<use>`, all `on*` event attributes, inline `style`, and unsafe URI schemes before Firestore persistence and again before `SafeSvgDiagram` parses the markup into allowlisted React `<svg>` primitives (also blocking `url(...)` inside `fill` and `stroke`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious SVG string enters `normalizeGeneratedReel` (`src/lib/agentPipeline.ts:439`) or `SafeSvgDiagram` (`src/lib/safeSvg.tsx:128`). | Passed directly to `sanitizeSvgCode`. |
| 2 | `sanitizeSvgCode` (`src/lib/svgSanitizer.ts:28-65`) removes `<script>`, `<foreignObject>`, `onload="..."`, `onerror="..."`, and neutralizes `javascript:` schemes. | Only clean `<svg><circle .../></svg>` remains (verified by unit test `securityAudit.test.ts`). |
| 3 | `SafeSvgDiagram` (`src/lib/safeSvg.tsx:75-116`) traverses `DOMParser` output with `ALLOWED_TAGS` and strips `url(...)` on `fill`/`stroke` (`line 92`). | **Rendered Safely** with zero script execution vectors. |

#### Conclusion
**Fix Verified** - Executable tags, event handlers, and unsafe URI schemes are stripped before storage and blocked again by the allowlisted React SVG renderer.
