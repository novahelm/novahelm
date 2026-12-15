import { b64url, b64urlText, randomToken, sha256 } from './crypto.ts';

/**
 * DPoP (RFC 9449) for Bluesky. The private key is created non-extractable and
 * kept in the extension's IndexedDB, so it can sign but never be read out.
 */
export async function createDpopKey(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
}

async function publicJwk(key: CryptoKeyPair): Promise<JsonWebKey> {
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', key.publicKey);
  return { kty, crv, x, y };
}

export interface ProofInput {
  key: CryptoKeyPair;
  method: string;
  url: string;
  nonce?: string;
  /** Set for requests to the PDS, which binds the proof to the token. */
  accessToken?: string;
}

export async function dpopProof({ key, method, url, nonce, accessToken }: ProofInput): Promise<string> {
  const u = new URL(url);
  const header = { typ: 'dpop+jwt', alg: 'ES256', jwk: await publicJwk(key) };
  const payload: Record<string, unknown> = {
    jti: randomToken(16),
    htm: method.toUpperCase(),
    htu: `${u.origin}${u.pathname}`,
    iat: Math.floor(Date.now() / 1000),
  };
  if (nonce) payload.nonce = nonce;
  if (accessToken) payload.ath = await sha256(accessToken);
  const signingInput = `${b64urlText(JSON.stringify(header))}.${b64urlText(JSON.stringify(payload))}`;
  // WebCrypto's ECDSA signature is already r||s, the form JWS wants.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, new TextEncoder().encode(signingInput));
  return `${signingInput}.${b64url(sig)}`;
}

/** True when a 400 or 401 asks for a fresh DPoP nonce. */
export async function wantsNonce(res: Response): Promise<boolean> {
  if (res.status !== 400 && res.status !== 401) return false;
  if (!res.headers.get('DPoP-Nonce')) return false;
  if (/use_dpop_nonce/.test(res.headers.get('WWW-Authenticate') ?? '')) return true;
  try {
    const body = (await res.clone().json()) as { error?: string };
    return body.error === 'use_dpop_nonce';
  } catch {
    return false;
  }
}
