// Verifies the backup/restore procedure actually works: seeds data, backs
// it up, writes more data, restores from the backup, and confirms the
// post-backup write is gone while the pre-backup data survived.
//
// Usage: node scripts/backup-restore-test.mjs

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const TEST_DB = './data/test-backup-restore.db';
const TEST_BACKUP_DIR = './backups/test';
const NODE = process.execPath;

function run(scriptRelativePath, args = []) {
  return execFileSync(NODE, [scriptRelativePath, ...args], {
    env: { ...process.env, DB_PATH: TEST_DB },
    encoding: 'utf-8',
  });
}

function runInline(code) {
  return execFileSync(NODE, ['--input-type=module', '-e', code], {
    env: { ...process.env, DB_PATH: TEST_DB },
    encoding: 'utf-8',
  });
}

for (const f of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`]) {
  fs.rmSync(f, { force: true });
}
fs.rmSync(TEST_BACKUP_DIR, { recursive: true, force: true });

try {
  // 1. Seed the "before backup" state: one submission.
  runInline(`
    import { ingestSubmission } from './src/lib/ingest.js';
    ingestSubmission('<feedback><entry><question>Before backup</question></entry></feedback>', null);
  `);

  // 2. Back it up.
  const backupOutput = run('scripts/backup.mjs', [TEST_BACKUP_DIR]);
  const match = backupOutput.match(/Backup written to (.+\.db)/);
  assert.ok(match, `could not find backup path in output: ${backupOutput}`);
  const backupPath = match[1].trim();
  assert.ok(fs.existsSync(backupPath), 'backup file was not created');

  // 3. Write more data *after* the backup was taken.
  runInline(`
    import { ingestSubmission } from './src/lib/ingest.js';
    ingestSubmission('<feedback><entry><question>After backup, should vanish on restore</question></entry></feedback>', null);
  `);

  const beforeRestoreCount = runInline(`
    import { db } from './src/lib/db.js';
    console.log(db.prepare('SELECT COUNT(*) AS n FROM submissions').get().n);
  `).trim();
  assert.equal(beforeRestoreCount, '2', 'expected 2 submissions before restore');

  // 4. Restore from the backup.
  run('scripts/restore.mjs', [backupPath]);

  // 5. Confirm we're back to exactly the pre-backup state.
  const afterRestoreOutput = runInline(`
    import { db } from './src/lib/db.js';
    const count = db.prepare('SELECT COUNT(*) AS n FROM submissions').get().n;
    const texts = db.prepare('SELECT raw_text FROM feedback_entries').all().map((r) => r.raw_text);
    console.log(JSON.stringify({ count, texts }));
  `);
  const after = JSON.parse(afterRestoreOutput.trim().split('\n').pop());

  assert.equal(after.count, 1, `expected 1 submission after restore, got ${after.count}`);
  assert.deepEqual(after.texts, ['Before backup']);

  console.log('PASS: backup/restore cycle recovered exactly the pre-backup state.');
} finally {
  for (const f of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`]) {
    fs.rmSync(f, { force: true });
  }
  fs.rmSync(TEST_BACKUP_DIR, { recursive: true, force: true });
}
