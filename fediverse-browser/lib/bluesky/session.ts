import { BLUESKY_CLIENT_ID, BLUESKY_SCOPE } from '../config.ts';
import { idbGet, idbSet } from '../idb.ts';
import { callbackParams, pkce, randomToken } from '../oauth/crypto.ts';
import { createDpopKey, dpopProof, wantsNonce } from '../oauth/dpop.ts';
import { getAccount, getSession, launchSignIn, patchAccount, redirectUrl, removeAccount, saveAccount, setSession } from '../store.ts';
import type { Account } from '../types.ts';
import { buildFacets } from './facets.ts';
import { authServerFor, publicProfile, resolveIdentity } from './identity.ts';
import { tid } from './tid.ts';

export interface BlueskySession {
  did: string;
  handle: string;
  pds: string;
  issuer: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  /** Last DPoP nonce from each server, by origin. */
  nonces: Record<string, string>;
}

interface TokenResponse {
  access_token: string;
  token_type: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  sub?: string;
}

const keyName = (accountId: string) => `dpop:${accountId}`;
const form = { 'Content-Type': 'application/x-www-form-urlencoded' };

/** A fetch with a DPoP proof, retried once when the server hands out a new nonce. */
async function dpopFetch(
  key: CryptoKeyPair,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  nonces: Record<string, string>,
  accessToken?: string,
): Promise<Response> {
  const origin = new URL(url).origin;
  for (let attempt = 0; attempt < 2; attempt++) {
    const proof = await dpopProof({ key, method: init.method, url, nonce: nonces[origin], accessToken });
    const res = await fetch(url, { ...init, headers: { ...init.headers, DPoP: proof } });
    const nonce = res.headers.get('DPoP-Nonce');
    if (nonce) nonces[origin] = nonce;
    if (attempt === 0 && (await wantsNonce(res))) continue;
    return res;
  }
  throw new Error('The server kept asking for a new key proof.');
}

async function oauthError(res: Response, what: string): Promise<Error> {
  let detail = '';
  try {
    const b = (await res.json()) as { error?: string; error_description?: string };
    detail = b.error_description ?? b.error ?? '';
  } catch { /* not JSON */ }
  return new Error(`${what} failed (${res.status})${detail ? `: ${detail}` : ''}`);
}

function checkToken(t: TokenResponse, did: string): void {
  if (t.token_type.toLowerCase() !== 'dpop') throw new Error('The sign-in server sent the wrong kind of token.');
  if (!(t.scope ?? '').split(' ').includes('atproto')) throw new Error('The sign-in server didn’t grant access to the account.');
  if (t.sub !== did) throw new Error('The sign-in server signed in a different account. Stopping.');
  if (!t.refresh_token) throw new Error('The sign-in server didn’t send a refresh token.');
}

export async function signInBluesky(input: string): Promise<Account> {
  if (!BLUESKY_CLIENT_ID) {
    throw new Error('Bluesky sign-in isn’t set up in this build yet. It needs its public client file (see the README).');
  }
  const id = await resolveIdentity(input);
  const as = await authServerFor(id.pds);
  const key = await createDpopKey();
  const nonces: Record<string, string> = {};
  const { verifier, challenge } = await pkce();
  const state = randomToken(16);
  const redirectUri = redirectUrl();

  // atproto requires pushed authorization requests (PAR).
  const par = await dpopFetch(key, as.pushed_authorization_request_endpoint, {
    method: 'POST',
    headers: form,
    body: new URLSearchParams({
      client_id: BLUESKY_CLIENT_ID,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: BLUESKY_SCOPE,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      login_hint: id.handle,
    }).toString(),
  }, nonces);
  if (!par.ok) throw await oauthError(par, 'Starting Bluesky sign-in');
  const { request_uri } = (await par.json()) as { request_uri: string };

  const auth = new URL(as.authorization_endpoint);
  auth.search = new URLSearchParams({ client_id: BLUESKY_CLIENT_ID, request_uri }).toString();
  const back = callbackParams(await launchSignIn(auth.toString()));
  if (back.get('error')) throw new Error(back.get('error_description') ?? back.get('error') ?? 'Sign-in was refused.');
  if (back.get('state') !== state) throw new Error('Sign-in came back from a different request. Try again.');
  if (back.get('iss') !== as.issuer) throw new Error('Sign-in came back from a different server. Stopping.');
  const code = back.get('code');
  if (!code) throw new Error('The server didn’t send a sign-in code.');

  const tokenRes = await dpopFetch(key, as.token_endpoint, {
    method: 'POST',
    headers: form,
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      client_id: BLUESKY_CLIENT_ID,
    }).toString(),
  }, nonces);
  if (!tokenRes.ok) throw await oauthError(tokenRes, 'Finishing Bluesky sign-in');
  const token = (await tokenRes.json()) as TokenResponse;
  checkToken(token, id.did);

  const profile = await publicProfile(id.did).catch(() => ({ handle: id.handle, displayName: undefined, avatar: undefined }));
  const accountId = `bluesky:${id.did}`;
  await idbSet(keyName(accountId), key);
  const session: BlueskySession = {
    did: id.did,
    handle: id.handle,
    pds: id.pds,
    issuer: as.issuer,
    tokenEndpoint: as.token_endpoint,
    revocationEndpoint: as.revocation_endpoint,
    accessToken: token.access_token,
    refreshToken: token.refresh_token!,
    expiresAt: Date.now() + (token.expires_in ?? 300) * 1000,
    nonces,
  };
  const account: Account = {
    id: accountId,
    network: 'bluesky',
    handle: id.handle,
    displayName: profile.displayName || id.handle,
    server: id.pds,
    avatar: profile.avatar,
  };
  await saveAccount(account, session);
  return account;
}

async function load(accountId: string): Promise<{ s: BlueskySession; key: CryptoKeyPair }> {
  const s = await getSession<BlueskySession>(accountId);
  const key = await idbGet<CryptoKeyPair>(keyName(accountId));
  if (!s || !key) throw new Error('This account needs to sign in again.');
  return { s, key };
}

/** Refresh tokens are single-use, so refreshing is locked per account across the panel and background. */
async function refresh(accountId: string, staleToken: string): Promise<BlueskySession> {
  return navigator.locks.request(`bluesky-refresh:${accountId}`, async () => {
    const { s, key } = await load(accountId);
    if (s.accessToken !== staleToken) return s; // someone else already refreshed
    const res = await dpopFetch(key, s.tokenEndpoint, {
      method: 'POST',
      headers: form,
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refreshToken, client_id: BLUESKY_CLIENT_ID }).toString(),
    }, s.nonces);
    if (res.status === 400 || res.status === 401) {
      await patchAccount(accountId, { needsSignIn: true });
      throw new Error('Bluesky signed this account out. Sign in again.');
    }
    if (!res.ok) throw await oauthError(res, 'Refreshing the Bluesky sign-in');
    const t = (await res.json()) as TokenResponse;
    checkToken(t, s.did);
    const next: BlueskySession = {
      ...s,
      accessToken: t.access_token,
      refreshToken: t.refresh_token!,
      expiresAt: Date.now() + (t.expires_in ?? 300) * 1000,
    };
    await setSession(accountId, next);
    return next;
  });
}

/** An XRPC call to the account's own server, refreshing the token when it runs out. */
async function pdsCall(accountId: string, nsid: string, body: unknown): Promise<Response> {
  let { s, key } = await load(accountId);
  if (s.expiresAt - Date.now() < 30_000) s = await refresh(accountId, s.accessToken);
  const send = (sess: BlueskySession) =>
    dpopFetch(key, `${sess.pds}/xrpc/${nsid}`, {
      method: 'POST',
      headers: { Authorization: `DPoP ${sess.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, sess.nonces, sess.accessToken);
  let res = await send(s);
  if (res.status === 401 && /invalid_token/.test(res.headers.get('WWW-Authenticate') ?? '')) {
    s = await refresh(accountId, s.accessToken);
    res = await send(s);
  }
  const latest = await getSession<BlueskySession>(accountId);
  if (latest) await setSession(accountId, { ...latest, nonces: { ...latest.nonces, ...s.nonces } });
  return res;
}

export interface BlueskyPost {
  text: string;
  link?: { url: string; title: string; description?: string };
  /** Reuse the same key on a retry so a post that already went through isn't made twice. */
  rkey?: string;
}

export function newRkey(): string {
  return tid();
}

export async function postToBluesky(accountId: string, post: BlueskyPost): Promise<{ url: string }> {
  const account = await getAccount(accountId);
  const { s } = await load(accountId);
  const rkey = post.rkey ?? newRkey();
  const facets = buildFacets(post.text);
  const record: Record<string, unknown> = {
    $type: 'app.bsky.feed.post',
    text: post.text,
    createdAt: new Date().toISOString(),
    ...(facets.length && { facets }),
    ...(post.link && {
      embed: {
        $type: 'app.bsky.embed.external',
        external: { uri: post.link.url, title: post.link.title || post.link.url, description: post.link.description ?? '' },
      },
    }),
  };
  const res = await pdsCall(accountId, 'com.atproto.repo.createRecord', {
    repo: s.did,
    collection: 'app.bsky.feed.post',
    rkey,
    record,
  });
  const web = `https://bsky.app/profile/${account?.handle ?? s.did}/post/${rkey}`;
  if (res.ok) return { url: web };
  const err = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  // Our own retry of a post that already landed.
  if (/already exists/i.test(err.message ?? '')) return { url: web };
  throw new Error(`Posting failed (${res.status})${err.message ? `: ${err.message}` : ''}`);
}

export async function signOutBluesky(accountId: string): Promise<void> {
  try {
    const { s, key } = await load(accountId);
    if (s.revocationEndpoint) {
      await dpopFetch(key, s.revocationEndpoint, {
        method: 'POST',
        headers: form,
        body: new URLSearchParams({ token: s.refreshToken, client_id: BLUESKY_CLIENT_ID }).toString(),
      }, s.nonces);
    }
  } catch { /* still remove it here */ }
  await removeAccount(accountId);
}
