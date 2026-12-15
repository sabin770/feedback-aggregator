import { jsonError, logAndError, readBodyWithLimit, fetchWithTimeout, BodyTooLargeError } from '../../lib/http.js';
import { enforceRateLimit } from '../../lib/ratelimit.js';
import { ingestSubmission, DuplicateSubmissionError } from '../../lib/ingest.js';
import { XmlValidationError } from '../../lib/xml.js';
import { config } from '../../lib/config.js';

export const prerender = false;

export async function POST({ request }) {
  const limited = enforceRateLimit(request, jsonError);
  if (limited) return limited;

  const contentType = request.headers.get('content-type') ?? '';
  let xmlString;
  let sourceUrl = null;

  try {
    if (contentType.includes('application/json')) {
      const body = JSON.parse(await readBodyWithLimit(request));
      if (typeof body.url === 'string' && body.url.trim()) {
        sourceUrl = body.url.trim();
        xmlString = await fetchRemoteXml(sourceUrl);
      } else if (typeof body.xml === 'string') {
        xmlString = body.xml;
      } else {
        return jsonError(
          400,
          'bad_request',
          'Provide either { "url": "..." } or { "xml": "<feedback>...</feedback>" }.'
        );
      }
    } else {
      // Treat anything else (multipart/form-data, text/xml, etc.) as a raw upload.
      xmlString = await readBodyWithLimit(request);
      if (!xmlString.trim()) {
        return jsonError(400, 'bad_request', 'The request body was empty.');
      }
    }
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return jsonError(
        413,
        'payload_too_large',
        `Upload exceeds the ${config.maxUploadBytes}-byte limit.`
      );
    }
    if (err instanceof RemoteFetchError) {
      return jsonError(err.status, err.code, err.message);
    }
    return logAndError(400, 'bad_request', 'Could not read the request body.', {
      detail: String(err),
    });
  }

  try {
    const result = ingestSubmission(xmlString, sourceUrl);
    return new Response(
      JSON.stringify({
        id: result.id,
        entryCount: result.entryCount,
        receivedAt: new Date().toISOString(),
      }),
      { status: 201, headers: { 'content-type': 'application/json' } }
    );
  } catch (err) {
    if (err instanceof DuplicateSubmissionError) {
      return jsonError(
        409,
        'duplicate_submission',
        `${err.message} Existing receipt ID: ${err.existingId}`
      );
    }
    if (err instanceof XmlValidationError) {
      return jsonError(422, 'invalid_xml', err.message);
    }
    return logAndError(500, 'internal_error', 'Could not process the submission.', {
      detail: String(err),
    });
  }
}

class RemoteFetchError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchRemoteXml(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new RemoteFetchError(400, 'bad_request', 'The provided URL is not valid.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new RemoteFetchError(400, 'bad_request', 'Only http(s) URLs are supported.');
  }

  let response;
  try {
    response = await fetchWithTimeout(url);
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new RemoteFetchError(
        504,
        'remote_timeout',
        `Timed out fetching the XML file (limit ${config.remoteFetchTimeoutMs}ms).`
      );
    }
    throw new RemoteFetchError(502, 'remote_unreachable', 'Could not reach that URL.');
  }

  if (!response.ok) {
    throw new RemoteFetchError(
      502,
      'remote_error',
      `The URL responded with status ${response.status}.`
    );
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf-8') > config.maxUploadBytes) {
    throw new RemoteFetchError(
      413,
      'payload_too_large',
      `The remote file exceeds the ${config.maxUploadBytes}-byte limit.`
    );
  }
  return text;
}
