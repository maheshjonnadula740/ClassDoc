import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignmentSectionTargetSchema,
  createSubjectSchema,
  createTimetableEntrySchema,
  registerDeviceTokenSchema,
} from '@classhub/shared';
import {
  buildAssignmentSubmissionPath,
  buildLearningMaterialPath,
  buildOfficialTimetablePath,
  buildProfileAvatarPath,
  buildSectionBrandingPath,
  validateStorageFile,
} from '../src/index.ts';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';

test('Phase 3A Zod schemas validate domain constraints', () => {
  assert.equal(
    createSubjectSchema.safeParse({ department_id: U1, code: 'CS101', name: 'Algorithms' }).success,
    true
  );

  const badDates = assignmentSectionTargetSchema.safeParse({
    assignment_id: U1,
    subject_id: U2,
    section_id: U3,
    academic_term_id: U1,
    opens_at: '2026-05-10T10:00:00Z',
    due_at: '2026-05-01T10:00:00Z',
  });
  assert.equal(badDates.success, false);

  const badTimes = createTimetableEntrySchema.safeParse({
    timetable_version_id: U1,
    section_id: U2,
    academic_term_id: U3,
    subject_id: U1,
    day_of_week: 1,
    starts_at: '11:00',
    ends_at: '10:00',
  });
  assert.equal(badTimes.success, false);

  assert.equal(
    registerDeviceTokenSchema.safeParse({ platform: 'android', push_token: 'fcm-token-abc' }).success,
    true
  );
});

test('Storage path builders enforce UUIDs and prevent path traversal', () => {
  assert.equal(
    buildLearningMaterialPath(U1, U2, U3, 'lecture 1.pdf'),
    `${U1}/${U2}/${U3}/lecture_1.pdf`
  );
  assert.equal(
    buildAssignmentSubmissionPath(U1, U2, U3, 'answer.pdf'),
    `${U1}/${U2}/${U3}/answer.pdf`
  );
  assert.equal(buildOfficialTimetablePath(U1, U2, 'tt.pdf'), `${U1}/${U2}/tt.pdf`);
  assert.equal(buildProfileAvatarPath(U1, 'avatar.png'), `${U1}/avatar.png`);
  assert.equal(buildSectionBrandingPath(U1, 'logo.webp'), `${U1}/logo.webp`);

  assert.throws(() => buildLearningMaterialPath('not-a-uuid', U2, U3, 'a.pdf'), /Invalid subjectId/);
  assert.throws(() => buildOfficialTimetablePath(U1, U2, '../secret.pdf'), /Invalid storage filename/);
  assert.throws(() => buildProfileAvatarPath(U1, 'a/b.png'), /Invalid storage filename/);
});

test('validateStorageFile enforces bucket MIME types and byte limits', () => {
  assert.equal(validateStorageFile('learning-materials', 'application/pdf', 1024).ok, true);
  assert.equal(validateStorageFile('learning-materials', 'application/x-msdownload', 1024).ok, false);
  assert.equal(validateStorageFile('profile-avatars', 'image/png', 3_000_000).ok, false);
  assert.equal(validateStorageFile('official-timetables', 'image/webp', 1024).ok, false);
  assert.equal(validateStorageFile('official-timetables', 'application/pdf', 0).ok, false);
});
