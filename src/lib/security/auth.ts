/**
 * Minimal JWT auth for MVP. Production should swap this for Auth.js or Clerk.
 *
 * Tokens are HS256-signed via `jose` and carry just {userId, email, iat, exp}.
 * The cookie is httpOnly + sameSite=lax; secure=true in non-dev.
 */
import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';

const COOKIE = 'tax_session';
const ALG = 'HS256';
const ISSUER = 'tax-strategy';

function secret(): Uint8Array {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET is required');
  return new TextEncoder().encode(s);
}

export interface SessionClaims {
  sub: string; // userId
  email: string;
}

export async function createSession(claims: SessionClaims) {
  const token = await new SignJWT({ email: claims.email })
    .setProtectedHeader({ alg: ALG })
    .setSubject(claims.sub)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime('14d')
    .sign(secret());

  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV !== 'development',
    path: '/',
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function getSession(): Promise<SessionClaims | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER });
    return { sub: payload.sub as string, email: payload.email as string };
  } catch {
    return null;
  }
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

/**
 * Returns the session, or a Response that the route handler should return early.
 * Usage:
 *   const session = await requireSession();
 *   if (session instanceof Response) return session;
 */
export async function requireSession(): Promise<SessionClaims | Response> {
  const s = await getSession();
  if (!s) {
    return new Response(JSON.stringify({ error: 'unauthorized', hint: 'sign in at /signin' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }
  return s;
}
