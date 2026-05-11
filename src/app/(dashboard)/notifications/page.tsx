import { Bell } from 'lucide-react';

export default function NotificationsPage() {
  return (
    <div className="space-y-6 max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>

      <div className="card flex flex-col items-center justify-center text-center py-16">
        <Bell className="h-10 w-10 text-muted-foreground mb-3" />
        <p className="text-lg font-medium">Coming soon</p>
        <p className="text-sm text-muted-foreground mt-1">
          Proactive deadline reminders and opportunity nudges will appear here.
        </p>
      </div>
    </div>
  );
}
