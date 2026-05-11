/**
 * Append-only audit log.
 *
 * Every PII access, LLM call, retrieval, and strategy evaluation goes here.
 * For LLM calls we additionally store a request hash so we can replay the
 * exact inputs that produced a given recommendation.
 */
import crypto from 'node:crypto';
import { db } from '@/lib/db/client';
import { auditLog } from '@/lib/db/schema';
import type { auditActionEnum } from '@/lib/db/schema';

type Action = (typeof auditActionEnum.enumValues)[number];

export interface AuditEntry {
  action: Action;
  actorUserId?: string;
  profileId?: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  requestPayload?: unknown;
}

export async function logAudit(entry: AuditEntry): Promise<void> {
  const requestHash = entry.requestPayload
    ? crypto.createHash('sha256').update(JSON.stringify(entry.requestPayload)).digest('hex')
    : undefined;

  await db.insert(auditLog).values({
    action: entry.action,
    actorUserId: entry.actorUserId,
    profileId: entry.profileId,
    targetType: entry.targetType,
    targetId: entry.targetId,
    metadata: entry.metadata ?? null,
    requestHash,
  });
}
