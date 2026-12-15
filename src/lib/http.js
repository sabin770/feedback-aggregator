import zlib from 'node:zlib';
import { config } from './config.js';
import { logger } from './logger.js';

export function jsonError(status, code, message) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function logAndError(status, code, message, meta) {
  logger.error(message, { code, status, ...meta });
  return jsonError(status, code, message);
}

/**
 * Reads a request body up to maxBytes, aborting early instead of buffering
 * an arbitrarily large payload in memory first. Throws if the declared
 * Content-Length or the actual stream exceeds the cap.
 */
export async function readBodyWithLimit(request, maxBytes = config.maxUploadBytes) {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > maxBytes) {
    throw new BodyTooLargeError();
  }

  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

export class BodyTooLargeError extends Error {}

/**
 * Gzips the response body when the client advertises support for it.
 * Keeps JSON payloads small on the paginated summary endpoint.
 */
export function compressedJson(request, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  const acceptsGzip = (request.headers.get('accept-encoding') ?? '').includes('gzip');

  const headers = { 'content-type': 'application/json', ...extraHeaders };

  if (acceptsGzip) {
    const gzipped = zlib.gzipSync(body);
    headers['content-encoding'] = 'gzip';
    return new Response(gzipped, { status: 200, headers });
  }

  return new Response(body, { status: 200, headers });
}

/** Wraps fetch() with an abort timeout, for pulling remotely hosted XML files. */
export async function fetchWithTimeout(url, ms = config.remoteFetchTimeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
