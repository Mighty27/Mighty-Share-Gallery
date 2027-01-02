# Security Specification — Firestore Rules

## 1. Data Invariants
- `/users/{userId}`: Only `request.auth.uid == userId` can `get`, `create`, or `update` (including `workspaceId`, `role`, `onboardingCompleted`); `list` and `delete` are forbidden.
- `/workspaceInvites/{codeHash}`: Keyed by `SHA-256("mightyshare-team:" + code)`. `list` is strictly forbidden so invite codes cannot be enumerated. Only workspace owner can `create` or `delete`; signed-in joiners may only atomically increment `currentMemberCount` by `+1` while active, unexpired, and below `maxMembers`.
- `/workspaces/{workspaceId}`: Readable ONLY by workspace `ownerId` or an existing member (`/workspaces/{workspaceId}/members/{uid}`); `list` is forbidden; writable ONLY by `ownerId`.
- `/workspaces/{workspaceId}/members/{memberUid}`: Self-join requires valid, active, unexpired `inviteCodeHash` matching `workspaceId`, forces `role == 'editor'` (never `'owner'`), and forces `status == 'pending'` when `approvalMode == 'manual'`. Only workspace owner can change roles (`editor`/`viewer`) or approve `pending` members. Members may delete their own non-owner record to leave the team.
- `/workspaces/{workspaceId}/ownerConfig/invite`: Readable and writable ONLY by workspace `ownerId`.
- `/workspaces/{workspaceId}/botSecrets/upload`: Stores ONLY server-sealed AES-256-GCM `uploadSeal` (never plaintext `botToken`); readable only by active workspace members and writable only by `ownerId`.
- `/workspaces/{workspaceId}/mediaSeal/reader`: Stores ONLY server-sealed AES-256-GCM read-only `readSeal` (no `chatId`, rejected by upload endpoints); writable only by `ownerId`.
- `/folders/{folderId}`: Contains NO PIN secrets and NO owner email PII; readable/writable by `ownerId` OR active workspace `owner`/`editor` members sharing `workspaceId` (`viewer` is read-only). `id`, `slug`, `ownerId`, and `createdAt` are immutable.
- `/folders/{folderId}/ownerMeta/{docId}`: Only `docId == 'config'` and readable by workspace active members (`canReadParentFolder`); writable only by workspace `owner`/`editor` (`canWriteParentFolder`); `list` is forbidden.
- `/folders/{folderId}/pins/{pinHash}`: Writable only by `canWriteParentFolder`; `list` is strictly forbidden; `get` is permitted by exact `pinHash` lookup for guest PIN verification.
- `/folders/{folderId}/galleries/{galleryKey}/photos/{photoId}`: Readable ONLY if (`galleryKey == 'public'` AND parent folder has `isPublic == true`), OR caller is an active workspace member (`canReadParentFolder`), OR (`galleryKey != 'public'` AND `exists(/databases/.../folders/$(folderId)/pins/$(galleryKey))`). Writable ONLY by `canWriteParentFolder`.
- All other Firestore paths are denied by default (`match /{document=**}`).

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read or write on `/users/userA`.
2. Authenticated `userB` attempting `get` or `list` on `/users/userA` or `/users`.
3. Authenticated `userB` attempting `list` on `/workspaceInvites` or `/workspaces`.
4. Authenticated `userB` self-creating `/workspaces/ws1/members/userB` with `role: 'owner'` or `status: 'active'` when invite `approvalMode == 'manual'`.
5. Authenticated `userB` reading `/workspaces/ws1/botSecrets/upload` while `status == 'pending'` or from another workspace `ws2`.
6. Authenticated `viewer` member attempting to create, edit, or delete `/folders/fld1` or upload photos inside `ws1`.
7. Authenticated `userA` creating `/folders/fld1` with `workspaceId: 'ws_other'` where `userA` is not an active `owner`/`editor`.
8. Authenticated `userB` reading `/folders/fld1/ownerMeta/config` owned by `ws1` when `userB` is not in `ws1`.
9. Anonymous or authenticated user attempting `list` on `/folders/fld1/pins` to scrape PIN hashes.
10. Anonymous visitor attempting `list` on `/folders/fld1/galleries/public/photos` when `/folders/fld1` has `isPublic: false`.
11. Anonymous visitor who unlocked Folder A trying `list` on `/folders/fld2/galleries/<folderA_pinHash>/photos` (cross-folder isolation breach).
12. Authenticated `userA` updating `/folders/fld1` attempting to mutate immutable `ownerId`, `slug`, or `createdAt`.
