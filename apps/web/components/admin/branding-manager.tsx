'use client';

import { useState, type FormEvent } from 'react';
import {
  getPublicBrandingUrl,
  upsertSectionBranding,
  validateStorageFile,
  type SectionBrandingRecord,
  type SectionRecord,
} from '@classhub/api';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

interface BrandingManagerProps {
  sections: SectionRecord[];
  initialBranding: SectionBrandingRecord[];
}

export function BrandingManager({ sections, initialBranding }: BrandingManagerProps) {
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? '');
  const existing = initialBranding.find((b) => b.section_id === sectionId);

  const [accentColor, setAccentColor] = useState(existing?.accent_color ?? '#2563EB');
  const [welcomeMessage, setWelcomeMessage] = useState(existing?.welcome_message ?? '');
  const [logoPath, setLogoPath] = useState<string | null>(existing?.logo_path ?? null);
  const [bannerPath, setBannerPath] = useState<string | null>(existing?.banner_path ?? null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const supabase = createSupabaseBrowserClient();

  function handleSectionChange(nextId: string) {
    setSectionId(nextId);
    const match = initialBranding.find((b) => b.section_id === nextId);
    setAccentColor(match?.accent_color ?? '#2563EB');
    setWelcomeMessage(match?.welcome_message ?? '');
    setLogoPath(match?.logo_path ?? null);
    setBannerPath(match?.banner_path ?? null);
    setFeedback(null);
  }

  async function uploadAsset(file: File, kind: 'logo' | 'banner') {
    setFeedback(null);
    const check = validateStorageFile('section-branding', file.type, file.size);
    if (!check.ok) {
      setFeedback({ ok: false, text: check.error.message });
      return;
    }

    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('section_id', sectionId);
      formData.append('file', file);
      const res = await fetch('/api/storage/branding-upload', { method: 'POST', body: formData });
      const json = (await res.json().catch(() => ({}))) as { path?: string; error?: string };
      if (!res.ok || !json.path) {
        setFeedback({ ok: false, text: json.error ?? 'Upload failed.' });
        return;
      }
      if (kind === 'logo') setLogoPath(json.path);
      else setBannerPath(json.path);
      setFeedback({ ok: true, text: `Uploaded ${kind} asset.` });
    } finally {
      setBusy(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const res = await upsertSectionBranding(supabase, {
        section_id: sectionId,
        accent_color: accentColor || null,
        welcome_message: welcomeMessage || null,
        logo_path: logoPath,
        banner_path: bannerPath,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error.message });
        return;
      }
      setFeedback({ ok: true, text: 'Saved section branding.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <form onSubmit={handleSave} className="space-y-4 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold">Edit Section Branding</h2>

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

        <div>
          <label htmlFor="brand-section" className="block text-xs font-medium text-neutral-300">
            Section
          </label>
          <select
            id="brand-section"
            value={sectionId}
            onChange={(e) => handleSectionChange(e.target.value)}
            className="mt-1 w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.slug})</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="brand-color" className="block text-xs font-medium text-neutral-300">
            Accent color
          </label>
          <input
            id="brand-color"
            type="text"
            value={accentColor}
            onChange={(e) => setAccentColor(e.target.value)}
            placeholder="#2563EB"
            className="mt-1 w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="brand-welcome" className="block text-xs font-medium text-neutral-300">
            Welcome message
          </label>
          <textarea
            id="brand-welcome"
            rows={3}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            className="mt-1 w-full rounded border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-neutral-300">Logo (PNG/JPEG/WebP, max 2MB)</label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadAsset(file, 'logo');
              }}
              className="mt-1 w-full text-xs text-neutral-400"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-300">Banner (PNG/JPEG/WebP, max 2MB)</label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadAsset(file, 'banner');
              }}
              className="mt-1 w-full text-xs text-neutral-400"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={busy || !sectionId}
          className="w-full rounded bg-neutral-100 py-2 text-sm font-semibold text-neutral-950 disabled:opacity-50"
        >
          {busy ? 'Saving...' : 'Save Branding'}
        </button>
      </form>

      <div className="space-y-4 rounded-lg border border-neutral-800 bg-neutral-900/50 p-5">
        <h2 className="text-base font-semibold">Live Preview</h2>
        <div
          className="space-y-2 rounded-lg border p-4"
          style={{ borderColor: accentColor || '#262626' }}
        >
          <p className="text-xs font-medium uppercase tracking-wider" style={{ color: accentColor || '#a3a3a3' }}>
            {sections.find((s) => s.id === sectionId)?.name ?? 'Section'}
          </p>
          <p className="text-sm text-neutral-200">{welcomeMessage || 'Welcome to your section workspace.'}</p>
          {logoPath ? (
            <p className="truncate text-xs text-neutral-400">
              Logo URL: <code>{getPublicBrandingUrl(supabase, logoPath)}</code>
            </p>
          ) : null}
          {bannerPath ? (
            <p className="truncate text-xs text-neutral-400">
              Banner URL: <code>{getPublicBrandingUrl(supabase, bannerPath)}</code>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
