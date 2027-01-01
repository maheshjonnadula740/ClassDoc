import { notFound } from 'next/navigation';
import { COURSES, getCourseBySlug, getLessonsForCourse } from '@/lib/data';
import { CoursePlayerClient } from '@/components/CoursePlayerClient';

export function generateStaticParams() {
  return COURSES.map((course) => ({ slug: course.slug }));
}

export default async function CoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lesson?: string }>;
}) {
  const { slug } = await params;
  const { lesson } = await searchParams;
  const course = getCourseBySlug(slug);
  if (!course) notFound();

  const lessons = getLessonsForCourse(slug);
  return <CoursePlayerClient course={course} lessons={lessons} initialLessonId={lesson} />;
}
