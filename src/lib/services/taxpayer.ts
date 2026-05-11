/**
 * Taxpayer service — owns profile reads/writes + return persistence.
 *
 * This is the only place the rest of the system should touch when working
 * with taxpayer data; it handles encryption/decryption and audit logging.
 */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { taxpayerProfiles, taxReturns, taxReturnLineItems, recommendations, notifications } from '@/lib/db/schema';
import { decrypt, encrypt } from '@/lib/security/encryption';
import { logAudit } from '@/lib/audit/logger';
import type { ParseResult } from '@/lib/parsing/form1040';
import crypto from 'node:crypto';
import type { TaxpayerFacts } from '@/lib/rules/types';
import { getLogger } from '@/lib/utils/logger';

const log = getLogger('db');

export async function getProfileByUserId(userId: string) {
  const [row] = await db
    .select()
    .from(taxpayerProfiles)
    .where(eq(taxpayerProfiles.userId, userId))
    .limit(1);
  if (!row) return null;
  return {
    ...row,
    firstName: decrypt(row.firstNameEnc),
    lastName: decrypt(row.lastNameEnc),
    ssnLast4: decrypt(row.ssnLast4Enc),
  };
}

export async function upsertProfile(input: {
  userId: string;
  firstName?: string;
  lastName?: string;
  ssnLast4?: string;
  filingStatus?: TaxpayerFacts['filingStatus'];
  state?: string;
  dateOfBirth?: Date;
  dependents?: number;
  occupation?: string;
  goals?: string[];
  riskTolerance?: 'conservative' | 'moderate' | 'aggressive';
  employmentType?: 'w2' | 'self_employed' | 'mixed';
  hasHdhp?: boolean;
}) {
  const existing = await getProfileByUserId(input.userId);

  const values = {
    userId: input.userId,
    firstNameEnc: encrypt(input.firstName) ?? existing?.firstNameEnc ?? null,
    lastNameEnc: encrypt(input.lastName) ?? existing?.lastNameEnc ?? null,
    ssnLast4Enc: encrypt(input.ssnLast4) ?? existing?.ssnLast4Enc ?? null,
    filingStatus: input.filingStatus ?? existing?.filingStatus ?? null,
    state: input.state ?? existing?.state ?? null,
    dateOfBirth: input.dateOfBirth ?? existing?.dateOfBirth ?? null,
    dependents: input.dependents ?? existing?.dependents ?? 0,
    occupation: input.occupation ?? existing?.occupation ?? null,
    goals: input.goals ?? existing?.goals ?? [],
    riskTolerance: input.riskTolerance ?? existing?.riskTolerance ?? null,
    employmentType: input.employmentType ?? existing?.employmentType ?? null,
    hasHdhp: input.hasHdhp ?? existing?.hasHdhp ?? false,
    updatedAt: new Date(),
  } as const;

  const [row] = existing
    ? await db
        .update(taxpayerProfiles)
        .set(values)
        .where(eq(taxpayerProfiles.id, existing.id))
        .returning()
    : await db.insert(taxpayerProfiles).values(values).returning();

  await logAudit({
    action: 'profile_updated',
    actorUserId: input.userId,
    profileId: row.id,
    metadata: { fieldsChanged: Object.keys(input) },
  });

  return row;
}

export async function saveParsedReturn(args: {
  profileId: string;
  pdfBuffer: Buffer;
  pdfUrl?: string;
  parsed: ParseResult;
}) {
  const sha = crypto.createHash('sha256').update(args.pdfBuffer).digest('hex');

  const findValue = (code: string) =>
    args.parsed.lineItems.find((l) => l.code === code)?.value ?? null;
  const agi = findValue('1040.line_11');
  const taxableIncome = findValue('1040.line_15');
  const totalTax = findValue('1040.line_24');
  const totalPayments = findValue('1040.line_33');
  const refundOrOwed =
    findValue('1040.line_34') ?? (findValue('1040.line_37') != null ? -findValue('1040.line_37')! : null);

  const effective = totalTax != null && agi != null && agi > 0 ? +(totalTax / agi).toFixed(4) : null;
  const taxYear = args.parsed.taxYear ?? new Date().getFullYear() - 1;

  // MVP single-document mode: each upload is a CLEAN SLATE. We wipe ALL prior
  // state derived from a previous upload — returns, recommendations, and
  // notifications. Line items cascade with returns; recommendation_citations
  // cascade with recommendations.
  const wipedRecos = await db
    .delete(recommendations)
    .where(eq(recommendations.profileId, args.profileId))
    .returning();
  const wipedNotifs = await db
    .delete(notifications)
    .where(eq(notifications.profileId, args.profileId))
    .returning();
  const prior = await db
    .select({ id: taxReturns.id, taxYear: taxReturns.taxYear })
    .from(taxReturns)
    .where(eq(taxReturns.profileId, args.profileId));
  for (const p of prior) {
    if (p.taxYear !== taxYear) {
      await db.delete(taxReturns).where(eq(taxReturns.id, p.id));
      log.info('return_evicted', { returnId: p.id, taxYear: p.taxYear, replacedBy: taxYear });
    }
  }
  if (wipedRecos.length || wipedNotifs.length) {
    log.info('upload_wiped_state', {
      recommendations: wipedRecos.length,
      notifications: wipedNotifs.length,
    });
  }

  // For the same-year case we still upsert (preserves the row id so
  // historical recommendations stay linked).
  const insertValues = {
    profileId: args.profileId,
    taxYear,
    sourcePdfUrl: args.pdfUrl,
    sourcePdfHash: sha,
    parsingConfidence: args.parsed.parsingConfidence.toString(),
    parsingModel: args.parsed.parsingModel,
    rawText: args.parsed.rawText,
    agi: agi?.toString(),
    taxableIncome: taxableIncome?.toString(),
    totalTax: totalTax?.toString(),
    totalPayments: totalPayments?.toString(),
    refundOrOwed: refundOrOwed?.toString(),
    effectiveRate: effective?.toString() ?? null,
  };

  const [row] = await db
    .insert(taxReturns)
    .values(insertValues)
    .onConflictDoUpdate({
      target: [taxReturns.profileId, taxReturns.taxYear],
      set: {
        sourcePdfUrl: insertValues.sourcePdfUrl,
        sourcePdfHash: insertValues.sourcePdfHash,
        parsingConfidence: insertValues.parsingConfidence,
        parsingModel: insertValues.parsingModel,
        rawText: insertValues.rawText,
        agi: insertValues.agi,
        taxableIncome: insertValues.taxableIncome,
        totalTax: insertValues.totalTax,
        totalPayments: insertValues.totalPayments,
        refundOrOwed: insertValues.refundOrOwed,
        effectiveRate: insertValues.effectiveRate,
      },
    })
    .returning();

  // Wipe any stale line items so we always reflect the latest upload.
  const deleted = await db
    .delete(taxReturnLineItems)
    .where(eq(taxReturnLineItems.returnId, row.id))
    .returning();
  if (deleted.length > 0) {
    log.info('return_replaced', { returnId: row.id, taxYear, deletedLineItems: deleted.length });
  }

  if (args.parsed.lineItems.length > 0) {
    await db.insert(taxReturnLineItems).values(
      args.parsed.lineItems.map((l) => ({
        returnId: row.id,
        code: l.code,
        label: l.label,
        value: l.value?.toString() ?? null,
        rawValue: l.rawValue,
        confidence: l.confidence.toString(),
        source: l.source,
      })),
    );
  }

  await logAudit({
    action: 'pdf_parsed',
    profileId: args.profileId,
    targetType: 'tax_return',
    targetId: row.id,
    metadata: {
      taxYear: row.taxYear,
      parsingModel: args.parsed.parsingModel,
      lineItems: args.parsed.lineItems.length,
      confidence: args.parsed.parsingConfidence,
    },
  });

  return row;
}
