import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const dir = path.dirname(config.logPath);
fs.mkdirSync(dir, { recursive: true });

function write(level, message, meta) {
  const line = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    message,
    ...meta,
  });

  // Hook point: forward `line` to an external log service here
  // (e.g. POST to a LOG_WEBHOOK_URL) in addition to, or instead of,
  // the local file, once one is wired up.
  fs.appendFile(config.logPath, line + '\n', (err) => {
    if (err) {
      // Last resort: stderr, so a logging failure is never silent.
      console.error('log write failed', err);
    }
  });

  if (level === 'error') {
    console.error(line);
  }
}

export const logger = {
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
};
