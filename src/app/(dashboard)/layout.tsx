import Link from 'next/link';
import { Map, Bell, Building2, LayoutDashboard } from 'lucide-react';

// Upload moved to the Overview header — no sidebar entry needed.
const nav = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/roadmap', label: 'Wealth Roadmap', icon: Map },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/vendors', label: 'Vendors', icon: Building2 },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen grid grid-cols-[240px_1fr] bg-muted/40">
      <aside className="border-r border-border bg-white">
        <div className="px-6 py-5 border-b border-border">
          <Link href="/" className="font-semibold tracking-tight">AI Tax Strategy</Link>
        </div>
        <nav className="px-3 py-4 space-y-1">
          {nav.map((n) => (
            <Link key={n.href} href={n.href}
              className="flex items-center gap-2 px-3 py-2 rounded-md text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <n.icon className="h-4 w-4" /> {n.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="px-8 py-8 overflow-x-hidden">{children}</main>
    </div>
  );
}
