import { jsonError, compressedJson, logAndError } from '../../../lib/http.js';
import { enforceRateLimit } from '../../../lib/ratelimit.js';
import { getSummary } from '../../../lib/summary.js';
import { getCached, setCached } from '../../../lib/cache.js';

export const prerender = false;

export async function GET({ request, url }) {
  const limited = enforceRateLimit(request, jsonError);
  if (limited) return limited;

  const page = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const pageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '20', 10);

  if (!Number.isFinite(page) || page < 1) {
    return jsonError(400, 'bad_request', 'page must be a positive integer.');
  }
  if (!Number.isFinite(pageSize) || pageSize < 1) {
    return jsonError(400, 'bad_request', 'pageSize must be a positive integer.');
  }

  const cacheKey = `summary:${page}:${pageSize}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return compressedJson(request, cached, { 'x-cache': 'hit' });
  }

  try {
    const result = getSummary({ page, pageSize });
    setCached(cacheKey, result);
    return compressedJson(request, result, { 'x-cache': 'miss' });
  } catch (err) {
    return logAndError(500, 'internal_error', 'Could not load the summary.', {
      detail: String(err),
    });
  }
}
