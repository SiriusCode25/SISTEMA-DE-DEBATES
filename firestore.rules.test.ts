import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Static structural verification of the "Dirty Dozen" invariants in firestore.rules
const rulesSource = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('Dirty Dozen #1-2: Self-admin & privilege escalation are blocked by role/is_premium/points checks', () => {
  assert.match(rulesSource, /!isBootstrappedAdminEmail\(\) && incoming\(\)\.role == 'USER'/);
  assert.match(rulesSource, /incoming\(\)\.points == 0/);
  assert.match(rulesSource, /getAfter\(\/databases\/\$\(database\)\/documents\/matches\/.*points_applied == true/);
});

test('Dirty Dozen #3: Shadow updates blocked via keys().hasOnly and affectedKeys().hasOnly', () => {
  assert.match(rulesSource, /keys\(\)\.hasOnly\(/);
  assert.match(rulesSource, /affectedKeys\(\)\.hasOnly\(/);
});

test('Dirty Dozen #4-5: PII isolation on /users, list disabled on /usernames, and email_verified check on Admin', () => {
  assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSource, /match \/users\/\{uid\}[\s\S]*allow list: if isAdmin\(\)/);
  assert.match(rulesSource, /match \/usernames\/\{username\}[\s\S]*allow list: if false/);
  assert.match(rulesSource, /match \/public_profiles\/\{uid\}/);
});

test('Dirty Dozen #6-12: Master Gate, terminal state locking, timestamp integrity, null-safe friendship get, and ID guards', () => {
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rulesSource, /match \/friendships\/\{friendshipId\}[\s\S]*resource == null \|\| request\.auth\.uid in existing\(\)\.users/);
  assert.match(rulesSource, /existing\(\)\.status != 'FINISHED'/);
  assert.match(rulesSource, /== request\.time/);
  assert.match(rulesSource, /id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
});

test('Regression: public_profiles and audio chunks allow list rules do not break collection queries with unqueried resource.data predicates', () => {
  assert.match(rulesSource, /match \/public_profiles\/\{uid\}[\s\S]*?allow list: if isSignedIn\(\);/);
  assert.doesNotMatch(rulesSource, /match \/chunks\/\{chunkId\}[\s\S]*?allow list:[\s\S]*?existing\(\)\.index/);
});

test('Notifications, Matchmaking Queue, and Special Events enforce ownership, recipient scoping, and Admin governance', () => {
  assert.match(rulesSource, /match \/notifications\/\{notifId\}[\s\S]*?incoming\(\)\.read == false[\s\S]*?incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['read'\]\)/);
  assert.match(rulesSource, /match \/matchmaking_queue\/\{uid\}[\s\S]*?allow list: if isSignedIn\(\) && existing\(\)\.status == 'WAITING';/);
  assert.match(rulesSource, /match \/special_events\/\{eventId\}[\s\S]*?allow create: if isAdmin\(\)/);
  assert.match(rulesSource, /match \/registrations\/\{uid\}[\s\S]*?incoming\(\)\.status == 'PENDING'/);
  assert.match(rulesSource, /match \/brackets\/\{bracketId\}[\s\S]*?allow create: if isAdmin\(\)/);
});

test('Phone number on /users and WhatsApp group URL on /settings are enforced cleanly', () => {
  assert.match(rulesSource, /'phone_number'/);
  assert.match(rulesSource, /!isBootstrappedAdminEmail\(\) \? \('phone_number' in incoming\(\)\) : true/);
  assert.match(rulesSource, /'whatsapp_group_url'/);
  assert.match(rulesSource, /data\.whatsapp_group_url is string && data\.whatsapp_group_url\.size\(\) <= 300/);
});

test('Feedback, Broadcast Announcements, and CANCELLED room/event transitions are guarded cleanly', () => {
  assert.match(rulesSource, /match \/feedback\/\{feedbackId\}[\s\S]*incoming\(\)\.status == 'PENDING'[\s\S]*allow update: if isAdmin\(\)/);
  assert.match(rulesSource, /match \/announcements\/\{announcementId\}[\s\S]*allow list: if isSignedIn\(\);[\s\S]*allow create: if isAdmin\(\)/);
  assert.match(rulesSource, /incoming\(\)\.status == 'CANCELLED'/);
  assert.match(rulesSource, /data\.status in \['REGISTRATION', 'IN_PROGRESS', 'FINISHED', 'CANCELLED'\]/);
});



