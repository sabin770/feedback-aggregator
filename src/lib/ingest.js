import crypto from 'node:crypto';
import { db } from './db.js';
import { parseFeedbackXml, normalizeText, hashNormalizedXml } from './xml.js';
import { clearCache } from './cache.js';

const insertSubmission = db.prepare(`
  INSERT INTO submissions (id, content_hash, source_url, entry_count, created_at)
  VALUES (@id, @content_hash, @source_url, @entry_count, @created_at)
`);

const insertEntry = db.prepare(`
  INSERT INTO feedback_entries (submission_id, raw_text, normalized_text, source, created_at)
  VALUES (@submission_id, @raw_text, @normalized_text, @source, @created_at)
`);

const findByHash = db.prepare(`
  SELECT id FROM submissions WHERE content_hash = ?
`);

const ingestTransaction = db.transaction((submissionRow, entryRows) => {
  insertSubmission.run(submissionRow);
  for (const row of entryRows) insertEntry.run(row);
});

export class DuplicateSubmissionError extends Error {
  constructor(existingId) {
    super('This exact feedback file has already been submitted.');
    this.existingId = existingId;
  }
}

/**
 * @param {string} xmlString - raw XML content
 * @param {string|null} sourceUrl - the URL it was fetched from, if any
 * @returns {{ id: string, entryCount: number }}
 */
export function ingestSubmission(xmlString, sourceUrl) {
  const contentHash = hashNormalizedXml(xmlString);

  const existing = findByHash.get(contentHash);
  if (existing) {
    throw new DuplicateSubmissionError(existing.id);
  }

  const entries = parseFeedbackXml(xmlString); // throws XmlValidationError

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const entryRows = entries.map((e) => ({
    submission_id: id,
    raw_text: e.text,
    normalized_text: normalizeText(e.text),
    source: e.source,
    created_at: createdAt,
  }));

  try {
    ingestTransaction(
      {
        id,
        content_hash: contentHash,
        source_url: sourceUrl,
        entry_count: entries.length,
        created_at: createdAt,
      },
      entryRows
    );
  } catch (err) {
    // Defense in depth: if two identical submissions somehow both passed the
    // findByHash check above (a multi-process deployment, say), the UNIQUE
    // constraint on content_hash still catches it here.
    if (String(err).includes('UNIQUE constraint failed')) {
      const row = findByHash.get(contentHash);
      throw new DuplicateSubmissionError(row?.id ?? 'unknown');
    }
    throw err;
  }

  clearCache(); // new data invalidates the summary cache

  return { id, entryCount: entries.length };
}
