import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { clampCurriculumPayload } from './lib/curriculum-engine';
import { DEMO_CURRICULUM } from './lib/seed-data';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');

test('firestore.rules enforces Global Safety Net, Eight Pillars, and Dirty Dozen defenses', () => {
  // 1. Default deny catch-all
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  // 2. Verified email requirement on writes
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  // 3. ID poisoning regex guard
  assert.match(rulesText, /function isValidId\(id\)/);
  assert.match(rulesText, /isValidId\(curriculumId\)/);
  assert.match(rulesText, /isValidId\(turnId\)/);
  // 4. Anti-shadow-field strict keys + action-based affectedKeys().hasOnly()
  assert.match(rulesText, /data\.keys\(\)\.hasAll\(/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  // 5. Master Gate parent lookup on subcollection
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/curricula\/\$\(curriculumId\)\)\.data\.ownerId == request\.auth\.uid/);
  // 6. Immutable turn audit log (no client updates)
  assert.match(rulesText, /allow update: if false;/);
  // 7. Temporal integrity via request.time
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
});

test('clampCurriculumPayload enforces volumetric limits synced with firebase-blueprint.json', () => {
  const oversized = {
    ...DEMO_CURRICULUM,
    title: 'A'.repeat(500),
    academicAxis: 'B'.repeat(2000),
    turnCount: 9999,
    activePlane: 9 as unknown as 1,
  };

  const clamped = clampCurriculumPayload(oversized, 'uid_123!@#invalid');
  assert.equal(clamped.ownerId, 'uid_123invalid');
  assert.equal(clamped.title.length, 200);
  assert.equal(clamped.academicAxis.length, 1200);
  assert.equal(clamped.turnCount, 500);
  assert.equal(clamped.activePlane, 4);
});
