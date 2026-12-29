'use client';

import { useState, type FormEvent } from 'react';
import {
  addAnnouncementSectionTarget,
  createAnnouncement,
  updateAnnouncementStatus,
  type AnnouncementRecord,
  type FacultyAssignmentRecord,
  type SectionRecord,
} from '@classhub/api';
import type { PublishStatus } from '@classhub/shared';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

interface FacultyAnnouncementsManagerProps {
  actorId: string;
  assignments: FacultyAssignmentRecord[];
  sections: SectionRecord[];
  initialAnnouncements: AnnouncementRecord[];
}

export function FacultyAnnouncementsManager({
  actorId,
  assignments,
  sections,
  initialAnnouncements,
}: FacultyAnnouncementsManagerProps) {
  const supabase = createSupabaseBrowserClient();
  const [announcements, setAnnouncements] = useState(initialAnnouncements);
  const [sectionId, setSectionId] = useState(assignments[0]?.section_id ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const uniqueSections = Array.from(new Set(assignments.map((a) => a.section_id))).map((id) => ({
    id,
    name: sections.find((s) => s.id === id)?.name ?? id,
    termId: assignments.find((a) => a.section_id === id)?.academic_term_id ?? '',
  }));

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const chosen = uniqueSections.find((s) => s.id === sectionId);
    if (!chosen) {
      setFeedback({ ok: false, text: 'Select an assigned section.' });
      return;
    }

    const res = await createAnnouncement(supabase, {
      academic_term_id: chosen.termId,
      created_by: actorId,
      title,
      body,
      is_global: false,
      status,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }

    const targetRes = await addAnnouncementSectionTarget(supabase, {
      announcement_id: res.data.id,
      section_id: chosen.id,
      academic_term_id: chosen.termId,
    });
    if (!targetRes.ok) {
      setFeedback({ ok: false, text: targetRes.error.message });
      return;
    }

    setAnnouncements([res.data, ...announcements]);
    setTitle('');
    setBody('');
    setFeedback({ ok: true, text: `Created section announcement "${res.data.title}".` });
  }

  async function handleStatus(id: string, nextStatus: PublishStatus) {
    setFeedback(null);
    const res = await updateAnnouncementStatus(supabase, id, nextStatus);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error.message });
      return;
    }
    setAnnouncements(announcements.map((a) => (a.id === id ? res.data : a)));
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="space-y-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold">New Section Announcement</h2>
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
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value)}
            className="rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            {uniqueSections.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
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
          Save Section Announcement
        </button>
      </form>

      <div className="space-y-3">
        {announcements.map((a) => (
          <div key={a.id} className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-neutral-800 bg-neutral-900/40 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-neutral-100">{a.title}</h3>
                <span className="rounded bg-neutral-800 px-2 py-0.5 text-xs text-neutral-300">{a.status}</span>
              </div>
              <p className="text-sm text-neutral-400">{a.body}</p>
            </div>
            <div className="flex gap-2">
              {a.status !== 'published' ? (
                <button
                  type="button"
                  onClick={() => void handleStatus(a.id, 'published')}
                  className="rounded border border-neutral-700 px-2.5 py-1 text-xs hover:bg-neutral-800"
                >
                  Publish
                </button>
              ) : null}
              {a.status !== 'archived' ? (
                <button
                  type="button"
                  onClick={() => void handleStatus(a.id, 'archived')}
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
