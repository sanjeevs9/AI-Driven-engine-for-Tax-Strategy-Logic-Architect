import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/security/auth';
import { recommendVendors } from '@/lib/services/vendors';
import { getProfileByUserId } from '@/lib/services/taxpayer';
import { z } from 'zod';

export const runtime = 'nodejs';

const querySchema = z.object({
  category: z.enum(['hsa_provider', 'robo_advisor', 'cpa', 'estate_attorney', 'insurance_broker']),
  need: z.string().min(3),
});

export async function POST(req: Request) {
  const session = await requireSession();
  if (session instanceof Response) return session;
  const parsed = querySchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  const profile = await getProfileByUserId(session.sub);
  const matches = await recommendVendors({
    category: parsed.data.category,
    need: parsed.data.need,
    state: profile?.state ?? undefined,
    limit: 5,
  });
  return NextResponse.json({ matches });
}
