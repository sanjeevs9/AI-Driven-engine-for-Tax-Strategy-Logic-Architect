import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { db } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { createSession } from '@/lib/security/auth';
import { logAudit } from '@/lib/audit/logger';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const { email, password, mode } = (await req.json()) as {
    email: string;
    password: string;
    mode?: 'signup' | 'signin';
  };
  if (!email || !password) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  const [existing] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);

  if (mode === 'signup') {
    if (existing) return NextResponse.json({ error: 'already_registered' }, { status: 409 });
    const passwordHash = await bcrypt.hash(password, 12);
    const [u] = await db
      .insert(users)
      .values({ email: email.toLowerCase(), passwordHash })
      .returning();
    await createSession({ sub: u.id, email: u.email });
    await logAudit({ action: 'auth', actorUserId: u.id, metadata: { kind: 'signup' } });
    return NextResponse.json({ userId: u.id });
  }

  if (!existing) return NextResponse.json({ error: 'invalid_credentials' }, { status: 401 });
  const ok = await bcrypt.compare(password, existing.passwordHash);
  if (!ok) return NextResponse.json({ error: 'invalid_credentials' }, { status: 401 });

  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, existing.id));
  await createSession({ sub: existing.id, email: existing.email });
  await logAudit({ action: 'auth', actorUserId: existing.id, metadata: { kind: 'signin' } });
  return NextResponse.json({ userId: existing.id });
}
