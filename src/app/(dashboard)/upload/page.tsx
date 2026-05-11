'use client';

import { useState } from 'react';
import { Upload, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';

interface UploadResult {
  returnId: string;
  taxYear: number;
  parsingConfidence: number;
  needsReview: boolean;
  headline: { agi: number; taxableIncome: number; totalTax: number; effectiveRate: number };
  lineItems: Array<{ code: string; label: string; value: number | null; confidence: number; source: string }>;
}

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    setBusy(false);
    if (res.status === 401) {
      window.location.href = '/signin?next=/upload';
      return;
    }
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? 'Upload failed.');
      return;
    }
    setResult(await res.json());
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Upload Form 1040</h1>
        <p className="text-sm text-muted-foreground mt-1">
          PDF only · 8 MB max · Regex-first parser, LLM fills gaps · Replaces any prior upload.
        </p>
      </header>

      <form onSubmit={submit} className="card space-y-4">
        <label className="block">
          <span className="text-sm font-medium">PDF file</span>
          <input
            type="file"
            accept="application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="mt-2 block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground file:px-3 file:py-2"
          />
        </label>

        <button disabled={!file || busy} className="btn-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
          {busy ? 'Parsing…' : 'Upload and parse'}
        </button>

        {error && (
          <p className="text-sm text-destructive flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" /> {error}
          </p>
        )}
      </form>

      {result && (
        <div className="card space-y-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-success" />
            <p className="font-medium">Parsed successfully</p>
            <span className="pill bg-muted text-muted-foreground">
              confidence {(result.parsingConfidence * 100).toFixed(0)}%
            </span>
            {result.needsReview && (
              <span className="pill bg-warning/15 text-warning">needs review</span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Mini label="AGI" value={result.headline.agi} />
            <Mini label="Taxable income" value={result.headline.taxableIncome} />
            <Mini label="Total tax" value={result.headline.totalTax} />
            <Mini label="Effective rate" value={result.headline.effectiveRate} pct />
          </div>

          <details>
            <summary className="cursor-pointer text-sm text-primary">All line items</summary>
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr><th>Code</th><th>Label</th><th>Value</th><th>Conf.</th><th>Src</th></tr>
              </thead>
              <tbody>
                {result.lineItems.map((l) => (
                  <tr key={l.code} className="border-t border-border">
                    <td className="py-1.5 font-mono text-xs">{l.code}</td>
                    <td>{l.label}</td>
                    <td>{l.value != null ? `$${l.value.toLocaleString()}` : '—'}</td>
                    <td>{(l.confidence * 100).toFixed(0)}%</td>
                    <td className="text-xs text-muted-foreground">{l.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>

          <a href="/roadmap" className="btn-primary inline-flex">Generate roadmap →</a>
        </div>
      )}
    </div>
  );
}

function Mini({ label, value, pct }: { label: string; value: number; pct?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-white p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-base font-semibold mt-1">
        {pct ? `${(value * 100).toFixed(2)}%` : `$${value.toLocaleString()}`}
      </p>
    </div>
  );
}
