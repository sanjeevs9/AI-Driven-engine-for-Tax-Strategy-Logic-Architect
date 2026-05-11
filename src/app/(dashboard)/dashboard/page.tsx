import { db } from '@/lib/db/client';
import { recommendations, taxReturns, strategies } from '@/lib/db/schema';
import { desc, eq } from 'drizzle-orm';
import { getSession } from '@/lib/security/auth';
import { getProfileByUserId } from '@/lib/services/taxpayer';
import { confidenceLabel } from '@/lib/utils/confidence';
import { TrendingUp, DollarSign, Receipt, Percent, CheckCircle2 } from 'lucide-react';
import DashboardActions from '@/components/dashboard-actions';

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) return <SignedOutPrompt />;
  const profile = await getProfileByUserId(session.sub);
  if (!profile) return <EmptyState message="Upload your 1040 to begin." />;

  const [latestReturn] = await db
    .select()
    .from(taxReturns)
    .where(eq(taxReturns.profileId, profile.id))
    .orderBy(desc(taxReturns.taxYear))
    .limit(1);

  const recos = await db
    .select({ r: recommendations, s: strategies })
    .from(recommendations)
    .leftJoin(strategies, eq(recommendations.strategyId, strategies.id))
    .where(eq(recommendations.profileId, profile.id))
    .orderBy(desc(recommendations.priority))
    .limit(6);

  // Dedup by group: strategies sharing a limit (e.g. Trad + Roth IRA) contribute
  // only their highest-saving member instead of double-counting the same $7K.
  const bestByGroup = new Map<string, number>();
  for (const { r, s } of recos) {
    const group = s?.dedupGroup ?? `_${r.id}`; // unique fallback = no dedup
    const savings = Number(r.estimatedSavings ?? 0);
    const prev = bestByGroup.get(group) ?? 0;
    if (savings > prev) bestByGroup.set(group, savings);
  }
  const totalSavings = [...bestByGroup.values()].reduce((a, b) => a + b, 0);

  const agi = Number(latestReturn?.agi ?? 0);
  const taxableIncome = Number(latestReturn?.taxableIncome ?? 0);
  const totalTax = Number(latestReturn?.totalTax ?? 0);
  const effectiveRate = Number(latestReturn?.effectiveRate ?? 0);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <DashboardActions hasReturn={!!latestReturn} />
      </header>

      {latestReturn ? (
        <section className="card">
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle2 className="h-5 w-5 text-success" />
            <p className="font-medium">Your tax overview</p>
            <span className="pill bg-muted text-muted-foreground">
              parsed with {(Number(latestReturn.parsingConfidence ?? 0) * 100).toFixed(0)}% confidence
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Mini label="AGI" value={`$${agi.toLocaleString()}`} icon={<DollarSign className="h-4 w-4" />} />
            <Mini label="Taxable income" value={`$${taxableIncome.toLocaleString()}`} icon={<Receipt className="h-4 w-4" />} />
            <Mini label="Total tax" value={`$${totalTax.toLocaleString()}`} icon={<TrendingUp className="h-4 w-4" />} />
            <Mini label="Effective rate" value={`${(effectiveRate * 100).toFixed(2)}%`} icon={<Percent className="h-4 w-4" />} />
          </div>
        </section>
      ) : (
        <EmptyState message="Upload your 1040 to begin." />
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatCard
          label="Estimated savings"
          value={`$${totalSavings.toLocaleString()}`}
          icon={<TrendingUp className="h-4 w-4" />}
          hint="Best option per IRS limit group"
        />
        <StatCard
          label="Strategies surfaced"
          value={String(recos.length)}
          icon={<CheckCircle2 className="h-4 w-4" />}
          hint="From the deterministic rule engine"
        />
      </section>

      <section className="card">
        <div className="flex justify-between items-center mb-3">
          <h2 className="font-semibold">Top recommendations</h2>
          <a href="/roadmap" className="text-sm text-primary">View roadmap →</a>
        </div>
        {recos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Run your first roadmap to see strategies.</p>
        ) : (
          <ul className="divide-y divide-border">
            {recos.map(({ r, s }) => {
              const c = Number(r.confidence ?? 0);
              const label = confidenceLabel(c);
              const isDeduped = s?.dedupGroup
                ? bestByGroup.get(s.dedupGroup) !== Number(r.estimatedSavings ?? 0)
                : false;
              return (
                <li key={r.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="font-medium">{s?.name ?? r.rationale?.slice(0, 80)}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {r.rationale?.slice(0, 120)}…
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-medium">
                      {r.estimatedSavings ? `$${Number(r.estimatedSavings).toLocaleString()}` : '—'}
                    </p>
                    {isDeduped && (
                      <p className="text-xs text-muted-foreground mt-0.5">alternative to higher-saving option</p>
                    )}
                    <span className={`pill mt-1 ${label === 'high' ? 'bg-success/15 text-success' : label === 'medium' ? 'bg-warning/15 text-warning' : 'bg-destructive/15 text-destructive'}`}>
                      {label} confidence ({(c * 100).toFixed(0)}%)
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  hint,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="card">
      <div className="flex items-center justify-between text-muted-foreground text-xs uppercase tracking-wide">
        <span>{label}</span>
        {icon}
      </div>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Mini({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-white p-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        {icon}
      </div>
      <p className="mt-1 text-lg font-semibold">{value}</p>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="card">
      <p className="text-muted-foreground">{message}</p>
      <a href="/upload" className="btn-primary mt-4 inline-flex">Upload 1040</a>
    </div>
  );
}

function SignedOutPrompt() {
  return (
    <div className="card max-w-md">
      <h2 className="font-semibold">Sign in required</h2>
      <p className="text-sm text-muted-foreground mt-2">
        Create an account or sign in to access your dashboard.
      </p>
      <a href="/signin" className="btn-primary mt-4 inline-flex">Sign in</a>
    </div>
  );
}
