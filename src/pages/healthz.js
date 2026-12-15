import { healthCheck } from '../lib/db.js';

export const prerender = false;

const startedAt = Date.now();

export async function GET() {
  const dbOk = healthCheck();
  const body = {
    status: dbOk ? 'ok' : 'degraded',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    db: dbOk ? 'ok' : 'unreachable',
  };
  return new Response(JSON.stringify(body), {
    status: dbOk ? 200 : 503,
    headers: { 'content-type': 'application/json' },
  });
}
