import { db } from './db.js';

const SAMPLE_SEPARATOR = '\u001e'; // ASCII record separator, won't appear in review text
const MAX_SAMPLES = 3;

const countGroups = db.prepare(`
  SELECT COUNT(DISTINCT normalized_text) AS total
  FROM feedback_entries
`);

// Aggregation (COUNT, GROUP BY, ORDER BY) happens entirely in SQL; the only
// app-side work is trimming the concatenated sample list down to a few
// examples and picking a display label from the group.
const selectPage = db.prepare(`
  SELECT
    normalized_text,
    COUNT(*) AS count,
    MIN(raw_text) AS display_text,
    GROUP_CONCAT(raw_text, '${SAMPLE_SEPARATOR}') AS samples
  FROM feedback_entries
  GROUP BY normalized_text
  ORDER BY count DESC, normalized_text ASC
  LIMIT @limit OFFSET @offset
`);

export function getSummary({ page = 1, pageSize = 20 }) {
  const safePage = Math.max(1, page);
  const safePageSize = Math.min(100, Math.max(1, pageSize));
  const offset = (safePage - 1) * safePageSize;

  const { total } = countGroups.get();
  const rows = selectPage.all({ limit: safePageSize, offset });

  const items = rows.map((row) => ({
    text: row.display_text,
    count: row.count,
    samples: row.samples.split(SAMPLE_SEPARATOR).slice(0, MAX_SAMPLES),
  }));

  return {
    items,
    page: safePage,
    pageSize: safePageSize,
    totalGroups: total,
    totalPages: Math.max(1, Math.ceil(total / safePageSize)),
  };
}
