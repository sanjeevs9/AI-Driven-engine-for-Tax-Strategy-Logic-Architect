'use client';

import { useEffect, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';

interface Citation { id: string; key: string; section: string | null; excerpt: string }
interface Reco {
  strategyKey: string;
  name: string;
  status: string;
  estimatedSavings: number | null;
  priority: number;
  confidence: number;
  rationale: string;
  actionSteps: string[];
  deadlines: { label: string; date: string }[];
  citations: Citation[];
}
interface Roadmap {
  headline: string;
  quarters: { label: string; focus: string; items: { recommendation: string; why: string; dueBy: string | null }[] }[];
  longTerm: string[];
}

export default function RoadmapPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{ roadmap: Roadmap | null; recommendations: Reco[] } | null>(null);

  // Load the previously generated roadmap on mount.
  useEffect(() => {
    (async () => {
      const res = await fetch('/api/roadmap', { method: 'GET' });
      setLoading(false);
      if (res.status === 401) {
        window.location.href = '/signin?next=/roadmap';
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      if (json.recommendations?.length) setData(json);
    })();
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Wealth Roadmap</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Deterministic rules + citation-grounded narration. Generate roadmaps from the Overview page.
        </p>
      </header>

      {loading && (
        <div className="card text-sm text-muted-foreground">Loading your roadmap…</div>
      )}

      {!loading && !data && (
        <div className="card text-sm text-muted-foreground">
          No roadmap yet. Go to the <a href="/dashboard" className="text-primary font-medium">Overview</a> page,
          upload a 1040, and click <span className="font-medium text-foreground">Generate roadmap</span>.
        </div>
      )}

      {data && (
        <>
          {data.roadmap && (
            <div className="card">
              <p className="text-lg font-semibold">{data.roadmap.headline}</p>
              <div className="mt-4 grid gap-4">
                {data.roadmap.quarters.map((q) => (
                  <div key={q.label} className="rounded-lg border border-border p-4">
                    <h3 className="font-medium">{q.label} <span className="text-muted-foreground">· {q.focus}</span></h3>
                    <ul className="mt-2 space-y-1.5 text-sm">
                      {q.items.map((it, i) => (
                        <li key={i}>
                          <span className="font-medium">{it.recommendation}</span>
                          <span className="text-muted-foreground"> — {it.why}</span>
                          {it.dueBy && <span className="ml-2 text-xs text-warning">due {it.dueBy}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="mt-4">
                <h4 className="font-medium text-sm">Long-term</h4>
                <ul className="mt-1 list-disc list-inside text-sm text-muted-foreground">
                  {data.roadmap.longTerm.map((l, i) => <li key={i}>{l}</li>)}
                </ul>
              </div>
            </div>
          )}

          {!data.roadmap && data.recommendations.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Showing your latest recommendations. Re-run from the <a href="/dashboard" className="text-primary font-medium">Overview</a> page to refresh.
            </p>
          )}

          <h2 className="text-lg font-semibold pt-4">Recommendations</h2>
          <div className="grid gap-4">
            {data.recommendations.map((r) => (
              <article key={r.strategyKey} className="card">
                <header className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-medium">{r.name}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Status: {r.status} · Priority {r.priority}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{r.estimatedSavings ? `$${r.estimatedSavings.toLocaleString()}` : '—'}</p>
                    <p className="text-xs text-muted-foreground">confidence {(r.confidence * 100).toFixed(0)}%</p>
                  </div>
                </header>
                <p className="text-sm mt-3">{r.rationale}</p>

                <ul className="mt-3 space-y-1 text-sm">
                  {r.actionSteps.map((s, i) => (
                    <li key={i} className="flex gap-2"><span className="text-primary">▸</span><span>{s}</span></li>
                  ))}
                </ul>

                {r.deadlines.length > 0 && (
                  <div className="mt-3 flex gap-2 flex-wrap">
                    {r.deadlines.map((d, i) => (
                      <span key={i} className="pill bg-warning/15 text-warning">{d.label}: {d.date}</span>
                    ))}
                  </div>
                )}

                {r.citations.length > 0 && (
                  <details className="mt-4">
                    <summary className="cursor-pointer text-sm text-primary inline-flex items-center gap-1">
                      <BookOpenCheck className="h-4 w-4" /> {r.citations.length} IRS citations
                    </summary>
                    <ul className="mt-2 space-y-2 text-sm">
                      {r.citations.map((c) => (
                        <li key={c.id} className="border-l-2 border-primary/40 pl-3">
                          <p className="font-mono text-xs text-primary">
                            {c.key}{c.section ? ` §${c.section}` : ''}
                          </p>
                          <p className="text-muted-foreground">{c.excerpt}</p>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
