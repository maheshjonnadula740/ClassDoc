'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  FolderOpen,
  BookOpen,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Course, Lesson } from '@/lib/types';
import {
  mergeWithSeedDefaults,
  readCompletedLessons,
  toggleLessonCompletion,
} from '@/lib/progress';
import { TopNav } from './TopNav';

interface CoursePlayerClientProps {
  course: Course;
  lessons: Lesson[];
  initialLessonId?: string;
}

type ReadingTab = 'overview' | 'text' | 'resources';

export function CoursePlayerClient({
  course,
  lessons,
  initialLessonId,
}: CoursePlayerClientProps) {
  const [storedIds, setStoredIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string>(
    lessons.find((l) => l.id === initialLessonId)?.id || lessons[0]?.id || ''
  );
  const [tab, setTab] = useState<ReadingTab>('overview');

  useEffect(() => {
    setStoredIds(readCompletedLessons());
  }, []);

  const completedSet = useMemo(
    () => mergeWithSeedDefaults(course.initialCompletedIds, storedIds),
    [course.initialCompletedIds, storedIds]
  );

  const completedCount = useMemo(
    () => lessons.filter((l) => completedSet.has(l.id)).length,
    [lessons, completedSet]
  );
  const progressPct = Math.min(100, Math.round((completedCount / Math.max(1, course.totalLessons)) * 100));

  const activeIndex = lessons.findIndex((l) => l.id === activeId);
  const activeLesson = lessons[activeIndex] || lessons[0];

  const handleToggleComplete = (lessonId: string) => {
    const next = toggleLessonCompletion(storedIds, lessonId);
    setStoredIds(next);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)]">
      <TopNav />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--muted)] transition hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to dashboard
          </Link>

          <div className="flex items-center gap-3 rounded-full border border-[var(--border)] bg-white px-4 py-1.5 text-xs font-bold">
            <span>
              {completedCount}/{course.totalLessons} lessons done
            </span>
            <span className="h-2 w-24 overflow-hidden rounded-full bg-[var(--bg-canvas)]">
              <span
                className="block h-full rounded-full bg-[var(--mint)] transition-all duration-300"
                style={{ width: `${Math.max(progressPct, 4)}%` }}
              />
            </span>
            <span className="text-[var(--mint)]">{progressPct}%</span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr]">
          {/* Left: Video Player + Tabbed Panel */}
          <div className="space-y-5">
            <div className="overflow-hidden rounded-[24px] border border-[var(--border)] bg-[#17161B] shadow-sm">
              {activeLesson ? (
                <div className="aspect-video w-full">
                  <iframe
                    key={activeLesson.id}
                    src={activeLesson.videoUrl}
                    title={activeLesson.title}
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <div className="flex aspect-video items-center justify-center text-white/70">
                  No lesson selected
                </div>
              )}
            </div>

            {activeLesson && (
              <div className="rounded-[24px] border border-[var(--border)] bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="rounded-full bg-[var(--purple-soft)] px-3 py-1 text-xs font-bold text-[var(--purple)]">
                      {course.category}
                    </span>
                    <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight">
                      {activeLesson.title}
                    </h1>
                    <p className="mt-1 flex items-center gap-2 text-xs font-semibold text-[var(--muted)]">
                      <span>{activeLesson.instructor}</span>
                      <span>·</span>
                      <Clock className="h-3.5 w-3.5" />
                      <span>{activeLesson.duration}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleComplete(activeLesson.id)}
                    className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition ${
                      completedSet.has(activeLesson.id)
                        ? 'bg-[var(--mint-soft)] text-[var(--mint)]'
                        : 'bg-[var(--yellow)] text-[var(--ink)] hover:bg-[#F5CA2E]'
                    }`}
                  >
                    {completedSet.has(activeLesson.id) ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Completed
                      </>
                    ) : (
                      <>
                        <Circle className="h-4 w-4" /> Mark complete
                      </>
                    )}
                  </button>
                </div>

                {/* Reading Tabs */}
                <div className="mt-6 flex gap-2 border-b border-[var(--border)] pb-3">
                  {(
                    [
                      ['overview', 'Overview', BookOpen],
                      ['text', 'Text Materials', FileText],
                      ['resources', 'Resources', FolderOpen],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTab(id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                        tab === id
                          ? 'bg-[var(--ink)] text-white'
                          : 'text-[var(--muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>

                <div className="mt-4 text-sm leading-relaxed text-[var(--ink)]">
                  {tab === 'overview' && <p>{activeLesson.summary}</p>}
                  {tab === 'text' && (
                    <p className="whitespace-pre-line">{activeLesson.textMaterial}</p>
                  )}
                  {tab === 'resources' && (
                    <ul className="space-y-2.5">
                      {activeLesson.resources.map((r) => (
                        <li
                          key={r.id}
                          className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--bg-canvas)]/60 px-4 py-3"
                        >
                          <div>
                            <p className="font-bold text-[var(--ink)]">{r.label}</p>
                            <p className="text-xs text-[var(--muted)]">
                              {r.kind} · {r.size}
                            </p>
                          </div>
                          <a
                            href={r.url}
                            className="rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[var(--purple)] ring-1 ring-[var(--border)] transition hover:bg-[var(--purple-soft)]"
                          >
                            Open
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Prev / Next Navigation */}
                <div className="mt-6 flex items-center justify-between border-t border-[var(--border)] pt-4">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => setActiveId(lessons[activeIndex - 1].id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] px-3.5 py-2 text-xs font-bold text-[var(--ink)] transition enabled:hover:bg-[var(--bg-canvas)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" /> Previous
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex >= lessons.length - 1}
                    onClick={() => setActiveId(lessons[activeIndex + 1].id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--purple)] px-3.5 py-2 text-xs font-bold text-white transition enabled:hover:opacity-90 disabled:opacity-40"
                  >
                    Next lesson <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Lesson Switcher Sidebar */}
          <aside className="h-fit rounded-[24px] border border-[var(--border)] bg-white p-5 shadow-sm lg:sticky lg:top-[92px]">
            <h2 className="text-base font-extrabold tracking-tight">{course.title}</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {completedCount} of {course.totalLessons} lessons completed
            </p>

            <ul className="mt-4 space-y-2">
              {lessons.map((lesson, idx) => {
                const isActive = lesson.id === activeLesson?.id;
                const isDone = completedSet.has(lesson.id);

                return (
                  <li key={lesson.id}>
                    <div
                      className={`flex items-start gap-3 rounded-2xl border p-3 transition ${
                        isActive
                          ? 'border-[var(--purple)] bg-[var(--purple-soft)]'
                          : 'border-[var(--border)] hover:bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(lesson.id)}
                        aria-label={`Mark ${lesson.title} ${isDone ? 'incomplete' : 'complete'}`}
                        className="mt-0.5 shrink-0 text-[var(--muted)] transition hover:text-[var(--mint)]"
                      >
                        {isDone ? (
                          <CheckCircle2 className="h-5 w-5 text-[var(--mint)]" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveId(lesson.id);
                          setTab('overview');
                        }}
                        className="flex-1 text-left"
                      >
                        <p className="text-sm font-bold text-[var(--ink)]">
                          {idx + 1}. {lesson.title}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--muted)]">{lesson.duration}</p>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>
      </main>
    </div>
  );
}
