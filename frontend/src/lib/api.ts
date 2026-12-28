// Empty in dev (Vite proxies /api to the backend). Set VITE_API_URL to the backend origin when hosted separately.
const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '');

/** Full address of a file the API serves, such as a trip photo. */
export const assetUrl = (path: string) => `${API_BASE}${path}`;

/** WebSocket URL on the API host (same host as the page unless VITE_API_URL is set). */
export const wsUrl = (path: string) => `${(API_BASE || window.location.origin).replace(/^http/, 'ws')}/api/v1${path}`;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

let csrfToken: string | null = null;
export const setCsrfToken = (t: string | null) => { csrfToken = t; };

async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  const res = await fetch(`${API_BASE}/api/v1/auth/csrf`, { credentials: 'include' });
  csrfToken = ((await res.json()) as { csrfToken: string }).csrfToken;
  return csrfToken;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}, retried = false): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = {};
  const file = init.body instanceof Blob ? init.body : null;
  if (init.body !== undefined) headers['content-type'] = file ? file.type : 'application/json';
  if (method !== 'GET') headers['x-csrf-token'] = await ensureCsrf();

  const res = await fetch(`${API_BASE}/api/v1${path}`, {
    method,
    headers,
    credentials: 'include',
    body: file ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string; details?: unknown } };
  if (!res.ok) {
    // The session changed elsewhere (expired, or signed out in another tab). The request was rejected
    // before anything ran, so it is safe to repeat once with a fresh token.
    if (data.error?.code === 'csrf_invalid') {
      csrfToken = null;
      if (!retried) return api<T>(path, init, true);
    }
    throw new ApiError(res.status, data.error?.code ?? 'error', data.error?.message ?? 'Request failed', data.error?.details);
  }
  return data as T;
}
