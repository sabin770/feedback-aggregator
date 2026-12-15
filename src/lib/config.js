// Centralized, defaulted config so every module reads settings the same way.

function int(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  apiKeys: (process.env.API_KEYS ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean),
  rateLimit: {
    anonMax: int(process.env.RATE_LIMIT_ANON_MAX, 20),
    keyMax: int(process.env.RATE_LIMIT_KEY_MAX, 120),
    windowMs: int(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  },
  maxUploadBytes: int(process.env.MAX_UPLOAD_BYTES, 1_048_576),
  remoteFetchTimeoutMs: int(process.env.REMOTE_FETCH_TIMEOUT_MS, 8_000),
  summaryCacheTtlMs: int(process.env.SUMMARY_CACHE_TTL_MS, 15_000),
  dbPath: process.env.DB_PATH ?? './data/feedback.db',
  logPath: process.env.LOG_PATH ?? './logs/app.log',
};
