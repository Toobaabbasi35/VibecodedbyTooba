import { auth } from '../lib/firebase.ts';

let inMemoryStaffToken: string | null = null;

export function setStaffBearerToken(token: string | null) {
  inMemoryStaffToken = token;
}

export function getStaffBearerToken(): string | null {
  return inMemoryStaffToken;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit & { requireAuth?: boolean } = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (options.requireAuth) {
    if (inMemoryStaffToken) {
      headers.set('Authorization', `Bearer ${inMemoryStaffToken}`);
    } else {
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Authentication required.');
      }
      const idToken = await user.getIdToken();
      headers.set('Authorization', `Bearer ${idToken}`);
    }
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errObj = data as { error?: string; redirectToEventEnquiry?: boolean };
    const err = new Error(errObj.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      redirectToEventEnquiry?: boolean;
    };
    err.status = res.status;
    err.redirectToEventEnquiry = errObj.redirectToEventEnquiry;
    throw err;
  }

  return data as T;
}
