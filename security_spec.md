# Security Specification: Sin Huecos (Firestore Rules)

## 1. Data Invariants
1. **Strict Ownership**: Every `Curriculum` document in `/curricula/{curriculumId}` has an immutable `ownerId` matching `request.auth.uid` with `request.auth.token.email_verified == true`.
2. **Master Gate Relational Sync**: Every `SessionTurn` in `/curricula/{curriculumId}/turns/{turnId}` MUST verify via `get()` that its parent `/curricula/{curriculumId}` exists and belongs to `request.auth.uid`, and `incoming().curriculumId == curriculumId`.
3. **Zero Shadow Fields**: Both `Curriculum` and `SessionTurn` enforce `hasAll` + `hasOnly` on create, and action-scoped `affectedKeys().hasOnly(...)` on update.
4. **Immutable Audit Trail**: `SessionTurn` records are append-only (no client updates allowed) and `createdAt` / `ownerId` are immutable on `Curriculum`.
5. **Strict Temporal & Volumetric Bounds**: All `createdAt` and `updatedAt` timestamps must equal `request.time`. Every string and array has an explicit upper bound synced with `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: Anonymous `get` on `/curricula/curr_1`.
2. **Cross-Tenant Read**: User B attempting `get` or `list` on User A's curriculum.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempting `create` on `/curricula/curr_1`.
4. **Identity Spoofing on Create**: User A creating `/curricula/curr_1` with `ownerId: "user_B"`.
5. **Shadow Field Injection**: Creating `/curricula/curr_1` with an extra `"isAdmin": true` ghost field.
6. **ID Poisoning**: Creating `/curricula/bad..id$with%spaces` or 200-char ID.
7. **Timestamp Forgery**: Creating `/curricula/curr_1` with client-supplied past timestamp instead of `request.time`.
8. **Immutable Owner Tampering**: Updating `ownerId` or `createdAt` on an existing curriculum.
9. **Oversized Array / Denial of Wallet**: Sending 100 items in `units` (max 30) or 500-char `title` (max 200).
10. **Orphaned Subcollection Turn**: Creating `/curricula/nonexistent/turns/t1`.
11. **Cross-Tenant Subcollection Hijack**: User B creating `/curricula/userA_curr/turns/t1` with `ownerId: userB`.
12. **Turn History Tampering**: Updating an existing `SessionTurn` to alter `verdict` from `BLOQUEADO` to `APROBADO`.
