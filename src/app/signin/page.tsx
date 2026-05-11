'use client';

import { useState } from 'react';

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const res = await fetch('/api/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ email, password, mode }),
    });
    setBusy(false);
    if (!res.ok) {
      setErr((await res.json()).error ?? 'failed');
      return;
    }
    window.location.href = '/dashboard';
  }

  return (
    <main className="min-h-screen grid place-items-center">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4">
        <h1 className="text-xl font-semibold">{mode === 'signup' ? 'Create account' : 'Sign in'}</h1>

        <label className="block text-sm">
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required
            className="mt-1 block w-full rounded-md border border-border p-2 text-sm" />
        </label>
        <label className="block text-sm">
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
            className="mt-1 block w-full rounded-md border border-border p-2 text-sm" />
        </label>

        {err && <p className="text-sm text-destructive">{err}</p>}

        <button className="btn-primary w-full" disabled={busy}>
          {busy ? '…' : (mode === 'signup' ? 'Create account' : 'Sign in')}
        </button>

        <button type="button" className="text-xs text-primary"
          onClick={() => setMode(mode === 'signup' ? 'signin' : 'signup')}>
          {mode === 'signup' ? 'I already have an account' : 'Create an account instead'}
        </button>
      </form>
    </main>
  );
}
