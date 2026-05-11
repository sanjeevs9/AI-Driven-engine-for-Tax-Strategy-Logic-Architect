/**
 * DB client.
 *
 * Local dev (Docker): TCP via postgres-js.
 * Vercel + Neon: HTTP via @neondatabase/serverless — survives cold starts,
 *   no connection-pool exhaustion on Hobby tier.
 *
 * Selection: if DATABASE_URL points at a Neon host, use the HTTP driver.
 */
import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-http';
import postgres from 'postgres';
import { neon } from '@neondatabase/serverless';
import * as schema from './schema';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');

const isNeon = /neon\.tech/.test(connectionString);

const globalForDb = globalThis as unknown as {
  __db?: ReturnType<typeof drizzlePg> | ReturnType<typeof drizzleNeon>;
};

export const db =
  globalForDb.__db ??
  (isNeon
    ? drizzleNeon(neon(connectionString), { schema })
    : drizzlePg(postgres(connectionString, { max: 10, prepare: false }), { schema }));

if (process.env.NODE_ENV !== 'production') globalForDb.__db = db;
export { schema };
