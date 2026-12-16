# Security Specification — IUS DEBATE PERÚ (Firestore Rules)

## 1. Data Invariants
1. **Identity & Privilege Isolation**: Users cannot assign themselves `role: 'ADMIN'`, `is_premium: 1`, `is_banned: 1`, or arbitrary `points` during registration or profile updates. Only `jeancarlosrondonromero5@gmail.com` (`email_verified == true`) or UIDs listed in `/admins/{uid}` have admin access.
2. **PII Separation**: Private account names and emails live only in `/users/{uid}` (readable exclusively by owner or admin). Public matchmaking/leaderboard uses `/public_profiles/{uid}` which contains zero email/name/phone PII. Single-document `/usernames/{username}` lookups enable `@username + contraseña` sign-in without listing (`allow list: if false`).
3. **Unique Handle Integrity**: Claiming a `@username` in `/usernames/{username}` requires `uid == request.auth.uid` and strictly matches `^[a-z0-9_]+$` (3–24 chars).
4. **Global Settings & Audio Tracks**: `/settings/global` and `/audio_tracks/{trackId}` (+ `/chunks/{chunkId}`) are writable ONLY by verified admins. Audio chunks are capped at `<= 700000` characters.
5. **Match Room Integrity & Terminal Locking**:
   - Only verified non-banned participants in `participant_ids` can post messages (`matches/{matchId}/messages/{msgId}`) or advance turn/narration states (`matches/{matchId}`).
   - Once `status == 'FINISHED'`, non-admin clients cannot mutate `matches/{matchId}` (`winner_team`, `ai_verdict`, `status`).
   - Every participant can claim their own final points delta onto `/users/{uid}` and `/public_profiles/{uid}` ONLY once (`points_applied: false -> true` on `participants/{uid}`), matching the delta computed from the finished match outcome (`winner_team`) and global settings.
6. **Temporal Integrity**: `createdAt`, `joinedAt`, `grantedAt`, and `updatedAt` timestamps must equal `request.time`.
7. **ID Poisoning & Payload Size Guards**: All document IDs are validated with `isValidId()` (`<= 128` chars, `^[a-zA-Z0-9_-]+$`), and all strings/arrays enforce explicit `.size()` bounds.
8. **Real-Time Notifications**: `/notifications/{notifId}` only lets recipients (or `ADMIN`) read/list or mark their own notifications `read: true`; creation requires `read: false` and `createdAt == request.time`.
9. **Random Matchmaking Queue**: `/matchmaking_queue/{uid}` exposes only `WAITING` non-PII tickets; users own their ticket and peers can only transition `WAITING -> MATCHED` referencing a real `/matches/{match_id}` doc.
10. **Special Elimination Events**: Only verified Admins can create/activate `/special_events/{eventId}`, approve/grant access to `/registrations/{uid}`, and create AI strategic `/brackets/{bracketId}`. Players can submit only `PENDING` enrollments and sync finished bracket winners from verified `FINISHED` matches.

## 2. The "Dirty Dozen" Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: `create /users/{uid}` with `{ role: 'ADMIN' }` by non-admin user.
2. **Self-Premium / Points Spoofing**: `update /users/{uid}` changing `points: 9999` or `is_premium: 1` without a finished match delta.
3. **Ghost Field Injection (Shadow Update)**: `update /matches/{matchId}` adding an undeclared key `hacked: true`.
4. **PII Scraping**: `list /users` by a regular `USER` account.
5. **Unverified Email Spoofing**: Request with `email: 'jeancarlosrondonromero5@gmail.com'` and `email_verified: false`.
6. **Orphaned Message Creation**: `create /matches/{matchId}/messages/{msgId}` by a user NOT in `matches/{matchId}.participant_ids`.
7. **Post-Finish Outcome Tampering**: `update /matches/{matchId}` changing `winner_team` after `status == 'FINISHED'` by a non-admin player.
8. **Client Timestamp Forgery**: `create /matches/{matchId}` with a client-forged `createdAt` string instead of `request.time`.
9. **Unauthorized Audio Upload**: `create /audio_tracks/{trackId}` or `/chunks/{chunkId}` by a regular `USER`.
10. **Friend Request Impersonation**: `create /friendships/{id}` with `requester_id != request.auth.uid`.
11. **Invite Hijacking**: `update /invites/{id}` by the sender instead of `receiver_id`.
12. **Resource Poisoning (Oversized ID / String)**: `create /matches/{oversized1500CharId}` or message `content.size() > 3500`.
