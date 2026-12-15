# Feedback Aggregator

A small Astro app for collecting feedback from an XML file (hosted at a URL,
or uploaded directly) and showing developers the questions and requests that
come up most often.

## Stack

Astro in server mode (`@astrojs/node`, standalone), SQLite via
`better-sqlite3`, and `fast-xml-parser`. No frontend framework, no ORM, no
external services required to run it.

## Setup

```bash
npm install
cp .env.example .env   # optional — defaults work for local use
npm run dev            # http://localhost:4321
```

To see the aggregated view populated with the sample data in
`sample-data/sample-feedback.xml` without submitting anything by hand:

```bash
npm run seed
```

## Expected XML format

```xml
<feedback>
  <entry>
    <question>How do I export my data to CSV?</question>
    <source>email</source> <!-- optional -->
  </entry>
</feedback>
```

`<source>` is a free-text label (email, app store review, support ticket,
etc.) and is stored but not currently surfaced in the aggregated view beyond
being part of the stored record.

## How aggregation works

Each entry's question text is normalized (lowercased, punctuation stripped,
whitespace collapsed) and stored alongside the original wording. The summary
endpoint groups entries by that normalized text, counts them in SQL
(`GROUP BY` + `COUNT`), and returns the largest groups first. This catches
exact rewordings and casing/punctuation differences ("Please add dark mode"
vs. "please add dark mode!") but will not cluster genuinely different
phrasings of the same idea (e.g. "dark mode" vs. "eye strain at night") —
that would need an embedding-based similarity step, which is a reasonable
next iteration but is out of scope for this plain-and-fast version.

## API

### `POST /api/feedback`

Accepts either:
- a raw XML body (any content type other than `application/json`), or
- `{"xml": "<feedback>...</feedback>"}`, or
- `{"url": "https://example.com/feedback.xml"}` to fetch and parse a remote file

Responses:
| Status | Meaning |
|---|---|
| 201 | Stored. Body: `{ id, entryCount, receivedAt }` |
| 400 | Bad request (empty body, invalid JSON, invalid URL) |
| 409 | Duplicate — this exact XML content was already submitted |
| 413 | Payload exceeds the upload size cap (1 MB by default) |
| 422 | The XML parsed but didn't match the expected shape |
| 429 | Rate limited |
| 502 / 504 | The remote URL was unreachable / timed out |

Every error uses the same shape: `{ "error": { "code": "...", "message": "..." } }`.

### `GET /api/feedback/summary?page=1&pageSize=20`

Returns the most common questions, largest group first:

```json
{
  "items": [
    { "text": "Please add dark mode", "count": 3, "samples": ["...", "...", "..."] }
  ],
  "page": 1,
  "pageSize": 20,
  "totalGroups": 9,
  "totalPages": 1
}
```

Responses are gzip-compressed when the client sends `Accept-Encoding: gzip`,
and cached in memory for a short TTL (`SUMMARY_CACHE_TTL_MS`, default 15s)
keyed by page and page size. The cache is cleared as soon as a new
submission is stored.

### `GET /healthz`

Returns `{ "status": "ok", "uptimeSeconds": ..., "db": "ok" }` (HTTP 200), or
`"status": "degraded"` (HTTP 503) if the database is unreachable. Point an
uptime monitor at this.

## Rate limiting and API keys

Anonymous requests are limited per IP (`RATE_LIMIT_ANON_MAX`, default 20 per
`RATE_LIMIT_WINDOW_MS`, default 60s). Sending a valid key in the `x-api-key`
header (configured via the comma-separated `API_KEYS` env var) gets the
higher `RATE_LIMIT_KEY_MAX` tier (default 120/min) instead.

This is an in-memory limiter, scoped to a single process — fine for one
instance, but a multi-instance deployment should swap it for a shared store
(Redis, etc.) behind the same `checkRateLimit()` function in
`src/lib/ratelimit.js`.

## Backups

The database is a single SQLite file (WAL mode). Back it up with SQLite's
online backup API rather than copying the file directly, since a plain file
copy can miss writes still sitting in the `-wal` file:

```bash
node scripts/backup.mjs            # writes to ./backups/feedback-<timestamp>.db
node scripts/backup.mjs /some/dir  # or a custom directory
```

### Restoring

1. Stop the app server.
2. Run:
   ```bash
   node scripts/restore.mjs ./backups/feedback-2026-01-10T12-00-00-000Z.db
   ```
   This checks the backup file's integrity first, clears any leftover
   `-wal`/`-shm` files next to the live database (so stale writes aren't
   replayed on top of the restored data), then copies the backup into place.
3. Start the app server again.

`npm run test:backup-restore` exercises the full cycle against a scratch
database — seeds data, backs it up, writes more data, restores, and asserts
the post-backup write is gone while the pre-backup data survived — so you
can confirm the procedure actually works after changing anything above.

## Testing

```bash
npm run build               # concurrency test runs against the built server
npm run test:concurrency    # fires simultaneous submissions, checks dedup holds
npm run test:backup-restore # verifies the backup/restore cycle above
```

The concurrency test spins up a throwaway instance on port 4399 against a
scratch database, fires 10 simultaneous distinct submissions (expects all 10
to succeed with unique ids), then fires 10 simultaneous identical
submissions (expects exactly 1 success and 9 `409 duplicate_submission`
responses), and cleans up after itself either way.

## What's deliberately out of scope for this version

- User accounts or a dashboard for managing past submissions
- Fuzzy/semantic clustering of differently-worded feedback (see "How
  aggregation works" above)
- Multi-instance deployment concerns (shared rate-limit store, a real
  database server instead of SQLite) — flagged in code comments where relevant
- Sending logs to an external service — `src/lib/logger.js` writes
  structured JSON lines to `logs/app.log` and has a comment marking where a
  webhook call would go
"# feedback-aggregator" 
