import { config } from './config.js';

// In-memory sliding-window limiter. Good enough for a single-process demo;
// a multi-instance deployment would swap this for Redis (INCR + EXPIRE or
// a sorted set) behind the same checkRateLimit() signature.
const hits = new Map(); // key -> array of timestamps (ms)

function prune(timestamps, windowStart) {
  let start = 0;
  while (start < timestamps.length && timestamps[start] < windowStart) start++;
  return start === 0 ? timestamps : timestamps.slice(start);
}

/**
 * @param {string} key - identifies the caller (ip or api key)
 * @param {number} max - max requests allowed per window
 * @returns {{ allowed: boolean, remaining: number, resetMs: number }}
 */
export function checkRateLimit(key, max) {
  const now = Date.now();
  const windowStart = now - config.rateLimit.windowMs;

  const existing = prune(hits.get(key) ?? [], windowStart);
  const allowed = existing.length < max;
  if (allowed) existing.push(now);
  hits.set(key, existing);

  return {
    allowed,
    remaining: Math.max(0, max - existing.length),
    resetMs: config.rateLimit.windowMs,
  };
}

export function getClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') ?? 'unknown';
}

export function getApiKey(request) {
  return request.headers.get('x-api-key');
}

/**
 * Applies both the per-IP and (if present) per-API-key limits.
 * Returns null when the request is allowed, or a Response to short-circuit with.
 */
export function enforceRateLimit(request, jsonError) {
  const apiKey = getApiKey(request);
  const ip = getClientIp(request);

  if (apiKey && config.apiKeys.includes(apiKey)) {
    const result = checkRateLimit(`key:${apiKey}`, config.rateLimit.keyMax);
    if (!result.allowed) {
      return jsonError(429, 'rate_limited', 'API key rate limit exceeded.');
    }
    return null;
  }

  const result = checkRateLimit(`ip:${ip}`, config.rateLimit.anonMax);
  if (!result.allowed) {
    return jsonError(
      429,
      'rate_limited',
      'Rate limit exceeded. Include a valid x-api-key header for a higher limit.'
    );
  }
  return null;
}
