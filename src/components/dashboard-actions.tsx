'use client';

/**
 * Header action bar shown at the top of the Overview page.
 *
 *   [Upload 1040]  [Generate roadmap]
 *
 * - Upload opens a hidden file input and POSTs to /api/upload. On success the
 *   page reloads so the server component re-fetches the new return.
 * - Generate Roadmap POSTs to /api/roadmap; on success it reloads. Disabled
 *   until at least one return is on file.
 */
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Upload, Sparkles } from 'lucide-react';

interface Props {
  hasReturn: boolean;
}

export default function DashboardActions({ hasReturn }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      if (res.status === 401) {
        window.location.href = '/signin?next=/dashboard';
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? 'Upload failed');
      }
      // Force a server re-render so the dashboard reflects the new return + wiped state.
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function onGenerate() {
    setError(null);
    setGenerating(true);
    try {
      const res = await fetch('/api/roadmap', {
        method: 'POST',
        body: JSON.stringify({ horizonYears: 5 }),
      });
      if (res.status === 401) {
        window.location.href = '/signin?next=/dashboard';
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? 'Generation failed');
      }
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf"
        onChange={onPickFile}
        className="hidden"
      />
      <button
        onClick={() => fileRef.current?.click()}
        disabled={uploading || generating}
        className="btn-outline"
        title="Replaces any previously uploaded return and clears prior recommendations"
      >
        {uploading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Uploading…
          </>
        ) : (
          <>
            <Upload className="h-4 w-4 mr-2" /> {hasReturn ? 'Replace 1040' : 'Upload 1040'}
          </>
        )}
      </button>

      <button
        onClick={onGenerate}
        disabled={!hasReturn || uploading || generating}
        className="btn-primary"
        title={hasReturn ? 'Run the rule engine + RAG narration pipeline' : 'Upload a 1040 first'}
      >
        {generating ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Generating…
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4 mr-2" /> Generate roadmap
          </>
        )}
      </button>

      {error && <p className="text-sm text-destructive ml-2">{error}</p>}
    </div>
  );
}
