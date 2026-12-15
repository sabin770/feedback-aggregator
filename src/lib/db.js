import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    content_hash TEXT NOT NULL UNIQUE,
    source_url TEXT,
    entry_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feedback_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    raw_text TEXT NOT NULL,
    normalized_text TEXT NOT NULL,
    source TEXT,
    created_at TEXT NOT NULL
  );

  -- Used for the aggregation GROUP BY in the summary endpoint.
  CREATE INDEX IF NOT EXISTS idx_entries_normalized_text
    ON feedback_entries(normalized_text);

  -- Used for the duplicate-submission lookup.
  CREATE INDEX IF NOT EXISTS idx_submissions_content_hash
    ON submissions(content_hash);

  CREATE INDEX IF NOT EXISTS idx_entries_created_at
    ON feedback_entries(created_at);
`);

export function healthCheck() {
  try {
    db.prepare('SELECT 1').get();
    return true;
  } catch {
    return false;
  }
}
