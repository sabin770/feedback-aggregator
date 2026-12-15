// Restores the database from a backup produced by scripts/backup.mjs.
// Stop the app server before running this.
//
// Usage: node scripts/restore.mjs <path-to-backup.db>

import fs from 'node:fs';
import Database from 'better-sqlite3';
import { config } from '../src/lib/config.js';

const backupPath = process.argv[2];
if (!backupPath) {
  console.error('Usage: node scripts/restore.mjs <path-to-backup.db>');
  process.exit(1);
}
if (!fs.existsSync(backupPath)) {
  console.error(`Backup file not found: ${backupPath}`);
  process.exit(1);
}

// Sanity-check the backup is a readable, intact SQLite database before
// touching the live file.
const check = new Database(backupPath, { readonly: true });
const result = check.pragma('integrity_check');
check.close();
if (!(result.length === 1 && result[0].integrity_check === 'ok')) {
  console.error('Backup file failed integrity_check. Refusing to restore.');
  process.exit(1);
}

// Clear any WAL/SHM files alongside the live DB so stale, uncheckpointed
// writes aren't replayed on top of the restored data.
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(config.dbPath + suffix, { force: true });
}

fs.copyFileSync(backupPath, config.dbPath);
console.log(`Restored ${config.dbPath} from ${backupPath}`);
