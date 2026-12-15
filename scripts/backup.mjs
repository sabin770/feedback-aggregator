// Creates a consistent snapshot of the database using SQLite's online
// backup API, which is safe to run even while the app is writing in WAL
// mode (a plain file copy of the .db file alone is NOT safe, since recent
// writes may still be sitting in the -wal file).
//
// Usage: node scripts/backup.mjs [outputDir]
// Prints the resulting backup file path as the last line of stdout.

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../src/lib/config.js';

const outputDir = process.env.BACKUP_DIR ?? process.argv[2] ?? './backups';
fs.mkdirSync(outputDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.join(outputDir, `feedback-${stamp}.db`);

const db = new Database(config.dbPath, { readonly: true });
await db.backup(destination);
db.close();

console.log(`Backup written to ${destination}`);
