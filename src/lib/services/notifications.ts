/**
 * Simulated proactive notifications.
 *
 * For MVP we schedule notifications in the DB and surface them on the dashboard.
 * In prod this would be driven by Vercel Queues + a cron job that flips
 * `deliveredAt` and fans out via email/SMS.
 */
import { and, eq, gte, isNull, lte } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { notifications } from '@/lib/db/schema';
import type { Recommendation, Notification } from '@/lib/db/schema';

export interface ScheduledNotification {
  kind: Notification['kind'];
  title: string;
  body: string;
  triggerAt: Date;
  payload?: Record<string, unknown>;
}

/** Derive notifications from a set of recommendations (deadlines, follow-ups). */
export function deriveNotifications(recos: Recommendation[]): ScheduledNotification[] {
  const out: ScheduledNotification[] = [];
  const now = new Date();

  for (const r of recos) {
    for (const d of (r.deadlines ?? []) as Array<{ label: string; date: string }>) {
      const due = new Date(d.date);
      if (Number.isNaN(due.getTime()) || due <= now) continue;
      // Two reminders: 30 days and 7 days before.
      for (const offsetDays of [30, 7]) {
        const trigger = new Date(due.getTime() - offsetDays * 24 * 60 * 60 * 1000);
        if (trigger > now) {
          out.push({
            kind: 'deadline',
            title: `${r.status === 'eligible' ? 'Reminder' : 'Heads up'}: ${d.label}`,
            body: `${r.rationale ?? ''}`.slice(0, 280),
            triggerAt: trigger,
            payload: { recommendationId: r.id, days: offsetDays },
          });
        }
      }
    }
  }

  return out;
}

export async function scheduleNotifications(profileId: string, items: ScheduledNotification[]) {
  if (items.length === 0) return [];
  return db
    .insert(notifications)
    .values(items.map((n) => ({ profileId, ...n })))
    .returning();
}

export async function listDueNotifications(profileId: string) {
  const now = new Date();
  return db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.profileId, profileId),
        lte(notifications.triggerAt, now),
        isNull(notifications.readAt),
      ),
    );
}

export async function listUpcomingNotifications(profileId: string) {
  const now = new Date();
  return db
    .select()
    .from(notifications)
    .where(and(eq(notifications.profileId, profileId), gte(notifications.triggerAt, now)));
}
