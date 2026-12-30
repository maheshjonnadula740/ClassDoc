const STORAGE_KEY = 'learnspark_completed_lessons_v1';

export function readCompletedLessons(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function writeCompletedLessons(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // Ignore storage quota errors
  }
}

export function toggleLessonCompletion(currentIds: string[], lessonId: string): string[] {
  const next = currentIds.includes(lessonId)
    ? currentIds.filter((id) => id !== lessonId)
    : [...currentIds, lessonId];
  writeCompletedLessons(next);
  return next;
}

export function mergeWithSeedDefaults(seedIds: string[], storedIds: string[]): Set<string> {
  return new Set([...seedIds, ...storedIds]);
}
