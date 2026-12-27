# ScholarReel Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership & PII Isolation (`users/{uid}`)**: A user document contains PII (`email`, `displayName`). Authenticated users may read (`get`) and update ONLY their own `users/{uid}` document (`request.auth.uid == uid`). `list` and `delete` on `/users` are denied.
2. **Privilege Escalation Prevention (`users/{uid}.isAdmin`)**: On `create`, `isAdmin` MUST be `false`. On normal profile `update`, `isAdmin` MUST remain unchanged (`incoming().isAdmin == existing().isAdmin`) unless executed as part of the atomic one-time First-Admin Bootstrap transaction before `agent_config/admin_claim` exists.
3. **One-Time Atomic First-Admin Bootstrap (`agent_config/admin_claim`)**: Only when `agent_config/admin_claim` does NOT exist can a verified signed-in user claim admin by atomically creating `agent_config/admin_claim` (`adminUid == request.auth.uid`, `claimedAt == request.time`) AND updating `users/{uid}.isAdmin` to `true` in the same batch (`getAfter(...)` / `!exists(...)`). Once `admin_claim` exists, it is immutable and cannot be updated or deleted.
4. **Curated Publication Gate (`papers/{doiSlug}`, `reels/{doiSlug}`)**: Anyone may `get` or `list` papers with `status == 'published'`, and `get` or `list` reels with `status == 'published'` (or whose parent paper `papers/{doiSlug}` has `status == 'published'` for single-document `get`). Unfiltered listing of `/reels` (including drafts) and creating, updating, or deleting `papers`, `reels`, or `agent_config/global` is restricted strictly to users with `users/{uid}.isAdmin == true`.
5. **Subcollection Inaccuracy Flags (`reels/{doiSlug}/flags/{flagId}`)**: Verified authenticated users may submit fact-check flags to `/reels/{doiSlug}/flags/{flagId}` (`reporterUid == request.auth.uid`, `status == 'open'`, `createdAt == request.time`) without modifying `/reels/{doiSlug}` directly. Only verified admins may list, update/resolve, or delete flags.
6. **Path Hardening & Schema Bounds**: All document IDs (`doiSlug`, `uid`, `flagId`) match `^[a-zA-Z0-9_\-]+$` with max length 128. Every string and array enforces strict `.size()` bounds, and every create/update enforces exact key allowlists (`hasAll`/`hasOnly` on create, `affectedKeys().hasOnly(...)` + full entity validation on update).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin on Signup**: `create /users/attackerUid` with `{ ..., isAdmin: true }` -> `PERMISSION_DENIED`.
2. **Self-Admin via Profile Update**: `update /users/attackerUid` changing `isAdmin: true` after `admin_claim` exists -> `PERMISSION_DENIED`.
3. **Second-Admin Hijack**: After `agent_config/admin_claim` exists, `attackerUid` attempts batch write creating `admin_claim` + setting `isAdmin: true` -> `PERMISSION_DENIED`.
4. **Orphaned Admin Claim**: `attackerUid` creates `agent_config/admin_claim` without updating `users/attackerUid.isAdmin = true` -> `PERMISSION_DENIED` (blocked by `getAfter`).
5. **PII Cross-Read**: Signed-in user A (even admin) attempts `get /users/userB` -> `PERMISSION_DENIED`.
6. **User Directory Scraping**: Any user attempts `list /users` -> `PERMISSION_DENIED`.
7. **Unverified Email Write**: Signed-in user with `email_verified: false` attempts to update `/users/{uid}` or create a flag -> `PERMISSION_DENIED`.
8. **Shadow Field Injection**: Owner updates `/users/{uid}` with extra ghost field `verifiedScholar: true` -> `PERMISSION_DENIED`.
9. **Draft Paper / Draft Reel Leak**: Non-admin queries `papers` without `where('status', '==', 'published')`, lists `reels`, or gets `reels/{draftSlug}` -> `PERMISSION_DENIED`.
10. **Non-Admin Direct Reel Mutation**: Non-admin attempts `create /papers/fake`, `update /reels/{slug}` (even changing `viewCount` or `flaggedCount`), or `update /agent_config/global` -> `PERMISSION_DENIED`.
11. **Forged Flag Reporter**: Signed-in user A submits `/reels/{slug}/flags/{id}` with `reporterUid: userB` or `status: 'resolved'` -> `PERMISSION_DENIED`.
12. **ID Poisoning / Payload Exhaustion**: Attacker writes document with `doiSlug` > 128 chars or `interests` array > 30 items or `reason` > 500 chars -> `PERMISSION_DENIED`.
