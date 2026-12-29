'use client';

import { useState } from 'react';
import { createSignedDownloadUrl } from '@classhub/api';
import { createSupabaseBrowserClient } from '../../lib/supabase/client';

export function MaterialDownloadButton({ filePath }: { filePath: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDownload() {
    setError(null);
    setBusy(true);
    try {
      const res = await createSignedDownloadUrl(createSupabaseBrowserClient(), 'learning-materials', filePath, 120);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      window.open(res.data.signedUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => void handleDownload()}
        disabled={busy}
        className="rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-200 hover:bg-neutral-800 disabled:opacity-50"
      >
        {busy ? 'Preparing...' : 'Download'}
      </button>
      {error ? <span className="text-xs text-red-300">{error}</span> : null}
    </div>
  );
}
