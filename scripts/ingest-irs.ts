/**
 * Walk ./corpus/*.txt and ingest each as an IRS document.
 *
 * File header convention (first 5 lines):
 *   source: irs_publication | internal_revenue_code | ...
 *   citationKey: Pub 590-A
 *   title: Contributions to Individual Retirement Arrangements (IRAs)
 *   publishedYear: 2024
 *   url: https://www.irs.gov/...
 *   ---
 *   <document body>
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { config } from 'dotenv';
import { ingestIrsDocument } from '../src/lib/rag/ingest';

config({ path: '.env.local' });
config({ path: '.env' });

async function main() {
  const dir = path.resolve('corpus');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.txt'));
  for (const f of files) {
    const raw = await readFile(path.join(dir, f), 'utf8');
    const [header, ...rest] = raw.split(/^---\s*$/m);
    const meta = Object.fromEntries(
      header.split(/\r?\n/).filter(Boolean).map((line) => {
        const idx = line.indexOf(':');
        return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
      }),
    );
    const body = rest.join('---').trim();

    const res = await ingestIrsDocument({
      source: meta.source as never,
      citationKey: meta.citationKey,
      title: meta.title,
      publishedYear: Number(meta.publishedYear),
      url: meta.url || undefined,
      rawText: body,
    });
    console.log(`✓ ${f} → doc ${res.documentId} (${res.chunksInserted} chunks, skipped=${res.skipped})`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
