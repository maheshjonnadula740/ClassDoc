'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, Play, Star, TrendingUp } from 'lucide-react';
import { CATEGORIES, COURSES, LESSONS } from '@/lib/data';
import { CourseAccent } from '@/lib/types';
import { mergeWithSeedDefaults, readCompletedLessons } from '@/lib/progress';
import { TopNav } from './TopNav';
import { AvatarStack } from './AvatarStack';

const ACCENT_STYLES: Record<CourseAccent, { cardBg: string; bar: string; badge: string }> = {
  yellow: {
    cardBg: 'bg-[var(--yellow-soft)]',
    bar: 'bg-[var(--yellow)]',
    badge: 'bg-[var(--yellow)] text-[var(--ink)]',
  },
  orange: {
    cardBg: 'bg-[var(--orange-soft)]',
    bar: 'bg-[var(--orange)]',
    badge: 'bg-[var(--orange)] text-white',
  },
  purple: {
    cardBg: 'bg-[var(--purple-soft)]',
    bar: 'bg-[var(--purple)]',
    badge: 'bg-[var(--purple)] text-white',
  },
};

const STATUS_BADGE: Record<string, string> = {
  completed: 'bg-[var(--mint-soft)] text-[var(--mint)]',
  in_progress: 'bg-[var(--yellow-soft)] text-[#9A6B00]',
  upcoming: 'bg-[var(--purple-soft)] text-[var(--purple)]',
};

const STATUS_LABEL: Record<string, string> = {
  completed: 'Completed',
  in_progress: 'In progress',
  upcoming: 'Upcoming',
};

export function DashboardClient() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [showAllLessons, setShowAllLessons] = useState(false);
  const [completedIds, setCompletedIds] = useState<string[]>([]);

  useEffect(() => {
    setCompletedIds(readCompletedLessons());
  }, []);

  const continueCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return COURSES.filter((c) => c.continueLearning).filter(
      (c) => !q || `${c.title} ${c.category} ${c.instructor}`.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const recommendedCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return COURSES.filter((c) => {
      if (selectedCategory !== 'All' && c.category !== selectedCategory) return false;
      if (q && !`${c.title} ${c.subtitle} ${c.category} ${c.tags.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [searchQuery, selectedCategory]);

  const visibleLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = LESSONS.filter(
      (l) => !q || `${l.title} ${l.instructor}`.toLowerCase().includes(q)
    );
    return showAllLessons ? list : list.slice(0, 5);
  }, [searchQuery, showAllLessons]);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)]">
      <TopNav searchQuery={searchQuery} onSearchChange={setSearchQuery} />

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10">
        {/* Welcome Hero */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-[var(--yellow-soft)] px-3 py-1 text-xs font-bold text-[#8A5F00]">
              <TrendingUp className="h-3.5 w-3.5" />
              3-day learning streak
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              Welcome back, Mahesh!
            </h1>
            <p className="mt-1.5 text-sm text-[var(--muted)] sm:text-base">
              Pick up where you left off or explore new Computer Science tracks.
            </p>
          </div>
          <Link
            href="/courses/microsoft-future-ready-big-data"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-[var(--ink)] px-5 py-3 text-sm font-bold text-white transition hover:-translate-y-0.5 hover:bg-[var(--purple)]"
          >
            Explore Big Data
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* Continue Learning */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-tight">Continue Learning</h2>
            <span className="text-xs font-semibold text-[var(--muted)]">
              {continueCourses.length} active tracks
            </span>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {continueCourses.map((course) => {
              const style = ACCENT_STYLES[course.accent];
              const doneSet = mergeWithSeedDefaults(course.initialCompletedIds, completedIds);
              const doneCount = LESSONS.filter(
                (l) => l.courseSlug === course.slug && doneSet.has(l.id)
              ).length;
              const pct = Math.min(100, Math.round((doneCount / course.totalLessons) * 100));

              return (
                <article
                  key={course.slug}
                  className="flex flex-col justify-between rounded-[24px] border border-[var(--border)] bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
                >
                  <div>
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <span className={`rounded-full px-3 py-1 text-xs font-bold ${style.badge}`}>
                        {course.category}
                      </span>
                      <span className="flex items-center gap-1 text-xs font-bold text-[var(--ink)]">
                        <Star className="h-3.5 w-3.5 fill-[var(--yellow)] text-[var(--yellow)]" />
                        {course.rating}
                      </span>
                    </div>

                    <h3 className="text-lg font-extrabold tracking-tight">{course.title}</h3>
                    <p className="mt-1.5 text-sm text-[var(--muted)]">{course.subtitle}</p>

                    <div className="mt-5">
                      <div className="mb-2 flex items-center justify-between text-xs font-bold">
                        <span className="text-[var(--ink)]">
                          {doneCount}/{course.totalLessons} lessons
                        </span>
                        <span className="text-[var(--muted)]">{pct}%</span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
                          style={{ width: `${Math.max(pct, 6)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
                    <AvatarStack colors={course.avatarColors} totalCount={course.enrolledCount} />
                    <Link
                      href={`/courses/${course.slug}`}
                      className="inline-flex items-center gap-2 rounded-2xl bg-[var(--ink)] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[var(--purple)]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Continue
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Upcoming Lessons */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-tight">Upcoming Lessons</h2>
            <button
              type="button"
              onClick={() => setShowAllLessons((v) => !v)}
              className="text-sm font-bold text-[var(--purple)] transition hover:underline"
            >
              {showAllLessons ? 'Show fewer' : 'View all lessons'}
            </button>
          </div>

          <div className="overflow-hidden rounded-[22px] border border-[var(--border)] bg-white shadow-sm">
            <div className="divide-y divide-[var(--border)]">
              {visibleLessons.map((lesson) => {
                const course = COURSES.find((c) => c.slug === lesson.courseSlug);
                const doneSet = mergeWithSeedDefaults(course?.initialCompletedIds || [], completedIds);
                const isDone = doneSet.has(lesson.id);
                const effectiveStatus = isDone ? 'completed' : lesson.status;

                return (
                  <Link
                    key={lesson.id}
                    href={`/courses/${lesson.courseSlug}?lesson=${lesson.id}`}
                    className="flex flex-col gap-3 px-5 py-4 transition hover:bg-[var(--bg-canvas)]/70 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-3.5">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xs font-extrabold text-[var(--ink)]"
                        style={{ backgroundColor: lesson.instructorColor }}
                      >
                        {lesson.instructorInitials}
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-[var(--ink)]">{lesson.title}</h3>
                        <p className="text-xs text-[var(--muted)]">
                          {lesson.instructor} · {lesson.scheduledAt}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pl-[54px] sm:pl-0">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--muted)]">
                        <Clock className="h-3.5 w-3.5" />
                        {lesson.duration}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_BADGE[effectiveStatus]}`}
                      >
                        {STATUS_LABEL[effectiveStatus]}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        {/* Recommended for You */}
        <section>
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <h2 className="text-xl font-extrabold tracking-tight">Recommended for You</h2>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    selectedCategory === cat
                      ? 'bg-[var(--purple)] text-white shadow-sm'
                      : 'border border-[var(--border)] bg-white text-[var(--muted)] hover:border-[var(--purple)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {recommendedCourses.map((course) => {
              const style = ACCENT_STYLES[course.accent];
              return (
                <Link
                  key={course.slug}
                  href={`/courses/${course.slug}`}
                  className="group flex flex-col justify-between rounded-[24px] border border-[var(--border)] bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
                >
                  <div>
                    <div
                      className={`mb-4 flex h-28 flex-col justify-between rounded-[18px] p-4 ${style.cardBg}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink)]">
                          {course.category}
                        </span>
                        <span className="text-[11px] font-bold text-[var(--ink)]">
                          {course.level}
                        </span>
                      </div>
                      <span className="text-xs font-bold text-[var(--ink)]">
                        {course.totalLessons} lessons · {course.durationLabel}
                      </span>
                    </div>

                    <h3 className="text-base font-extrabold tracking-tight text-[var(--ink)] group-hover:text-[var(--purple)]">
                      {course.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                      {course.subtitle}
                    </p>
                  </div>

                  <div className="mt-5 border-t border-[var(--border)] pt-3.5">
                    <AvatarStack
                      colors={course.avatarColors}
                      totalCount={course.enrolledCount}
                      label="They are already studying"
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
