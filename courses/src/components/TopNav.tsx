'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Bell, Calendar, Search, Sparkles } from 'lucide-react';

interface TopNavProps {
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
}

export function TopNav({ searchQuery = '', onSearchChange }: TopNavProps) {
  const [notifOpen, setNotifOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg-canvas)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 group">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--purple)] text-white shadow-sm transition-transform duration-200 group-hover:-rotate-6">
            <Sparkles className="h-5 w-5" />
          </span>
          <span className="text-lg font-extrabold tracking-tight text-[var(--ink)]">
            LearnSpark
          </span>
        </Link>

        {onSearchChange ? (
          <label className="relative hidden max-w-md flex-1 md:block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search courses, Big Data, SQL..."
              className="w-full rounded-2xl border border-[var(--border)] bg-white py-2.5 pl-10 pr-4 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] outline-none transition focus:border-[var(--purple)] focus:ring-4 focus:ring-[var(--purple-soft)]"
            />
          </label>
        ) : (
          <div className="flex-1" />
        )}

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Notifications and schedule"
              className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--border)] bg-white text-[var(--ink)] transition hover:bg-[var(--yellow-soft)] focus-visible:outline-2 focus-visible:outline-[var(--purple)]"
            >
              <Bell className="h-4.5 w-4.5" />
              <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[var(--orange)] ring-2 ring-white" />
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-72 rounded-2xl border border-[var(--border)] bg-white p-4 shadow-lg">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  <Calendar className="h-3.5 w-3.5 text-[var(--orange)]" />
                  Today&apos;s Schedule
                </div>
                <div className="space-y-2.5 text-sm">
                  <div className="rounded-xl bg-[var(--yellow-soft)] p-3">
                    <p className="font-semibold text-[var(--ink)]">Gradient Boosting &amp; XGBoost</p>
                    <p className="text-xs text-[var(--muted)]">Today · 4:00 PM · 40 min</p>
                  </div>
                  <div className="rounded-xl bg-[var(--purple-soft)] p-3">
                    <p className="font-semibold text-[var(--ink)]">Transactions &amp; Isolation</p>
                    <p className="text-xs text-[var(--muted)]">Tomorrow · 10:30 AM · 34 min</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="flex items-center gap-2.5 rounded-full border border-[var(--border)] bg-white py-1.5 pl-1.5 pr-3.5 transition hover:border-[var(--purple)]"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--yellow)] text-xs font-extrabold text-[var(--ink)]">
              JM
            </span>
            <span className="hidden text-sm font-semibold sm:inline">Mahesh</span>
          </button>
        </div>
      </div>
    </header>
  );
}
