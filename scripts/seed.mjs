// Loads sample-data/sample-feedback.xml directly into the database so the
// aggregated view has real data to show without needing a separate client.
//
// Usage: node scripts/seed.mjs

import fs from 'node:fs';
import { ingestSubmission, DuplicateSubmissionError } from '../src/lib/ingest.js';

const xml = fs.readFileSync(new URL('../sample-data/sample-feedback.xml', import.meta.url), 'utf-8');

try {
  const result = ingestSubmission(xml, null);
  console.log(`Seeded ${result.entryCount} entries (submission ${result.id}).`);
} catch (err) {
  if (err instanceof DuplicateSubmissionError) {
    console.log('Sample data was already seeded. Nothing to do.');
  } else {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  }
}
