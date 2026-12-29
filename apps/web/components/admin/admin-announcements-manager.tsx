'use client';

import { useState, type FormEvent } from 'react';
import {
  createAnnouncement,
  updateAnnouncementStatus,
  type AcademicTermRecord,
  type AnnouncementRecord,
} from '@classhub/api';
import type { PublishStatus } from '@classhub/shared';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

interface AdminAnnouncementsManagerProps {
  actorId: string;
  terms: AcademicTermRecord[];
  initialAnnouncements: AnnouncementRecord[];
}

export function AdminAnnouncementsManager({
  actorId,
  terms,
  initialAnnouncements,
}: AdminAnnouncementsManagerProps) {
  const [announcements, setAnnouncements] = useState(initialAnnouncements);
  const [termId, setTermId] = useState(terms.find((t) => t.is_active)?.id ?? terms[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await createAnnouncement(createSupabaseBrowserClient(), {
      academic_term_id: termId,
      created_by: actorId,
      title,
      body,
      is_global: true,
      status,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setAnnouncements([res.data, ...announcements]);
    setTitle('');
    setBody('');
    setFeedback({ ok: true, text: `Created global announcement "${res.data.title}".` });
  }

  async function handleStatusChange(id: string, nextStatus: PublishStatus) {
    setFeedback(null);
    const res = await updateAnnouncementStatus(createSupabaseBrowserClient(), id, nextStatus);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setAnnouncements(announcements.map((a) => (a.id === id ? res.data : a)));
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold">New Global Announcement</h2>
        {feedback ? (
          <div
            role="status"
            className={`rounded border px-3 py-2 text-xs ${
              feedback.ok
                ? 'border-emerald-800/70 bg-emerald-950/40 text-emerald-200'
                : 'border-red-800/70 bg-red-950/50 text-red-200'
            }`}
          >
            {feedback.text}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <select
            value={termId}
            onChange={(e) => setTermId(e.target.value)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            {terms.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as PublishStatus)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            <option value="draft">Draft</option>
            <option value="published">Published</option>
          </select>
        </div>

        <input
          type="text"
          required
          placeholder="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
        />
        <textarea
          required
          rows={3}
          placeholder="Announcement body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
        />
        <button type="submit" className="rounded bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950">
          Save Global Announcement
        </button>
      </form>

      <div className="space-y-3">
        {announcements.map((a) => (
          <div key={a.id} className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-neutral-100">{a.title}</h3>
                <span className="rounded bg-neutral-800 px-2 py-0.5 text-xs text-neutral-300">{a.status}</span>
                {a.is_global ? (
                  <span className="rounded bg-sky-950 px-2 py-0.5 text-xs text-sky-200">Global</span>
                ) : null}
              </div>
              <p className="text-sm text-neutral-400">{a.body}</p>
            </div>
            <div className="flex gap-2">
              {a.status !== 'published' ? (
                <button
                  type="button"
                  onClick={() => void handleStatusChange(a.id, 'published')}
                  className="rounded border border-neutral-700 px-2.5 py-1 text-xs hover:bg-neutral-800"
                >
                  Publish
                </button>
              ) : null}
              {a.status !== 'archived' ? (
                <button
                  type="button"
                  onClick={() => void handleStatusChange(a.id, 'archived')}
                  className="rounded border border-neutral-700 px-2.5 py-1 text-xs hover:bg-neutral-800"
                >
                  Archive
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
