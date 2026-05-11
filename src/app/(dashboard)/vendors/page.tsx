'use client';

import { useState } from 'react';
import { Loader2, Building2 } from 'lucide-react';

const CATEGORIES = [
  { value: 'hsa_provider', label: 'HSA provider' },
  { value: 'robo_advisor', label: 'Robo advisor' },
  { value: 'cpa', label: 'CPA / EA' },
  { value: 'estate_attorney', label: 'Estate attorney' },
  { value: 'insurance_broker', label: 'Insurance broker' },
];

interface Match {
  id: string;
  name: string;
  category: string;
  description: string;
  url: string | null;
  rating: string | null;
  similarity: number;
}

export default function VendorsPage() {
  const [category, setCategory] = useState('hsa_provider');
  const [need, setNeed] = useState('Low-fee HSA with investing options');
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<Match[]>([]);

  async function search() {
    setBusy(true);
    const res = await fetch('/api/vendors', {
      method: 'POST',
      body: JSON.stringify({ category, need }),
    });
    setBusy(false);
    if (res.ok) setMatches((await res.json()).matches ?? []);
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Vendor recommendations</h1>

      <div className="card space-y-3">
        <label className="block">
          <span className="text-sm font-medium">Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}
            className="mt-1 block w-full rounded-md border border-border bg-white p-2 text-sm">
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium">What do you need?</span>
          <input value={need} onChange={(e) => setNeed(e.target.value)}
            className="mt-1 block w-full rounded-md border border-border bg-white p-2 text-sm" />
        </label>
        <button onClick={search} disabled={busy} className="btn-primary">
          {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Building2 className="h-4 w-4 mr-2" />}
          Find vendors
        </button>
      </div>

      {matches.length > 0 && (
        <ul className="grid gap-3">
          {matches.map((m) => (
            <li key={m.id} className="card">
              <div className="flex justify-between items-start">
                <div>
                  <p className="font-medium">{m.name}</p>
                  <p className="text-sm text-muted-foreground">{m.description}</p>
                </div>
                <span className="pill bg-muted text-muted-foreground">
                  {(m.similarity * 100).toFixed(0)}% match
                </span>
              </div>
              {m.url && <a href={m.url} target="_blank" rel="noopener" className="text-sm text-primary mt-2 inline-block">Visit →</a>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
