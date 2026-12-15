import { callbackParams, pkce, randomToken } from './oauth/crypto.ts';
import { getAccounts, getSession, launchSignIn, redirectUrl, removeAccount, saveAccount } from './store.ts';
import type { Account, MastodonVisibility } from './types.ts';

/** `read` is for the Read layer that comes next, so nobody has to sign in twice. */
const SCOPES = 'read write:statuses';
const APPS = 'mastodonApps';

interface MastodonApp { clientId: string; clientSecret: string; redirectUri: string }

export interface MastodonSession {
  origin: string;
  clientId: string;
  clientSecret: string;
  accessToken: string;
}

/** Takes `mastodon.social`, `https://mastodon.social/` or `@me@mastodon.social` and returns the origin. */
export function instanceOrigin(input: string): string {
  let s = input.trim();
  const handle = s.match(/^@?[^@\s/]+@([^@\s/]+)$/);
  if (handle?.[1]) s = handle[1];
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const u = new URL(s);
  if (u.protocol !== 'https:') throw new Error('The server has to use https.');
  if (!u.hostname.includes('.')) throw new Error('That doesn’t look like a server name, like mastodon.social.');
  return u.origin;
}

async function json<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) {
    let detail = '';
    try {
      const body = (await res.json()) as { error?: string; error_description?: string };
      detail = body.error_description ?? body.error ?? '';
    } catch { /* not JSON */ }
    throw new Error(`${what} failed (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  return (await res.json()) as T;
}

/** Each server needs the extension registered once; we keep that per server and redirect URL. */
async function registerApp(origin: string): Promise<MastodonApp> {
  const redirectUri = redirectUrl();
  const { [APPS]: apps = {} } = (await browser.storage.local.get(APPS)) as { [APPS]?: Record<string, MastodonApp> };
  const known = apps[origin];
  if (known && known.redirectUri === redirectUri) return known;
  const res = await fetch(`${origin}/api/v1/apps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Fediverse Browser',
      redirect_uris: redirectUri,
      scopes: SCOPES,
      website: 'https://github.com/novahelm/novahelm/tree/main/fediverse-browser',
    }),
  });
  const app = await json<{ client_id: string; client_secret: string }>(res, 'Registering with the server');
  const saved = { clientId: app.client_id, clientSecret: app.client_secret, redirectUri };
  await browser.storage.local.set({ [APPS]: { ...apps, [origin]: saved } });
  return saved;
}

async function instanceInfo(origin: string): Promise<{ domain: string; maxChars: number; urlChars: number }> {
  const fallback = { domain: new URL(origin).host, maxChars: 500, urlChars: 23 };
  try {
    const res = await fetch(`${origin}/api/v2/instance`);
    if (!res.ok) return fallback;
    const i = (await res.json()) as { domain?: string; configuration?: { statuses?: { max_characters?: number; characters_reserved_per_url?: number } } };
    return {
      domain: i.domain ?? fallback.domain,
      maxChars: i.configuration?.statuses?.max_characters ?? 500,
      urlChars: i.configuration?.statuses?.characters_reserved_per_url ?? 23,
    };
  } catch {
    return fallback;
  }
}

export async function signInMastodon(input: string): Promise<Account> {
  const origin = instanceOrigin(input);
  const app = await registerApp(origin);
  const { verifier, challenge } = await pkce();
  const state = randomToken(16);
  const already = (await getAccounts()).some((a) => a.network === 'mastodon' && a.server === origin);

  const auth = new URL(`${origin}/oauth/authorize`);
  auth.search = new URLSearchParams({
    response_type: 'code',
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // A second account on the same server needs the server to ask who's signing in.
    ...(already && { force_login: 'true' }),
  }).toString();

  const back = callbackParams(await launchSignIn(auth.toString()));
  if (back.get('error')) throw new Error(back.get('error_description') ?? back.get('error') ?? 'Sign-in was refused.');
  if (back.get('state') !== state) throw new Error('Sign-in came back from a different request. Try again.');
  const code = back.get('code');
  if (!code) throw new Error('The server didn’t send a sign-in code.');

  const tokenRes = await fetch(`${origin}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: app.redirectUri,
      code_verifier: verifier,
      scope: SCOPES,
    }),
  });
  const token = await json<{ access_token: string }>(tokenRes, 'Finishing sign-in');

  const meRes = await fetch(`${origin}/api/v1/accounts/verify_credentials`, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  const me = await json<{ id: string; username: string; display_name: string; avatar?: string }>(meRes, 'Reading your profile');
  const info = await instanceInfo(origin);

  const account: Account = {
    id: `mastodon:${info.domain}:${me.id}`,
    network: 'mastodon',
    handle: `@${me.username}@${info.domain}`,
    displayName: me.display_name || me.username,
    server: origin,
    avatar: me.avatar,
    limits: { maxChars: info.maxChars, urlChars: info.urlChars },
  };
  const session: MastodonSession = { origin, clientId: app.clientId, clientSecret: app.clientSecret, accessToken: token.access_token };
  await saveAccount(account, session);
  return account;
}

export async function postToMastodon(
  accountId: string,
  input: { text: string; visibility: MastodonVisibility; idempotencyKey: string },
): Promise<{ url: string }> {
  const s = await getSession<MastodonSession>(accountId);
  if (!s) throw new Error('This account needs to sign in again.');
  const res = await fetch(`${s.origin}/api/v1/statuses`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${s.accessToken}`,
      'Content-Type': 'application/json',
      // Retrying the same share never posts it twice.
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({ status: input.text, visibility: input.visibility }),
  });
  if (res.status === 401) throw new Error('The server signed this account out. Sign in again.');
  const status = await json<{ url?: string; uri: string }>(res, 'Posting');
  return { url: status.url ?? status.uri };
}

export async function signOutMastodon(accountId: string): Promise<void> {
  const s = await getSession<MastodonSession>(accountId);
  if (s) {
    await fetch(`${s.origin}/oauth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: s.clientId, client_secret: s.clientSecret, token: s.accessToken }),
    }).catch(() => undefined);
  }
  await removeAccount(accountId);
}
