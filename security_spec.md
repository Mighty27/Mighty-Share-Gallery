# Security Specification — Firestore Rules

## 1. Data Invariants
- `/users/{userId}`: Only `request.auth.uid == userId` can `get`, `create`, or `update`; `list` and `delete` are forbidden.
- `/folders/{folderId}`: Contains NO PIN secrets and NO owner email PII; only `request.auth.uid == ownerId` can `create`, `update`, or `delete`. `ownerId` and `createdAt` are immutable.
- `/folders/{folderId}/ownerMeta/{docId}`: Only `docId == 'config'` and only the parent folder owner (`get(/databases/.../folders/$(folderId)).data.ownerId == request.auth.uid`) can read/write; `list` is forbidden.
- `/folders/{folderId}/pins/{pinHash}`: Only the parent folder owner can `create` or `delete`; `list` is strictly forbidden so PIN hashes cannot be enumerated; `get` is permitted by exact `pinHash` lookup for guest PIN verification.
- `/folders/{folderId}/galleries/{galleryKey}/photos/{photoId}`: Readable ONLY if (`galleryKey == 'public'` AND parent folder has `isPublic == true`), OR caller is parent folder owner, OR (`galleryKey != 'public'` AND `exists(/databases/.../folders/$(folderId)/pins/$(galleryKey))`). Writable ONLY by parent folder owner.
- All other Firestore paths are denied by default (`match /{document=**}`).

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read or write on `/users/userA`.
2. Authenticated `userB` attempting `get` or `list` on `/users/userA` or `/users`.
3. Authenticated `userA` creating `/folders/fld1` with `ownerId: "userB"` (ownership spoofing).
4. Authenticated `userB` updating or deleting `/folders/fld1` owned by `userA`.
5. Authenticated `userB` reading `/folders/fld1/ownerMeta/config` owned by `userA` (attempting to steal `activeGalleryKey`).
6. Anonymous or authenticated user attempting `list` on `/folders/fld1/pins` to scrape PIN hashes.
7. Anonymous or `userB` attempting `create` or `delete` on `/folders/fld1/pins/fakehash`.
8. Anonymous visitor attempting `list` on `/folders/fld1/galleries/public/photos` when `/folders/fld1` has `isPublic: false`.
9. Anonymous visitor who unlocked Folder A trying `list` on `/folders/fld2/galleries/<folderA_pinHash>/photos` (cross-folder isolation breach).
10. Authenticated `userA` creating `/folders/fld1` with a ghost field `{ isAdmin: true }` or oversized `name` (> 80 chars).
11. Authenticated `userB` uploading a photo document into `userA`'s folder `/folders/fld1/galleries/public/photos/pho1`.
12. Authenticated `userA` updating `/folders/fld1` attempting to mutate immutable `ownerId` or `createdAt`.
