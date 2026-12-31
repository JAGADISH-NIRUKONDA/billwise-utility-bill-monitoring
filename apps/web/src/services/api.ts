export type UserRole = 'super_admin' | 'utility_manager' | 'analytics_manager' | 'finance_manager';

// Keep credentials out of persistent browser storage and URLs.
let session: { email: string; accessToken: string } | null = null;
export function setSession(value: typeof session) { session = value; }
export function signedInEmail() { return session?.email; }
export function authHeaders(): Record<string, string> {
  return session ? { Authorization: 'Bearer ' + session.accessToken } : {};
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(url, { cache: 'no-store', ...init, headers });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json) throw new Error(json?.message || 'Service unavailable. Please try again.');
  return json as T;
}
