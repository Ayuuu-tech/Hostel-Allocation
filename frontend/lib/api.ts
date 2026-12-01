import type { AuthResponse } from '@haas/shared';

// Without NEXT_PUBLIC_API_URL: opened straight from the dev server (port 3000, on this laptop or
// another device on the Wi-Fi) the API is on port 4000 of the same host; opened through the proxy or
// a tunnel (scripts/tunnel-proxy.mjs, e.g. https://xyz.trycloudflare.com) it is on the same origin.
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ??
  (typeof window === 'undefined'
    ? 'http://localhost:4000'
    : window.location.port === '3000'
      ? `${window.location.protocol}//${window.location.hostname}:4000`
      : window.location.origin);

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Machine-readable reason from the API, e.g. ROOM_FULL. */
    public readonly code?: string,
  ) {
    super(message);
  }
}

export const getAccessToken = () => accessToken;

// The access token lives only in memory. The refresh token is an httpOnly cookie the browser
// sends to /api/auth/* automatically; JavaScript never sees it.
let accessToken: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;

export const setAccessToken = (t: string | null) => {
  accessToken = t;
};

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(body.message) ? body.message[0] : body.message;
    throw new ApiError(res.status, msg ?? (res.status === 429 ? 'Too many attempts. Try again in a minute.' : 'Something went wrong'), body.code);
  }
  return body as T;
}

/** Uses the refresh cookie to get a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= fetch(`${API_URL}/api/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then((r) => (r.ok ? parse<AuthResponse>(r) : null))
    .then((s) => {
      setAccessToken(s?.accessToken ?? null);
      return s;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const send = () =>
    fetch(`${API_URL}/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let res = await send();
  // Access token expired: refresh once and retry. Auth endpoints handle their own 401s.
  if (res.status === 401 && accessToken && !path.startsWith('/auth/')) {
    if (await refreshSession()) res = await send();
  }
  return parse<T>(res);
}

/** multipart/form-data request (file uploads), with the same token refresh as api(). */
export async function apiForm<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const send = () =>
    fetch(`${API_URL}/api${path}`, {
      method,
      credentials: 'include',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      body: form,
    });
  let res = await send();
  if (res.status === 401 && accessToken && (await refreshSession())) res = await send();
  return parse<T>(res);
}
