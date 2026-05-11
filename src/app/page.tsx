import Link from 'next/link';
import { ShieldCheck, FileSearch, Map, Bell } from 'lucide-react';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <header className="mb-12">
        <h1 className="text-4xl font-semibold tracking-tight">AI Tax Strategy</h1>
        <p className="mt-3 text-lg text-muted-foreground max-w-2xl">
          Upload your 1040. Get a citation-grounded wealth roadmap built from deterministic
          tax rules and IRS sources — not a chatbot guessing.
        </p>
        <div className="mt-6 flex gap-3">
          <Link href="/dashboard" className="btn-primary">Open dashboard</Link>
          <Link href="/upload" className="btn-outline">Upload a 1040</Link>
        </div>
      </header>

      <section className="grid sm:grid-cols-2 gap-4">
        <Feature icon={<FileSearch className="h-5 w-5" />} title="Structured 1040 extraction"
          body="Regex-first parser confirmed by a constrained LLM. Every line item has a confidence score." />
        <Feature icon={<ShieldCheck className="h-5 w-5" />} title="Citation-grounded recommendations"
          body="Every strategy ships with the IRS section it relies on. Unverified claims are dropped." />
        <Feature icon={<Map className="h-5 w-5" />} title="Wealth Roadmap"
          body="Quarter-by-quarter plan composed from deterministic rules and your goals." />
        <Feature icon={<Bell className="h-5 w-5" />} title="Proactive notifications"
          body="Deadlines and follow-ups scheduled automatically from your roadmap." />
      </section>
    </main>
  );
}

function Feature({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="card">
      <div className="flex items-center gap-2 text-primary">{icon}<h3 className="font-medium">{title}</h3></div>
      <p className="mt-2 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}
