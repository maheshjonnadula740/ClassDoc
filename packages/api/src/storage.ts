import type { SupabaseClient } from '@supabase/supabase-js';
import { fail, ok, type ApiResult } from './errors.ts';

export type PrivateBucket =
  | 'learning-materials'
  | 'assignment-submissions'
  | 'official-timetables'
  | 'profile-avatars';

export type StorageBucket = PrivateBucket | 'section-branding';

interface BucketPolicy {
  maxBytes: number;
  allowedMimeTypes: readonly string[];
}

export const STORAGE_BUCKET_POLICIES: Record<StorageBucket, BucketPolicy> = {
  'learning-materials': {
    maxBytes: 26_214_400,
    allowedMimeTypes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'image/png',
      'image/jpeg',
      'image/webp',
    ],
  },
  'assignment-submissions': {
    maxBytes: 20_971_520,
    allowedMimeTypes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'image/png',
      'image/jpeg',
      'image/webp',
    ],
  },
  'official-timetables': {
    maxBytes: 10_485_760,
    allowedMimeTypes: ['application/pdf', 'image/png', 'image/jpeg'],
  },
  'profile-avatars': {
    maxBytes: 2_097_152,
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  },
  'section-branding': {
    maxBytes: 2_097_152,
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, label: string): string {
  if (!UUID_RE.test(value)) {
    throw new Error(`Invalid ${label} UUID`);
  }
  return value.toLowerCase();
}

export function sanitizeStorageFileName(filename: string): string {
  const trimmed = filename.trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    throw new Error('Invalid storage filename');
  }
  const safe = trimmed.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safe || safe === '.' || safe === '..') {
    throw new Error('Invalid storage filename');
  }
  return safe;
}

export function buildLearningMaterialPath(
  subjectId: string,
  academicTermId: string,
  materialId: string,
  filename: string
): string {
  return `${assertUuid(subjectId, 'subjectId')}/${assertUuid(academicTermId, 'academicTermId')}/${assertUuid(materialId, 'materialId')}/${sanitizeStorageFileName(filename)}`;
}

export function buildAssignmentSubmissionPath(
  sectionId: string,
  assignmentId: string,
  submissionId: string,
  filename: string
): string {
  return `${assertUuid(sectionId, 'sectionId')}/${assertUuid(assignmentId, 'assignmentId')}/${assertUuid(submissionId, 'submissionId')}/${sanitizeStorageFileName(filename)}`;
}

export function buildOfficialTimetablePath(
  sectionId: string,
  timetableVersionId: string,
  filename: string
): string {
  return `${assertUuid(sectionId, 'sectionId')}/${assertUuid(timetableVersionId, 'timetableVersionId')}/${sanitizeStorageFileName(filename)}`;
}

export function buildProfileAvatarPath(profileId: string, filename: string): string {
  return `${assertUuid(profileId, 'profileId')}/${sanitizeStorageFileName(filename)}`;
}

export function buildSectionBrandingPath(sectionId: string, filename: string): string {
  return `${assertUuid(sectionId, 'sectionId')}/${sanitizeStorageFileName(filename)}`;
}

export function validateStorageFile(
  bucket: StorageBucket,
  mimeType: string,
  sizeBytes: number
): ApiResult<{ bucket: StorageBucket; mimeType: string; sizeBytes: number }> {
  const policy = STORAGE_BUCKET_POLICIES[bucket];
  if (!policy.allowedMimeTypes.includes(mimeType)) {
    return fail('validation_error', `Unsupported file type for ${bucket}.`);
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > policy.maxBytes) {
    return fail('validation_error', `File size exceeds the allowed limit for ${bucket}.`);
  }
  return ok({ bucket, mimeType, sizeBytes });
}

export type StorageFileBody = Parameters<ReturnType<SupabaseClient['storage']['from']>['upload']>[1];

export async function uploadPrivateObject(
  client: SupabaseClient,
  bucket: PrivateBucket,
  path: string,
  fileBody: StorageFileBody,
  options: { contentType: string; sizeBytes: number; upsert?: boolean }
): Promise<ApiResult<{ path: string }>> {
  const check = validateStorageFile(bucket, options.contentType, options.sizeBytes);
  if (!check.ok) return check;

  if (/(^|\/)\.\.(\/|$)/.test(path)) {
    return fail('validation_error', 'Path traversal is not allowed.');
  }

  const { data, error } = await client.storage.from(bucket).upload(path, fileBody, {
    contentType: options.contentType,
    upsert: options.upsert ?? false,
  });

  if (error || !data) {
    return fail('forbidden', 'Unable to upload file to storage.');
  }

  return ok({ path: data.path });
}

export async function createSignedDownloadUrl(
  client: SupabaseClient,
  bucket: PrivateBucket,
  path: string,
  expiresInSeconds = 120
): Promise<ApiResult<{ signedUrl: string; expiresInSeconds: number }>> {
  const clampedTtl = Math.min(300, Math.max(1, Math.floor(expiresInSeconds)));
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, clampedTtl);

  if (error || !data?.signedUrl) {
    return fail('forbidden', 'Unable to generate signed download URL.');
  }

  return ok({ signedUrl: data.signedUrl, expiresInSeconds: clampedTtl });
}

export function getPublicBrandingUrl(client: SupabaseClient, path: string): string {
  const { data } = client.storage.from('section-branding').getPublicUrl(path);
  return data.publicUrl;
}
