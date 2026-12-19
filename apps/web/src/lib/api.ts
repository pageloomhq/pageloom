// Calls to the Pageloom api from the studio: same origin (Vite proxies in development), with the Better
// Auth session cookie. Errors keep the api's code so screens can explain them.
export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new ApiError(
      response.status,
      body.code ?? 'HTTP_ERROR',
      body.message ?? response.statusText,
    );
  }
  return (await response.json()) as T;
}

export interface SessionInfo {
  user: { id: string; name: string; email: string };
}

/** The signed-in user, or null. */
export const getSession = () => api<SessionInfo | null>('/api/auth/get-session');
