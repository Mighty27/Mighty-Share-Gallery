# Security Specification — Firestore Rules

## 1. Data Invariants
- Every document in `/users/{userId}` MUST have `uid == userId == request.auth.uid`.
- Only the owning authenticated user (`request.auth.uid == userId`) can `get`, `create`, or `update` their own `/users/{userId}` document.
- Listing `/users` (`allow list`) is strictly forbidden to prevent PII enumeration across accounts.
- `createdAt` and `uid` are immutable after document creation; `createdAt` and `updatedAt` must equal `request.time`.
- All other Firestore paths are denied by default (`match /{document=**}`).

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/userA`.
2. Authenticated `userB` attempting `get` on `/users/userA`.
3. Authenticated `userA` attempting `list` on `/users`.
4. Authenticated `userA` attempting `create` on `/users/userB` (UID mismatch).
5. Authenticated `userA` creating `/users/userA` with `uid: "userB"` (identity spoofing).
6. Authenticated `userA` creating `/users/userA` with an oversized `userId` (> 128 chars or invalid characters).
7. Authenticated `userA` creating `/users/userA` with a ghost field `{ isAdmin: true }` (shadow field injection).
8. Authenticated `userA` creating `/users/userA` with missing required field `email`.
9. Authenticated `userA` creating `/users/userA` with client-forged `createdAt` not equal to `request.time`.
10. Authenticated `userA` updating `/users/userA` attempting to mutate immutable `uid` or `createdAt`.
11. Authenticated `userA` updating `/users/userA` with `displayName` exceeding 80 characters.
12. Authenticated `userA` attempting `delete` on `/users/userA` or writing to `/admins/userA`.
