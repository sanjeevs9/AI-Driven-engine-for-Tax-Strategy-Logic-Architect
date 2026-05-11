import type { Config } from 'drizzle-kit';
import { config } from 'dotenv';
import { parse } from 'pg-connection-string';

config({ path: '.env.local' });
config({ path: '.env' });

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is required in .env.local');
}

const parsed = parse(url);

export default {
  schema: './src/lib/db/schema.ts',
  out: './src/lib/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    host: parsed.host ?? 'localhost',
    port: parsed.port ? Number(parsed.port) : 5432,
    user: parsed.user,
    password: parsed.password,
    database: parsed.database ?? 'postgres',
    ssl: parsed.ssl ? { rejectUnauthorized: false } : false,
  },
  strict: true,
  verbose: true,
} satisfies Config;
