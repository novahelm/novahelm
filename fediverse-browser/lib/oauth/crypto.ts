// Small WebCrypto helpers for OAuth: PKCE, state and base64url.

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlText(text: string): string {
  return b64url(new TextEncoder().encode(text));
}

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(text: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomToken(48);
  return { verifier, challenge: await sha256(verifier) };
}

/** The params an OAuth redirect came back with, from its query or its fragment. */
export function callbackParams(redirect: string): URLSearchParams {
  const u = new URL(redirect);
  const q = new URLSearchParams(u.search);
  if (!q.has('code') && !q.has('error') && u.hash) return new URLSearchParams(u.hash.slice(1));
  return q;
}
