import { config } from './config.js';

// Short-TTL cache for identical repeated GET queries (e.g. the same
// pagination params hit twice in a few seconds). Invalidated eagerly on
// new submissions so results never look stale for longer than necessary.
const store = new Map(); // key -> { value, expiresAt }

export function getCached(key) {
  const hit = store.get(key);
  if (!hit) return undefined;
  if (Date.now() > hit.expiresAt) {
    store.delete(key);
    return undefined;
  }
  return hit.value;
}

export function setCached(key, value, ttlMs = config.summaryCacheTtlMs) {
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function clearCache() {
  store.clear();
}
