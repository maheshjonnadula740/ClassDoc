export type CourseAccent = 'yellow' | 'orange' | 'purple';

export type LessonStatus = 'upcoming' | 'in_progress' | 'completed';

export interface Resource {
  id: string;
  label: string;
  kind: 'PDF' | 'Notebook' | 'Repo' | 'Slides';
  size: string;
  url: string;
}

export interface Lesson {
  id: string;
  courseSlug: string;
  title: string;
  duration: string;
  instructor: string;
  instructorInitials: string;
  instructorColor: string;
  scheduledAt: string;
  status: LessonStatus;
  videoUrl: string;
  summary: string;
  textMaterial: string;
  resources: Resource[];
}

export interface Course {
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: 'Beginner' | 'Intermediate' | 'Advanced';
  accent: CourseAccent;
  totalLessons: number;
  initialCompletedIds: string[];
  enrolledCount: number;
  rating: number;
  durationLabel: string;
  featured?: boolean;
  continueLearning?: boolean;
  instructor: string;
  instructorInitials: string;
  avatarColors: string[];
  tags: string[];
}
