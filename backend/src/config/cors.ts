import type { CorsOptions } from 'cors';

/** Parses a comma-separated list of origins into normalized `scheme://host[:port]` strings. */
export function parseOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const url = new URL(s); // throws on invalid input, failing fast at startup
      if (url.pathname !== '/' || url.search || url.hash) {
        throw new Error(`CORS origin must not include a path, query or fragment: ${s}`);
      }
      return url.origin;
    });
}

/**
 * Strict allow-list CORS. Requests with no Origin header (curl, server-to-server, same-origin)
 * pass through untouched; browsers from unlisted origins get no CORS headers and are blocked.
 * Credentials are enabled, so the origin is always echoed explicitly, never `*`.
 */
export function buildCorsOptions(allowedOrigins: string[]): CorsOptions {
  const allowed = new Set(allowedOrigins);
  return {
    origin(origin, callback) {
      callback(null, origin === undefined || allowed.has(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    exposedHeaders: ['RateLimit', 'RateLimit-Policy'],
    maxAge: 600, // cache preflight for 10 minutes
    optionsSuccessStatus: 204,
  };
}
