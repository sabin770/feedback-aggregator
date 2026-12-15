// Spins up a throwaway instance of the built server against a scratch
// database, fires batches of simultaneous submissions at it, and checks
// that distinct submissions all succeed while identical ones only get
// stored once. Run `npm run build` first.
//
// Usage: node scripts/concurrency-test.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 4399;
const BASE_URL = `http://localhost:${PORT}`;
const TEST_DB = './data/test-concurrency.db';
const TEST_LOG = './logs/test-concurrency.log';

for (const f of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`]) {
  fs.rmSync(f, { force: true });
}

function makeXml(questionText) {
  return `<feedback><entry><question>${questionText}</question></entry></feedback>`;
}

async function waitForHealth(timeoutMs = 10_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/healthz`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not become healthy in time.');
}

async function submit(xml) {
  const res = await fetch(`${BASE_URL}/api/feedback`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ xml }),
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function main() {
  if (!fs.existsSync(path.resolve('dist/server/entry.mjs'))) {
    console.error('dist/server/entry.mjs not found. Run `npm run build` first.');
    process.exit(1);
  }

  const server = spawn(process.execPath, ['./dist/server/entry.mjs'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '0.0.0.0',
      DB_PATH: TEST_DB,
      LOG_PATH: TEST_LOG,
      RATE_LIMIT_ANON_MAX: '1000', // tests fire more requests than the default limit allows
    },
    stdio: 'ignore',
  });

  try {
    await waitForHealth();

    // --- Test 1: distinct simultaneous submissions should all succeed ---
    const distinctResults = await Promise.all(
      Array.from({ length: 10 }, (_, i) => submit(makeXml(`Concurrency test question ${i}`)))
    );
    for (const r of distinctResults) {
      assert.equal(r.status, 201, `expected 201, got ${r.status}: ${JSON.stringify(r.body)}`);
    }
    const ids = new Set(distinctResults.map((r) => r.body.id));
    assert.equal(ids.size, 10, 'expected 10 distinct submission ids');
    console.log('PASS: 10 distinct concurrent submissions all succeeded with unique ids.');

    // --- Test 2: identical simultaneous submissions should dedupe to one ---
    const sameXml = makeXml('Concurrency dedupe test question');
    const duplicateResults = await Promise.all(
      Array.from({ length: 10 }, () => submit(sameXml))
    );
    const successes = duplicateResults.filter((r) => r.status === 201);
    const duplicates = duplicateResults.filter((r) => r.status === 409);
    assert.equal(successes.length, 1, `expected exactly 1 success, got ${successes.length}`);
    assert.equal(duplicates.length, 9, `expected 9 duplicates, got ${duplicates.length}`);
    console.log('PASS: 10 identical concurrent submissions deduped to exactly 1 stored entry.');

    console.log('\nAll concurrency tests passed.');
  } finally {
    server.kill();
    for (const f of [TEST_DB, `${TEST_DB}-wal`, `${TEST_DB}-shm`, TEST_LOG]) {
      fs.rmSync(f, { force: true });
    }
  }
}

main().catch((err) => {
  console.error('FAIL:', err.message);
  process.exit(1);
});
